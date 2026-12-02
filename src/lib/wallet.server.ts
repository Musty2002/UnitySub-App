// Server-owned wallet, bank account, PIN and data purchase operations on Firestore.
import { cleanPlanName, localNigerianPhone, purchaseOutcome, reserveBalance, moneyMinor } from "../../firebase/functions/payment-logic.js";
import { batchGet, getDoc, listDocs, runTransaction, type DocData } from "./firestore-admin.server";
import { HttpError, type FirebaseCaller } from "./firebase-auth.server";
import { smeplugRequest } from "./smeplug.server";
import { findIssuedAccount, getStrowalletPublicKey, STROWALLET_BANK_LABELS, strowalletMessage, type IssuedAccount, type StrowalletBank } from "./strowallet.server";
import { adjustBalance, depositCreditMinor, minorToNairaText, sameSecret, sessionConfirmed, validAirtimeAmount, customerPlans, planKey, selectActivePlan, type Direction, type SavedPlan } from "./wallet-logic";

const walletPath = (uid: string) => `users/${uid}/wallets/NGN`;
const txPath = (uid: string, reference: string) => `users/${uid}/transactions/${reference}`;
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const str = (value: unknown) => (typeof value === "string" ? value : "");

export function toSavedPlan(data: DocData): SavedPlan {
  return { networkId: num(data["networkId"]), planId: num(data["planId"]), name: cleanPlanName(str(data["name"])) || str(data["name"]), networkName: str(data["networkName"]),
    apiPriceMinor: num(data["apiPriceMinor"]), appPriceMinor: num(data["appPriceMinor"]), active: data["active"] === true };
}

export async function assertNotBlocked(uid: string) {
  const control = await getDoc(`userControls/${uid}`);
  if (control?.data["blocked"] === true) throw new HttpError(403, "This UNITYSUB account is suspended. Contact support.");
}

// ---------- catalogue ----------
export async function activeCatalog() {
  const saved = (await listDocs("dataPlans", 2000)).map((doc) => toSavedPlan(doc.data));
  const networks: Record<string, string> = { "1": "MTN", "2": "Airtel", "3": "9mobile", "4": "Glo" };
  for (const plan of saved) if (plan.networkName) networks[String(plan.networkId)] = plan.networkName;
  return { plans: customerPlans(saved), networks };
}

// ---------- customer wallet view ----------
export async function customerWallet(uid: string) {
  const [wallet, accounts, transactions] = await Promise.all([
    getDoc(walletPath(uid)),
    listDocs(`users/${uid}/virtualAccounts`, 10),
    listDocs(`users/${uid}/transactions`, 500),
  ]);
  const history = transactions.map((doc) => doc.data)
    .sort((a, b) => str(b["createdAt"]).localeCompare(str(a["createdAt"])))
    .slice(0, 30)
    .map((item) => ({ reference: str(item["reference"]), type: str(item["type"]), name: str(item["name"]), phone: str(item["phone"]), status: str(item["status"]),
      direction: str(item["direction"]), amountMinor: num(item["amountMinor"]), createdAt: str(item["createdAt"]), message: str(item["message"]) }));
  const accountMap: Record<string, DocData> = {};
  for (const doc of accounts) accountMap[doc.id] = { bank: doc.id, status: str(doc.data["status"]), bankName: str(doc.data["bankName"]), accountNumber: str(doc.data["accountNumber"]),
    accountName: str(doc.data["accountName"]), message: str(doc.data["message"]) };
  return { balanceMinor: num(wallet?.data["balanceMinor"]), accounts: accountMap, transactions: history };
}

// ---------- payment PIN (PBKDF2, Workers-compatible) ----------
const PIN_ITERATIONS = 100_000;
const hex = (bytes: ArrayBuffer | Uint8Array) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
async function derivePin(pin: string, saltHex: string, iterations: number) {
  const salt = new Uint8Array((saltHex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256));
}
function sameHex(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// The PIN chosen at sign-up is saved here; it can only be set once, never overwritten.
async function enrollPin(uid: string, pin: string) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  const hash = await derivePin(pin, salt, PIN_ITERATIONS);
  return runTransaction(async (tx) => {
    const path = `users/${uid}/private/paymentSecurity`;
    if (await tx.get(path)) return false;
    tx.set(path, { algorithm: "pbkdf2-sha256", iterations: PIN_ITERATIONS, salt, hash, failures: 0, blockedUntil: 0, createdAt: new Date() }, { mustNotExist: true });
    return true;
  });
}

export async function setupPin(caller: FirebaseCaller, pin: string) {
  const created = await enrollPin(caller.uid, pin);
  return { success: true, created };
}

export async function verifyPin(uid: string, pin: string) {
  const path = `users/${uid}/private/paymentSecurity`;
  const record = await getDoc(path);
  // Accounts created before PINs were stored on the server: the first PIN used becomes the payment PIN.
  if (!record) { await enrollPin(uid, pin); return; }
  if (num(record.data["blockedUntil"]) > Date.now()) throw new HttpError(429, "Too many incorrect PINs. Try again in 15 minutes.", true);
  const matches = sameHex(await derivePin(pin, str(record.data["salt"]), num(record.data["iterations"]) || PIN_ITERATIONS), str(record.data["hash"]));
  await runTransaction(async (tx) => {
    const current = await tx.get(path);
    const failures = matches ? 0 : num(current?.data["failures"]) + 1;
    tx.set(path, { failures: failures >= 5 ? 0 : failures, blockedUntil: failures >= 5 ? Date.now() + 15 * 60 * 1000 : 0 }, { merge: true });
  });
  if (!matches) throw new HttpError(403, "Incorrect payment PIN.", true);
}

// ---------- virtual bank accounts (StroWallet) ----------
// A request StroWallet never answered stays locked this long before the app re-checks it.
const STALE_PENDING_MS = 2 * 60 * 1000;
const PENDING_MESSAGE = "StroWallet has not confirmed this account yet. Tap “Check account status” in two minutes.";

async function saveIssuedAccount(uid: string, bank: StrowalletBank, issued: IssuedAccount, fallbackName: string) {
  const account = { bank, status: "ready", accountNumber: issued.accountNumber,
    bankName: issued.bankName || STROWALLET_BANK_LABELS[bank],
    // Always show the name StroWallet registered on the account.
    accountName: issued.accountName || fallbackName };
  await runTransaction(async (tx) => {
    const owner = await tx.get(`virtualAccountOwners/${issued.accountNumber}`);
    if (owner && owner.data["uid"] !== uid) throw new HttpError(409, "This bank account needs manual ownership review.");
    tx.set(`users/${uid}/virtualAccounts/${bank}`, { ...account, createdAt: new Date(), updatedAt: new Date() });
    tx.set(`virtualAccountOwners/${issued.accountNumber}`, { uid, bank });
  });
  return { success: true, account };
}

async function keepPending(path: string, bank: string, message: string) {
  await runTransaction(async (tx) => { tx.set(path, { bank, status: "pending", message, updatedAt: new Date() }); });
  return { success: false, pending: true, message };
}

export async function provisionAccount(caller: FirebaseCaller, bank: StrowalletBank, origin: string) {
  await assertNotBlocked(caller.uid);
  const path = `users/${caller.uid}/virtualAccounts/${bank}`;
  const profile = (await getDoc(`users/${caller.uid}`))?.data ?? {};
  const phone = localNigerianPhone(profile["phoneNumber"]);
  const name = str(profile["displayName"]).trim();
  if (!phone || !name || !caller.email) throw new HttpError(422, "Save your Nigerian phone number and full name in Profile first.", true);
  const claimed = await runTransaction(async (tx) => {
    const existing = await tx.get(path);
    if (existing?.data["status"] === "ready") return { account: existing.data };
    if (existing?.data["status"] === "pending") {
      const since = Date.parse(str(existing.data["updatedAt"]));
      if (Number.isFinite(since) && Date.now() - since < STALE_PENDING_MS) return { pending: true, message: str(existing.data["message"]) };
    }
    tx.set(path, { bank, status: "pending", message: "Requesting your account from StroWallet…", updatedAt: new Date() });
    return { claimed: true, wasPending: existing?.data["status"] === "pending" };
  });
  if (claimed.account) return { success: true, account: claimed.account };
  if (claimed.pending) return { success: false, pending: true, message: claimed.message || PENDING_MESSAGE };

  // Reuse an account StroWallet already issued, e.g. when an earlier request timed out.
  const lookup = await findIssuedAccount(bank, caller.email, phone, caller.emailVerified);
  if (lookup.found) return saveIssuedAccount(caller.uid, bank, lookup.found, name);
  // Never risk a second account while an earlier, unanswered request cannot be checked.
  if (claimed.wasPending && !lookup.checked) return keepPending(path, bank, PENDING_MESSAGE);

  let response: Response;
  try {
    response = await fetch(`https://strowallet.com/api/virtual-bank/${bank}`, {
      method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ public_key: getStrowalletPublicKey(), account_name: name, email: caller.email, phone, webhook_url: depositWebhookUrl(origin) }),
      signal: AbortSignal.timeout(45000),
    });
  } catch (error) {
    console.error("StroWallet account request got no answer", bank, error instanceof Error ? error.message : error);
    return keepPending(path, bank, PENDING_MESSAGE);
  }
  const raw = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  const source = (raw?.["data"] && typeof raw["data"] === "object" ? raw["data"] : raw) as Record<string, unknown> | null;
  const accountNumber = String(source?.["account_number"] ?? source?.["accountNumber"] ?? "");
  const rejected = !response.ok || !raw || raw["success"] === false || raw["status"] === false || raw["status"] === "error";
  if (rejected || !/^\d{8,16}$/.test(accountNumber)) {
    const message = strowalletMessage(raw) || "StroWallet could not create your account.";
    // Log the provider's answer with digits masked so support can see why no account came back.
    console.error("StroWallet account request not completed", bank, response.status, message, JSON.stringify(raw ?? {}).replace(/\d{4,}/g, "####").slice(0, 600));
    if (!raw || !rejected) {
      // Unclear answer: check StroWallet's list once more before asking the customer to wait.
      const again = await findIssuedAccount(bank, caller.email, phone, caller.emailVerified);
      if (again.found) return saveIssuedAccount(caller.uid, bank, again.found, name);
      if (again.checked && response.ok && !raw) {
        // StroWallet answered with an empty page and has no account on record: this bank is not being issued.
        const label = STROWALLET_BANK_LABELS[bank];
        const notOffered = `StroWallet is not issuing ${label} accounts at the moment, so none was created. Use your Paga account to add money.`;
        await runTransaction(async (tx) => { tx.set(path, { bank, status: "failed", message: notOffered, updatedAt: new Date() }); });
        throw new HttpError(422, notOffered, true);
      }
      return keepPending(path, bank, raw ? `${message} ${PENDING_MESSAGE}`.trim() : PENDING_MESSAGE);
    }
    await runTransaction(async (tx) => { tx.set(path, { bank, status: "failed", message, updatedAt: new Date() }); });
    throw new HttpError(422, message, true);
  }
  return saveIssuedAccount(caller.uid, bank, {
    accountNumber,
    bankName: String(source?.["bank_name"] ?? source?.["bankName"] ?? "").slice(0, 100),
    accountName: String(source?.["account_name"] ?? source?.["accountName"] ?? "").trim().slice(0, 160),
  }, name);
}

// ---------- data purchase ----------
function orderResult(order: DocData) {
  const status = str(order["status"]);
  return { reference: str(order["reference"]), status, name: str(order["name"]), phone: str(order["phone"]), amountMinor: num(order["amountMinor"]),
    message: str(order["message"]) || orderMessage(str(order["type"]), status) };
}

function orderMessage(type: string, status: string) {
  const service = type === "airtime" ? "Airtime" : "Data";
  if (status === "success") return `${service} delivered.`;
  if (status === "failed") return `${service} purchase failed. The wallet debit was refunded.`;
  return "Delivery is awaiting confirmation. Do not submit another order.";
}

async function settleOrder(uid: string, reference: string, status: "success" | "failed" | "pending", provider: unknown) {
  const p = (provider ?? {}) as Record<string, unknown>;
  const pd = (p["data"] ?? {}) as Record<string, unknown>;
  return runTransaction(async (tx) => {
    const current = await tx.get(txPath(uid, reference));
    if (!current) throw new HttpError(404, "Order not found.");
    if (current.data["status"] !== "pending" || status === "pending") return orderResult(current.data);
    if (status === "failed") {
      const wallet = await tx.get(walletPath(uid));
      tx.set(walletPath(uid), { balanceMinor: num(wallet?.data["balanceMinor"]) + num(current.data["amountMinor"]), updatedAt: new Date() }, { merge: true });
    }
    const updated = { ...current.data, status, providerReference: String(pd["reference"] ?? p["reference"] ?? current.data["providerReference"] ?? ""),
      message: String(pd["msg"] ?? p["response"] ?? p["msg"] ?? "").slice(0, 400), updatedAt: new Date() };
    tx.set(txPath(uid, reference), updated);
    return orderResult(updated);
  });
}

export interface PurchaseInput { networkId: number; planId: number; phone: string; quotedMinor: number; reference: string; pin: string }

export async function purchaseData(uid: string, input: PurchaseInput) {
  await assertNotBlocked(uid);
  await verifyPin(uid, input.pin);
  const existing = await getDoc(txPath(uid, input.reference));
  if (existing) {
    if (existing.data["networkId"] !== input.networkId || existing.data["planId"] !== input.planId || existing.data["phone"] !== input.phone) throw new HttpError(409, "This reference belongs to another order.");
    return orderResult(existing.data);
  }
  const savedDoc = await getDoc(`dataPlans/${planKey(input.networkId, input.planId)}`);
  let plan: SavedPlan;
  try { plan = selectActivePlan(savedDoc ? toSavedPlan(savedDoc.data) : null, input.quotedMinor); }
  catch (error) { throw new HttpError(422, (error as Error).message, true); }

  const claimed = await runTransaction(async (tx) => {
    const current = await tx.get(txPath(uid, input.reference));
    if (current) return { existing: current.data };
    const wallet = await tx.get(walletPath(uid));
    let next: number;
    try { next = reserveBalance(num(wallet?.data["balanceMinor"]), plan.appPriceMinor); }
    catch (error) { throw new HttpError(422, (error as Error).message, true); }
    const now = new Date();
    const order = { reference: input.reference, type: "data", name: plan.name, networkId: input.networkId, planId: input.planId, phone: input.phone,
      amountMinor: plan.appPriceMinor, costMinor: plan.apiPriceMinor, status: "pending", direction: "debit", createdAt: now, updatedAt: now };
    tx.set(walletPath(uid), { balanceMinor: next, updatedAt: now }, { merge: true });
    tx.set(txPath(uid, input.reference), order, { mustNotExist: true });
    return { order };
  });
  if ("existing" in claimed && claimed.existing) return orderResult(claimed.existing);
  try {
    const result = await smeplugRequest("/data/purchase", { network_id: input.networkId, plan_id: input.planId, phone: input.phone, customer_reference: input.reference });
    return await settleOrder(uid, input.reference, purchaseOutcome(result), result);
  } catch {
    // A timeout may already have delivered data. Hold the debit and reconcile, never blindly refund or re-vend.
    return orderResult((claimed as { order: DocData }).order);
  }
}

export interface AirtimeInput { networkId: number; phone: string; amountMinor: number; reference: string; pin: string }
const AIRTIME_NETWORKS: Record<number, string> = { 1: "MTN", 2: "Airtel", 3: "9mobile", 4: "Glo" };

/** Airtime is charged at face value from the UNITYSUB wallet, then bought from SMEPlug. */
export async function purchaseAirtime(uid: string, input: AirtimeInput) {
  await assertNotBlocked(uid);
  try { validAirtimeAmount(input.amountMinor); } catch (error) { throw new HttpError(422, (error as Error).message, true); }
  await verifyPin(uid, input.pin);
  const existing = await getDoc(txPath(uid, input.reference));
  if (existing) {
    if (existing.data["type"] !== "airtime" || existing.data["phone"] !== input.phone || existing.data["amountMinor"] !== input.amountMinor) throw new HttpError(409, "This reference belongs to another order.");
    return orderResult(existing.data);
  }
  const network = AIRTIME_NETWORKS[input.networkId] ?? "Network";
  const claimed = await runTransaction(async (tx) => {
    const current = await tx.get(txPath(uid, input.reference));
    if (current) return { existing: current.data };
    const wallet = await tx.get(walletPath(uid));
    let next: number;
    try { next = reserveBalance(num(wallet?.data["balanceMinor"]), input.amountMinor); }
    catch (error) { throw new HttpError(422, (error as Error).message, true); }
    const now = new Date();
    const order = { reference: input.reference, type: "airtime", name: `${network} airtime ₦${(input.amountMinor / 100).toLocaleString("en-NG")}`, networkId: input.networkId,
      phone: input.phone, amountMinor: input.amountMinor, costMinor: input.amountMinor, status: "pending", direction: "debit", createdAt: now, updatedAt: now };
    tx.set(walletPath(uid), { balanceMinor: next, updatedAt: now }, { merge: true });
    tx.set(txPath(uid, input.reference), order, { mustNotExist: true });
    return { order };
  });
  if ("existing" in claimed && claimed.existing) return orderResult(claimed.existing);
  try {
    const result = await smeplugRequest("/airtime/purchase", { network_id: input.networkId, phone: input.phone, amount: input.amountMinor / 100, customer_reference: input.reference });
    return await settleOrder(uid, input.reference, purchaseOutcome(result), result);
  } catch {
    // A timeout may already have delivered airtime. Hold the debit and reconcile, never blindly refund or re-vend.
    return orderResult((claimed as { order: DocData }).order);
  }
}

export async function refreshOrder(uid: string, reference: string) {
  const order = await getDoc(txPath(uid, reference));
  if (!order) throw new HttpError(404, "Order not found.");
  if (!["data", "airtime"].includes(str(order.data["type"])) || order.data["status"] !== "pending") return orderResult(order.data);
  const result = (await smeplugRequest(`/transactions/${encodeURIComponent(reference)}`)) as Record<string, unknown>;
  // Trust a requery only when it is bound to this order and beneficiary.
  if (result["customer_reference"] !== reference || localNigerianPhone(result["beneficiary"]) !== order.data["phone"]) return orderResult(order.data);
  const state = String(result["status"]).toLowerCase();
  return settleOrder(uid, reference, state === "success" ? "success" : ["failed", "failure", "reversed"].includes(state) ? "failed" : "pending", result);
}

// ---------- admin wallet adjustment ----------
export async function adminAdjustWallet(admin: FirebaseCaller, input: { uid: string; direction: Direction; amountMinor: number; note: string; reference: string }) {
  if (!(await getDoc(`users/${input.uid}`))) throw new HttpError(404, "User not found.");
  return runTransaction(async (tx) => {
    const path = txPath(input.uid, input.reference);
    const existing = await tx.get(path);
    const wallet = await tx.get(walletPath(input.uid));
    if (existing) return { balanceMinor: num(wallet?.data["balanceMinor"]), duplicate: true };
    let next: number;
    try { next = adjustBalance(num(wallet?.data["balanceMinor"]), input.amountMinor, input.direction); }
    catch (error) { throw new HttpError(422, (error as Error).message); }
    const now = new Date();
    tx.set(walletPath(input.uid), { balanceMinor: next, updatedAt: now }, { merge: true });
    tx.set(path, { reference: input.reference, type: input.direction === "credit" ? "admin_credit" : "admin_debit", direction: input.direction, status: "success",
      amountMinor: input.amountMinor, name: input.direction === "credit" ? "Wallet funding (admin)" : "Wallet debit (admin)", note: input.note.slice(0, 200),
      adminEmail: admin.email, createdAt: now, updatedAt: now }, { mustNotExist: true });
    return { balanceMinor: next, duplicate: false };
  });
}

// ---------- StroWallet bank deposits ----------
/** Where StroWallet sends deposit alerts; the token proves an alert came from StroWallet. */
export function depositWebhookPath(): string {
  const token = process.env["STROWALLET_WEBHOOK_TOKEN"];
  return `/api/public/strowallet-webhook${token ? `?token=${encodeURIComponent(token)}` : ""}`;
}
export const depositWebhookUrl = (origin: string) => `${origin}${depositWebhookPath()}`;

/** Asks StroWallet whether it received a transfer with this session ID and amount. */
async function strowalletConfirmsSession(sessionId: string, amountText: string): Promise<boolean> {
  const url = new URL("https://strowallet.com/api/verifysessionid/");
  url.search = new URLSearchParams({ public_key: getStrowalletPublicKey(), amount: amountText, sessionID: sessionId }).toString();
  let response: Response;
  try { response = await fetch(url, { headers: { accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(15000) }); }
  catch { throw new HttpError(502, "StroWallet did not answer. Try again in a minute.", true); }
  return sessionConfirmed(await response.json().catch(() => null));
}

interface DepositCredit { sessionId: string; amountMinor: number; accountNumber: string; source: "webhook" | "admin"; senderName?: string; senderBank?: string; adminEmail?: string }

/** Credits a confirmed transfer once: the session ID can never be credited twice, to anyone. */
async function creditDeposit(uid: string, deposit: DepositCredit) {
  return runTransaction(async (tx) => {
    const used = await tx.get(`depositSessions/${deposit.sessionId}`);
    const wallet = await tx.get(walletPath(uid));
    const balance = num(wallet?.data["balanceMinor"]);
    if (used) return { duplicate: true, creditedUid: str(used.data["uid"]), balanceMinor: balance };
    const now = new Date();
    const next = balance + deposit.amountMinor;
    tx.set(walletPath(uid), { balanceMinor: next, updatedAt: now }, { merge: true });
    tx.set(`depositSessions/${deposit.sessionId}`, { uid, amountMinor: deposit.amountMinor, accountNumber: deposit.accountNumber, source: deposit.source, createdAt: now }, { mustNotExist: true });
    const record: DocData = { reference: deposit.sessionId, type: "deposit", direction: "credit", status: "success", amountMinor: deposit.amountMinor,
      name: "Bank transfer", createdAt: now, updatedAt: now };
    if (deposit.senderName) record["note"] = `From ${deposit.senderName}${deposit.senderBank ? ` · ${deposit.senderBank}` : ""}`.slice(0, 200);
    if (deposit.adminEmail) record["adminEmail"] = deposit.adminEmail;
    tx.set(txPath(uid, `deposit_${deposit.sessionId}`), record, { mustNotExist: true });
    return { duplicate: false, creditedUid: uid, balanceMinor: next };
  });
}

/** StroWallet deposit alert: credited only with the shared token and StroWallet's own confirmation of session + amount. */
export async function processDeposit(payload: { sessionId: string; accountNumber: string; transactionAmount: number | string; currency: string; settledAmount?: unknown; feeAmount?: unknown; sourceAccountName?: unknown; sourceBankName?: unknown }, token: string) {
  const expected = process.env["STROWALLET_WEBHOOK_TOKEN"] ?? "";
  if (!expected) throw new HttpError(503, "Deposit alerts are not set up yet.");
  if (!sameSecret(token, expected)) throw new HttpError(401, "Unknown sender.");
  let amountMinor: number;
  try { amountMinor = depositCreditMinor(payload.transactionAmount, payload.settledAmount, payload.feeAmount); }
  catch { throw new HttpError(422, "Invalid deposit amount."); }
  if (!(await strowalletConfirmsSession(payload.sessionId, String(payload.transactionAmount).trim()))) {
    throw new HttpError(422, "StroWallet does not confirm this transfer. No wallet was credited.");
  }
  const owner = await getDoc(`virtualAccountOwners/${payload.accountNumber}`);
  const uid = str(owner?.data["uid"]);
  if (!uid) throw new HttpError(404, "Unknown deposit account.");
  const result = await creditDeposit(uid, { sessionId: payload.sessionId, amountMinor, accountNumber: payload.accountNumber, source: "webhook",
    senderName: str(payload.sourceAccountName).slice(0, 80), senderBank: str(payload.sourceBankName).slice(0, 60) });
  return { ok: true, duplicate: result.duplicate };
}

/** Admin credits a customer's transfer after StroWallet confirms the session ID and amount (for alerts that never arrived). */
export async function adminConfirmDeposit(admin: FirebaseCaller, input: { uid: string; sessionId: string; sentMinor: number; feeMinor: number }) {
  if (!(await getDoc(`users/${input.uid}`))) throw new HttpError(404, "User not found.");
  let amountMinor: number;
  try { amountMinor = depositCreditMinor(minorToNairaText(input.sentMinor), undefined, input.feeMinor / 100); }
  catch { throw new HttpError(422, "The fee must be less than the amount sent."); }
  if (!(await strowalletConfirmsSession(input.sessionId, minorToNairaText(input.sentMinor)))) {
    throw new HttpError(422, "StroWallet does not confirm a transfer with this session ID and amount. Check both on the bank receipt. No wallet was credited.");
  }
  const result = await creditDeposit(input.uid, { sessionId: input.sessionId, amountMinor, accountNumber: "", source: "admin", adminEmail: admin.email });
  if (result.duplicate && result.creditedUid !== input.uid) throw new HttpError(409, "This transfer was already credited to another customer.");
  return { duplicate: result.duplicate, balanceMinor: result.balanceMinor, creditedMinor: amountMinor };
}

export { batchGet };
