// Paid identity services: admin pricing, wallet debit, IDFixer lookups and status checks, CAC applications. Server-only.
import { reserveBalance } from "../../firebase/functions/payment-logic.js";
import { batchGet, commit, getDoc, listDocs, listGroup, runTransaction, setWrite, type DocData, type FirestoreDoc } from "./firestore-admin.server";
import { HttpError, type FirebaseCaller } from "./firebase-auth.server";
import { idfixerBalance, idfixerCall, idfixerPrices } from "./idfixer.server";
import { assertNotBlocked, verifyPin } from "./wallet.server";
import {
  buildCacApplication, buildProviderCall, cacReviewError, customerVerificationServices, extractSlip, idfixerOutcome, idfixerStatus, mergeVerificationServices,
  normalizeVerificationSave, providerCosts, selectVerificationService, validateCacFields, verificationDef, CAC_DOCUMENTS, CAC_FIELD_KEYS, CAC_TYPES, VERIFICATION_IDS,
  type CacDocumentKey, type CacFields, type CacStatus, type CacType, type ProviderCall, type ProviderOutcome, type SavedVerificationService, type SlipContent, type VerificationServiceId,
} from "./verification-logic";

const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const str = (value: unknown) => (typeof value === "string" ? value : "");
const walletPath = (uid: string) => `users/${uid}/wallets/NGN`;
const txPath = (uid: string, reference: string) => `users/${uid}/transactions/${reference}`;
const requestPath = (uid: string, reference: string) => `users/${uid}/verifications/${reference}`;
const partPath = (uid: string, reference: string, part: string) => `${requestPath(uid, reference)}/parts/${part}`;
const cacPath = (uid: string, reference: string) => `users/${uid}/cacApplications/${reference}`;
const cacDocPath = (uid: string, reference: string, key: string) => `${cacPath(uid, reference)}/documents/${key}`;
// Firestore documents are limited to 1 MiB, so a slip PDF is stored as several parts beside its request.
const PDF_PART_CHARS = 700_000;
const MAX_PDF_PARTS = 12;
const MAX_PHOTO_CHARS = 250_000;
export const MAX_CAC_DOCUMENT_CHARS = 700_000;
const OPEN_STATUSES = ["pending", "processing", "review"];
const HOLD_MESSAGE = "We could not confirm this request with our partner yet. Your payment is on hold while our team checks it; you will either get your result or a refund.";

function toSaved(data: DocData, id: string): SavedVerificationService | null {
  if (!(VERIFICATION_IDS as readonly string[]).includes(id)) return null;
  return { id: id as VerificationServiceId, apiCostMinor: num(data["apiCostMinor"]), appPriceMinor: num(data["appPriceMinor"]), active: data["active"] === true };
}

async function savedServices() {
  return (await listDocs("verificationServices", 50)).map((doc) => toSaved(doc.data, doc.id)).filter((row): row is SavedVerificationService => row !== null);
}

// ---------- admin: pricing ----------
export async function adminVerificationServices() {
  const [saved, balance] = await Promise.all([savedServices(), idfixerBalance()]);
  return { rows: mergeVerificationServices(saved), providerBalanceMinor: balance.balanceMinor, providerError: balance.error };
}

export async function saveVerificationServices(rows: SavedVerificationService[], adminEmail: string) {
  let clean: SavedVerificationService[];
  try { clean = rows.map(normalizeVerificationSave); } catch (error) { throw new HttpError(422, (error as Error).message); }
  await runTransaction(async (tx) => {
    for (const row of clean) tx.set(`verificationServices/${row.id}`, { ...row, updatedAt: new Date(), updatedBy: adminEmail }, { merge: true });
  });
  return { saved: clean.length };
}

/** Copies what IDFixer charges for each service into the API cost column. Selling prices are never touched. */
export async function syncVerificationPrices(adminEmail: string) {
  const prices = await idfixerPrices();
  if (prices.error) throw new HttpError(502, prices.error);
  const costs = providerCosts(prices.services);
  await runTransaction(async (tx) => {
    for (const [id, apiCostMinor] of costs) tx.set(`verificationServices/${id}`, { id, apiCostMinor, costSyncedAt: new Date(), updatedBy: adminEmail }, { merge: true });
  });
  return { updated: costs.size };
}

// ---------- customer: catalogue ----------
export async function activeVerificationServices() {
  return { services: customerVerificationServices(await savedServices()) };
}

function requestView(d: DocData) {
  return { kind: "request" as const, reference: str(d["reference"]), service: str(d["service"]), label: str(d["label"]), summary: str(d["summary"]), amountMinor: num(d["amountMinor"]),
    status: str(d["status"]), message: str(d["message"]), hasSlip: d["hasSlip"] === true, canCheck: d["status"] === "processing" && Boolean(str(d["providerReference"])), createdAt: str(d["createdAt"]) };
}

// ---------- customer: buy a slip or retrieval ----------
export interface VerificationInput { service: VerificationServiceId; fields: Record<string, unknown>; quotedMinor: number; reference: string; pin: string }

export async function purchaseVerification(uid: string, input: VerificationInput) {
  await assertNotBlocked(uid);
  const def = verificationDef(input.service);
  if (!def || def.mode === "registration") throw new HttpError(422, "Unknown service.", true);
  let call: ProviderCall;
  try { call = buildProviderCall(input.service, input.fields); } catch (error) { throw new HttpError(422, (error as Error).message, true); }
  if (!process.env["IDFIXER_API_KEY"]) throw new HttpError(503, "This service is not available yet. Please try again later.", true);
  await verifyPin(uid, input.pin);

  const existing = await getDoc(requestPath(uid, input.reference));
  if (existing) {
    if (existing.data["service"] !== input.service) throw new HttpError(409, "This reference belongs to another order.");
    return requestView(existing.data);
  }
  const savedDoc = await getDoc(`verificationServices/${input.service}`);
  let price: SavedVerificationService;
  try { price = selectVerificationService(savedDoc ? toSaved(savedDoc.data, input.service) : null, input.service, input.quotedMinor); }
  catch (error) { throw new HttpError(422, (error as Error).message, true); }

  const claimed = await runTransaction(async (tx) => {
    const current = await tx.get(requestPath(uid, input.reference));
    if (current) return current.data;
    if (await tx.get(txPath(uid, input.reference))) throw new HttpError(409, "This reference belongs to another order.");
    const wallet = await tx.get(walletPath(uid));
    let next: number;
    try { next = reserveBalance(num(wallet?.data["balanceMinor"]), price.appPriceMinor); }
    catch (error) { throw new HttpError(422, (error as Error).message, true); }
    const now = new Date();
    const shared = { reference: input.reference, service: input.service, amountMinor: price.appPriceMinor, status: "pending", createdAt: now, updatedAt: now };
    tx.set(walletPath(uid), { balanceMinor: next, updatedAt: now }, { merge: true });
    tx.set(txPath(uid, input.reference), { ...shared, type: "verification", name: `${def.label} · ${call.summary}`, idMasked: call.summary, costMinor: price.apiCostMinor, direction: "debit" }, { mustNotExist: true });
    tx.set(requestPath(uid, input.reference), { ...shared, uid, label: def.label, category: def.category, mode: def.mode, summary: call.summary, providerReference: "", message: "", hasSlip: false }, { mustNotExist: true });
    return null;
  });
  if (claimed) return requestView(claimed);

  const answer = await idfixerCall(call.path, call.body);
  const outcome: ProviderOutcome = answer.kind === "http" ? idfixerOutcome(def.mode, answer.status, answer.body) : { status: "unknown" };
  if (outcome.status === "unknown") console.error("IDFixer outcome unknown, held for review", input.service, answer.kind, answer.status);
  return settle(uid, input.reference, outcome, answer.body);
}

/** Saves the returned slip beside the request (PDF in parts, details in one record). */
async function storeSlip(uid: string, reference: string, slip: SlipContent): Promise<boolean> {
  const parts = Math.ceil(slip.slipPdf.length / PDF_PART_CHARS);
  const keepPdf = parts > 0 && parts <= MAX_PDF_PARTS;
  if (parts > MAX_PDF_PARTS) console.error("IDFixer slip PDF too large to store", reference, slip.slipPdf.length);
  for (let i = 0; keepPdf && i < parts; i += 1) {
    await commit([setWrite(partPath(uid, reference, `pdf${i}`), { data: slip.slipPdf.slice(i * PDF_PART_CHARS, (i + 1) * PDF_PART_CHARS) })]);
  }
  const photo = !keepPdf && slip.photo.length <= MAX_PHOTO_CHARS ? slip.photo : "";
  await commit([setWrite(partPath(uid, reference, "content"), { pdfParts: keepPdf ? parts : 0, photo, fields: slip.fields })]);
  return keepPdf || Boolean(photo) || slip.fields.length > 0;
}

/** Records the provider's answer once: success keeps the money, a confirmed failure refunds, anything unclear is held for review. */
async function settle(uid: string, reference: string, outcome: ProviderOutcome, body: unknown) {
  const hasSlip = outcome.status === "success" ? await storeSlip(uid, reference, extractSlip(body)) : false;
  return runTransaction(async (tx) => {
    const [order, request] = [await tx.get(txPath(uid, reference)), await tx.get(requestPath(uid, reference))];
    if (!order || !request) throw new HttpError(404, "Order not found.");
    if (order.data["status"] !== "pending" || !OPEN_STATUSES.includes(str(request.data["status"]))) return requestView(request.data);
    const now = new Date();
    let change: DocData;
    if (outcome.status === "unknown") {
      change = { status: "review", message: HOLD_MESSAGE };
      tx.set(txPath(uid, reference), { message: HOLD_MESSAGE, needsReview: true, updatedAt: now }, { merge: true });
    } else if (outcome.status === "processing") {
      change = { status: "processing", message: outcome.message, providerReference: outcome.providerReference };
      tx.set(txPath(uid, reference), { message: outcome.message, updatedAt: now }, { merge: true });
    } else if (outcome.status === "failed") {
      const wallet = await tx.get(walletPath(uid));
      tx.set(walletPath(uid), { balanceMinor: num(wallet?.data["balanceMinor"]) + num(order.data["amountMinor"]), updatedAt: now }, { merge: true });
      change = { status: "failed", message: outcome.message };
      tx.set(txPath(uid, reference), { status: "failed", message: outcome.message, needsReview: false, updatedAt: now }, { merge: true });
    } else {
      const message = hasSlip ? outcome.message : "Completed.";
      change = { status: "success", message, hasSlip, providerReference: outcome.providerReference || str(request.data["providerReference"]) };
      tx.set(txPath(uid, reference), { status: "success", message, needsReview: false, updatedAt: now }, { merge: true });
    }
    tx.set(requestPath(uid, reference), { ...change, updatedAt: now }, { merge: true });
    return requestView({ ...request.data, ...change });
  });
}

/** Free status check for requests IDFixer finishes later (BVN retrieval, CAC retrieval). */
export async function refreshVerification(uid: string, reference: string) {
  const request = await getDoc(requestPath(uid, reference));
  if (!request) throw new HttpError(404, "Request not found.");
  const providerReference = str(request.data["providerReference"]);
  if (request.data["status"] !== "processing" || !providerReference) return requestView(request.data);
  const isBvn = request.data["service"] === "bvn_retrieval";
  const answer = await idfixerCall(isBvn ? "/bvn/retrieval-status" : "/cac/status", isBvn ? { transaction_id: providerReference } : { reference: providerReference, include_files: true }, 60_000);
  const state = answer.kind === "http" ? idfixerStatus(answer.status, answer.body) : { state: "unknown" as const, message: "" };
  if (state.state === "success") return settle(uid, reference, { status: "success", providerReference, message: state.message }, answer.body);
  if (state.state === "failed") return settle(uid, reference, { status: "failed", message: state.message }, answer.body);
  return { ...requestView(request.data), message: state.message || str(request.data["message"]) };
}

/** The signed-in customer's own stored slip, for viewing and re-printing without paying again. */
export async function customerSlip(uid: string, reference: string) {
  const request = await getDoc(requestPath(uid, reference));
  if (!request || request.data["status"] !== "success") throw new HttpError(404, "This slip is not available.");
  const content = await getDoc(partPath(uid, reference, "content"));
  const parts = num(content?.data["pdfParts"]);
  const paths = Array.from({ length: parts }, (_, i) => partPath(uid, reference, `pdf${i}`));
  const stored = await batchGet(paths);
  const slipPdf = paths.map((path) => str(stored.get(path)?.data["data"])).join("");
  const fields = Array.isArray(content?.data["fields"]) ? (content.data["fields"] as unknown[]).map((item) => {
    const row = (item ?? {}) as Record<string, unknown>;
    return { label: str(row["label"]), value: str(row["value"]) };
  }) : [];
  return { reference, service: str(request.data["service"]), label: str(request.data["label"]), idMasked: str(request.data["summary"]), message: str(request.data["message"]),
    slipPdf, photo: str(content?.data["photo"]), fields, createdAt: str(request.data["createdAt"]) };
}

function cacView(d: DocData) {
  return { kind: "cac" as const, reference: str(d["reference"]), service: str(d["service"]), label: str(d["label"]), summary: str(d["proposedName1"]), amountMinor: num(d["amountMinor"]),
    status: str(d["status"]), message: str(d["adminNote"]), refunded: d["refunded"] === true, createdAt: str(d["createdAt"]) };
}

/** The customer's recent slips, retrievals and CAC applications, newest first. */
export async function customerRequests(uid: string) {
  const [requests, applications] = await Promise.all([listDocs(`users/${uid}/verifications`, 300), listDocs(`users/${uid}/cacApplications`, 100)]);
  const items = [...requests.map((doc) => requestView(doc.data)), ...applications.map((doc) => cacView(doc.data))]
    .filter((item) => item.reference).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 30);
  return { items };
}

// ---------- customer: CAC registration form ----------
export interface CacInput { type: CacType; fields: Record<string, unknown>; documents: Record<CacDocumentKey, string>; quotedMinor: number; reference: string; pin: string }

export async function submitCacApplication(uid: string, input: CacInput) {
  await assertNotBlocked(uid);
  const type = CAC_TYPES.find((item) => item.value === input.type);
  const def = type ? verificationDef(type.service) : null;
  if (!type || !def) throw new HttpError(422, "Choose a registration type.", true);
  const fields: CacFields = {};
  for (const key of CAC_FIELD_KEYS) {
    const value = input.fields[key];
    fields[key] = typeof value === "string" ? value.trim().slice(0, key === "nature_of_business" || key.endsWith("_landmark") ? 300 : 150) : "";
  }
  const problem = validateCacFields(fields);
  if (problem) throw new HttpError(422, problem, true);
  for (const doc of CAC_DOCUMENTS) {
    const file = input.documents[doc.key];
    if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(file) || file.length > MAX_CAC_DOCUMENT_CHARS) throw new HttpError(422, `Upload a clear photo of your ${doc.label.toLowerCase()}.`, true);
  }
  await verifyPin(uid, input.pin);

  const existing = await getDoc(cacPath(uid, input.reference));
  if (existing) return cacView(existing.data);
  const savedDoc = await getDoc(`verificationServices/${type.service}`);
  let price: SavedVerificationService;
  try { price = selectVerificationService(savedDoc ? toSaved(savedDoc.data, type.service) : null, type.service, input.quotedMinor); }
  catch (error) { throw new HttpError(422, (error as Error).message, true); }
  const application = buildCacApplication(fields);

  // The fee, the application and its three documents are saved together, or not at all.
  return runTransaction(async (tx) => {
    const current = await tx.get(cacPath(uid, input.reference));
    if (current) return cacView(current.data);
    if (await tx.get(txPath(uid, input.reference))) throw new HttpError(409, "This reference belongs to another order.");
    const wallet = await tx.get(walletPath(uid));
    let next: number;
    try { next = reserveBalance(num(wallet?.data["balanceMinor"]), price.appPriceMinor); }
    catch (error) { throw new HttpError(422, (error as Error).message, true); }
    const now = new Date();
    const record = { reference: input.reference, uid, type: type.value, service: type.service, label: def.label, ...application,
      amountMinor: price.appPriceMinor, status: "pending", adminNote: "", refunded: false, createdAt: now, updatedAt: now };
    tx.set(walletPath(uid), { balanceMinor: next, updatedAt: now }, { merge: true });
    tx.set(txPath(uid, input.reference), { reference: input.reference, type: "verification", service: type.service, name: `${def.label} · ${application.proposedName1}`,
      amountMinor: price.appPriceMinor, costMinor: price.apiCostMinor, status: "success", direction: "debit", message: "Application submitted for review.", createdAt: now, updatedAt: now }, { mustNotExist: true });
    tx.set(cacPath(uid, input.reference), record, { mustNotExist: true });
    for (const doc of CAC_DOCUMENTS) tx.set(cacDocPath(uid, input.reference, doc.key), { dataUrl: input.documents[doc.key], createdAt: now }, { mustNotExist: true });
    return cacView(record);
  });
}

// ---------- admin: requests and CAC applications ----------
const uidOf = (doc: FirestoreDoc) => doc.path.split("/")[1] ?? "";

async function userNames(uids: string[]) {
  const users = await batchGet([...new Set(uids)].filter(Boolean).map((uid) => `users/${uid}`));
  return (uid: string) => {
    const data = users.get(`users/${uid}`)?.data;
    return { userName: str(data?.["displayName"]) || "UNITYSUB User", userEmail: str(data?.["email"]) };
  };
}

export async function adminIdentityRequests() {
  const docs = (await listGroup("verifications", 1000)).filter((doc) => str(doc.data["reference"]));
  const user = await userNames(docs.map(uidOf));
  const rows = docs.map((doc) => ({ ...requestView(doc.data), uid: uidOf(doc), ...user(uidOf(doc)) })).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { rows: rows.slice(0, 500) };
}

/** Gives the money back for a request that never produced a result. */
export async function adminRefundRequest(admin: FirebaseCaller, uid: string, reference: string) {
  return runTransaction(async (tx) => {
    const [order, request] = [await tx.get(txPath(uid, reference)), await tx.get(requestPath(uid, reference))];
    if (!order || !request) throw new HttpError(404, "Request not found.");
    if (order.data["status"] !== "pending" || !OPEN_STATUSES.includes(str(request.data["status"]))) throw new HttpError(409, "This request is already settled.");
    const wallet = await tx.get(walletPath(uid));
    const now = new Date();
    const message = "This request could not be completed. Your wallet has been refunded.";
    tx.set(walletPath(uid), { balanceMinor: num(wallet?.data["balanceMinor"]) + num(order.data["amountMinor"]), updatedAt: now }, { merge: true });
    tx.set(txPath(uid, reference), { status: "failed", message, needsReview: false, refundedBy: admin.email, updatedAt: now }, { merge: true });
    tx.set(requestPath(uid, reference), { status: "failed", message, refundedBy: admin.email, updatedAt: now }, { merge: true });
    return { refundedMinor: num(order.data["amountMinor"]) };
  });
}

export async function adminCacApplications() {
  const docs = (await listGroup("cacApplications", 1000)).filter((doc) => str(doc.data["reference"]));
  const user = await userNames(docs.map(uidOf));
  const rows = docs.map((doc) => {
    const d = doc.data;
    const a = (d["applicant"] ?? {}) as Record<string, unknown>;
    return { uid: uidOf(doc), ...user(uidOf(doc)), reference: str(d["reference"]), type: str(d["type"]), label: str(d["label"]),
      proposedName1: str(d["proposedName1"]), proposedName2: str(d["proposedName2"]), natureOfBusiness: str(d["natureOfBusiness"]),
      businessAddress: str(d["businessAddress"]), residentialAddress: str(d["residentialAddress"]),
      applicant: { fullName: str(a["fullName"]), surname: str(a["surname"]), firstName: str(a["firstName"]), otherName: str(a["otherName"]), dateOfBirth: str(a["dateOfBirth"]),
        gender: str(a["gender"]), phone: str(a["phone"]), email: str(a["email"]), nin: str(a["nin"]) },
      amountMinor: num(d["amountMinor"]), status: str(d["status"]), adminNote: str(d["adminNote"]), refunded: d["refunded"] === true, createdAt: str(d["createdAt"]) };
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { rows };
}

export async function adminCacDocument(uid: string, reference: string, key: CacDocumentKey) {
  const doc = await getDoc(cacDocPath(uid, reference, key));
  if (!doc) throw new HttpError(404, "This document is not available.");
  return { dataUrl: str(doc.data["dataUrl"]) };
}

/** The admin's decision on an application; rejecting can also return the fee to the customer's wallet. */
export async function adminUpdateCac(admin: FirebaseCaller, input: { uid: string; reference: string; status: CacStatus; note: string; refund: boolean }) {
  const problem = cacReviewError(input.status, input.note);
  if (problem) throw new HttpError(422, problem);
  return runTransaction(async (tx) => {
    const application = await tx.get(cacPath(input.uid, input.reference));
    if (!application) throw new HttpError(404, "Application not found.");
    const alreadyRefunded = application.data["refunded"] === true;
    if (alreadyRefunded && input.status !== "rejected") throw new HttpError(409, "This application was refunded, so it stays rejected.");
    const refundNow = input.refund && input.status === "rejected" && !alreadyRefunded;
    const now = new Date();
    if (refundNow) {
      const wallet = await tx.get(walletPath(input.uid));
      tx.set(walletPath(input.uid), { balanceMinor: num(wallet?.data["balanceMinor"]) + num(application.data["amountMinor"]), updatedAt: now }, { merge: true });
      tx.set(txPath(input.uid, input.reference), { status: "failed", message: `Application rejected and refunded: ${input.note.trim()}`, refundedBy: admin.email, updatedAt: now }, { merge: true });
    }
    tx.set(cacPath(input.uid, input.reference), { status: input.status, adminNote: input.note.trim(), reviewedBy: admin.email, refunded: alreadyRefunded || refundNow, updatedAt: now }, { merge: true });
    return { status: input.status, refunded: alreadyRefunded || refundNow };
  });
}
