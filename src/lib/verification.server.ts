// Paid identity verification slips: admin pricing, wallet debit, ASPGET lookup, automatic refund. Server-only.
import { reserveBalance } from "../../firebase/functions/payment-logic.js";
import { getDoc, listDocs, runTransaction, type DocData } from "./firestore-admin.server";
import { HttpError } from "./firebase-auth.server";
import { aspgetBalance, aspgetVerify } from "./aspget.server";
import { assertNotBlocked, verifyPin } from "./wallet.server";
import {
  aspgetOutcome, customerVerificationServices, extractSlip, failureMessage, maskId, mergeVerificationServices, normalizeVerificationSave,
  selectVerificationService, validIdNumber, verificationDef, VERIFICATION_IDS, type SavedVerificationService, type VerificationServiceId,
} from "./verification-logic";

const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const str = (value: unknown) => (typeof value === "string" ? value : "");
const walletPath = (uid: string) => `users/${uid}/wallets/NGN`;
const txPath = (uid: string, reference: string) => `users/${uid}/transactions/${reference}`;
const slipPath = (uid: string, reference: string) => `users/${uid}/verifications/${reference}`;
// Firestore documents are limited to 1 MiB, so very large files are kept out of the record.
const MAX_PDF_CHARS = 600_000;
const MAX_PHOTO_CHARS = 250_000;

function toSaved(data: DocData, id: string): SavedVerificationService | null {
  if (!(VERIFICATION_IDS as readonly string[]).includes(id)) return null;
  return { id: id as VerificationServiceId, apiCostMinor: num(data["apiCostMinor"]), appPriceMinor: num(data["appPriceMinor"]), active: data["active"] === true };
}

async function savedServices() {
  return (await listDocs("verificationServices", 20)).map((doc) => toSaved(doc.data, doc.id)).filter((row): row is SavedVerificationService => row !== null);
}

// ---------- admin ----------
export async function adminVerificationServices() {
  const [saved, balance] = await Promise.all([savedServices(), aspgetBalance()]);
  return { rows: mergeVerificationServices(saved), providerBalanceMinor: balance.balanceMinor, providerError: balance.error };
}

export async function saveVerificationServices(rows: SavedVerificationService[], adminEmail: string) {
  let clean: SavedVerificationService[];
  try { clean = rows.map(normalizeVerificationSave); } catch (error) { throw new HttpError(422, (error as Error).message); }
  await runTransaction(async (tx) => {
    for (const row of clean) tx.set(`verificationServices/${row.id}`, { ...row, updatedAt: new Date(), updatedBy: adminEmail });
  });
  return { saved: clean.length };
}

// ---------- customer ----------
export async function activeVerificationServices() {
  return { services: customerVerificationServices(await savedServices()) };
}

function orderResult(order: DocData) {
  return { reference: str(order["reference"]), status: str(order["status"]), name: str(order["name"]), amountMinor: num(order["amountMinor"]),
    service: str(order["service"]), message: str(order["message"]) };
}

export interface VerificationInput { service: VerificationServiceId; idNumber: string; quotedMinor: number; reference: string; pin: string }

export async function purchaseVerification(uid: string, input: VerificationInput) {
  await assertNotBlocked(uid);
  const def = verificationDef(input.service);
  if (!def) throw new HttpError(422, "Unknown verification service.", true);
  let idNumber: string;
  try { idNumber = validIdNumber(input.service, input.idNumber); } catch (error) { throw new HttpError(422, (error as Error).message, true); }
  await verifyPin(uid, input.pin);

  const existing = await getDoc(txPath(uid, input.reference));
  if (existing) {
    if (existing.data["type"] !== "verification" || existing.data["service"] !== input.service) throw new HttpError(409, "This reference belongs to another order.");
    return orderResult(existing.data);
  }
  const savedDoc = await getDoc(`verificationServices/${input.service}`);
  let price: SavedVerificationService;
  try { price = selectVerificationService(savedDoc ? toSaved(savedDoc.data, input.service) : null, input.service, input.quotedMinor); }
  catch (error) { throw new HttpError(422, (error as Error).message, true); }

  const masked = maskId(idNumber);
  const claimed = await runTransaction(async (tx) => {
    const current = await tx.get(txPath(uid, input.reference));
    if (current) return { existing: current.data };
    const wallet = await tx.get(walletPath(uid));
    let next: number;
    try { next = reserveBalance(num(wallet?.data["balanceMinor"]), price.appPriceMinor); }
    catch (error) { throw new HttpError(422, (error as Error).message, true); }
    const now = new Date();
    const order = { reference: input.reference, type: "verification", service: input.service, name: `${def.label} · ${masked}`, idMasked: masked,
      amountMinor: price.appPriceMinor, costMinor: price.apiCostMinor, status: "pending", direction: "debit", createdAt: now, updatedAt: now };
    tx.set(walletPath(uid), { balanceMinor: next, updatedAt: now }, { merge: true });
    tx.set(txPath(uid, input.reference), order, { mustNotExist: true });
    return { order };
  });
  if ("existing" in claimed && claimed.existing) return orderResult(claimed.existing);

  const answer = await aspgetVerify(input.service, idNumber);
  const outcome = aspgetOutcome(answer.body, answer.ok);
  if (outcome.status === "failed") {
    const record = (answer.body ?? {}) as Record<string, unknown>;
    console.error("ASPGET verification not completed", input.service, answer.status, outcome.reason, String(record["message"] ?? "").slice(0, 200));
  }
  const slip = outcome.status === "success" ? extractSlip(answer.body) : null;
  const message = outcome.status === "success"
    ? slip?.slipPdf || slip?.slipUrl ? "Your official slip is ready." : "Verification successful. ASPGET returned the record details."
    : failureMessage(outcome.reason, def);

  return runTransaction(async (tx) => {
    const current = await tx.get(txPath(uid, input.reference));
    if (!current) throw new HttpError(404, "Order not found.");
    if (current.data["status"] !== "pending") return orderResult(current.data);
    const now = new Date();
    if (outcome.status === "failed") {
      const wallet = await tx.get(walletPath(uid));
      tx.set(walletPath(uid), { balanceMinor: num(wallet?.data["balanceMinor"]) + num(current.data["amountMinor"]), updatedAt: now }, { merge: true });
    } else if (slip) {
      const pdf = slip.slipPdf.length <= MAX_PDF_CHARS ? slip.slipPdf : "";
      if (slip.slipPdf && !pdf) console.error("ASPGET slip PDF too large to store", input.service, slip.slipPdf.length);
      tx.set(slipPath(uid, input.reference), { reference: input.reference, service: input.service, label: def.label, idMasked: masked,
        slipPdf: pdf, slipUrl: slip.slipUrl, photo: slip.photo.length <= MAX_PHOTO_CHARS ? slip.photo : "", fields: slip.fields, createdAt: now }, { mustNotExist: true });
    }
    const updated = { ...current.data, status: outcome.status, message, updatedAt: now };
    tx.set(txPath(uid, input.reference), updated);
    return orderResult(updated);
  });
}

/** The signed-in customer's own stored slip, for viewing and re-printing without paying again. */
export async function customerSlip(uid: string, reference: string) {
  const doc = await getDoc(slipPath(uid, reference));
  if (!doc) throw new HttpError(404, "This slip is not available.");
  const d = doc.data;
  const fields = Array.isArray(d["fields"]) ? (d["fields"] as unknown[]).map((item) => {
    const row = (item ?? {}) as Record<string, unknown>;
    return { label: str(row["label"]), value: str(row["value"]) };
  }) : [];
  return { reference, service: str(d["service"]), label: str(d["label"]), idMasked: str(d["idMasked"]), slipPdf: str(d["slipPdf"]), slipUrl: str(d["slipUrl"]),
    photo: str(d["photo"]), fields, createdAt: str(d["createdAt"]) };
}
