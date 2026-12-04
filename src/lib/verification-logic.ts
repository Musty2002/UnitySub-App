// Pure, client-safe rules for paid identity services (IDFixer slips and retrievals, CAC registration). Unit tested.

export const VERIFICATION_IDS = [
  "nin_premium_slip", "nin_standard_slip", "nin_regular_slip", "nin_by_phone",
  "bvn_premium_slip", "bvn_standard_slip", "bvn_retrieval",
  "cac_retrieval", "cac_reg_business_name", "cac_reg_company", "cac_reg_ngo",
] as const;
export type VerificationServiceId = (typeof VERIFICATION_IDS)[number];

/** Customer categories, in display order. */
export const VERIFICATION_CATEGORIES = ["NIN & BVN", "CAC"] as const;

/** instant: slip in the answer. async/manual: IDFixer finishes later. registration: handled by the UNITYSUB admin. */
export type VerificationMode = "instant" | "async" | "manual" | "registration";

export interface FieldDef {
  key: string; label: string; placeholder?: string; kind: "digits11" | "name" | "text" | "select";
  optional?: boolean; maxLength?: number; options?: { value: string; label: string }[];
}

export interface VerificationServiceDef {
  id: VerificationServiceId; label: string; short: string; category: (typeof VERIFICATION_CATEGORIES)[number]; description: string;
  mode: VerificationMode;
  /** IDFixer endpoint, also its code in the price list. Null for services the admin handles. */
  providerCode: string | null;
  /** Price-list code used only as a cost guide for services the admin handles. */
  priceCode?: string;
  fields: FieldDef[];
}

const NIN: FieldDef[] = [{ key: "nin", label: "NIN", placeholder: "Enter 11-digit NIN", kind: "digits11" }];
const BVN: FieldDef[] = [{ key: "bvn", label: "BVN", placeholder: "Enter 11-digit BVN", kind: "digits11" }];
const PHONE: FieldDef = { key: "phone", label: "Phone number", placeholder: "08012345678", kind: "digits11" };

export const VERIFICATION_SERVICES: VerificationServiceDef[] = [
  { id: "nin_premium_slip", label: "NIN Premium Slip", short: "NIN", category: "NIN & BVN", description: "Official premium slip with photo", mode: "instant", providerCode: "nin/premium-slip", fields: NIN },
  { id: "nin_standard_slip", label: "NIN Standard Slip", short: "NIN", category: "NIN & BVN", description: "Official standard slip", mode: "instant", providerCode: "nin/standard-slip", fields: NIN },
  { id: "nin_regular_slip", label: "NIN Regular Slip", short: "NIN", category: "NIN & BVN", description: "Official regular slip", mode: "instant", providerCode: "nin/regular-slip", fields: NIN },
  { id: "nin_by_phone", label: "NIN by Phone Number", short: "NIN", category: "NIN & BVN", description: "Find a NIN slip from its phone number", mode: "instant", providerCode: "nin/by-phone", fields: [PHONE] },
  { id: "bvn_premium_slip", label: "BVN Premium Slip", short: "BVN", category: "NIN & BVN", description: "Official premium slip with photo", mode: "instant", providerCode: "bvn/premium-slip", fields: BVN },
  { id: "bvn_standard_slip", label: "BVN Standard Slip", short: "BVN", category: "NIN & BVN", description: "Official standard slip", mode: "instant", providerCode: "bvn/standard-slip", fields: BVN },
  { id: "bvn_retrieval", label: "BVN Retrieval", short: "BVN", category: "NIN & BVN", description: "Find a BVN from phone number and name", mode: "async", providerCode: "bvn/retrieval", fields: [
    { ...PHONE, label: "Phone number linked to BVN" },
    { key: "first_name", label: "First name", kind: "name", maxLength: 50 },
    { key: "middle_name", label: "Middle name", kind: "name", maxLength: 50, optional: true },
    { key: "last_name", label: "Surname", kind: "name", maxLength: 50 },
  ] },
  { id: "cac_retrieval", label: "CAC Document Retrieval", short: "CAC", category: "CAC", description: "Certificate, status report or MEMART", mode: "manual", providerCode: "cac/retrieval", fields: [
    { key: "cac_name", label: "Business / company name", kind: "text", maxLength: 150, optional: true },
    { key: "registration_number", label: "RC / BN number", placeholder: "e.g. RC1234567", kind: "text", maxLength: 30, optional: true },
    { key: "retrieval_document", label: "Document", kind: "select", options: [
      { value: "certificate", label: "Certificate" }, { value: "status_report", label: "Status report" }, { value: "memart", label: "MEMART" },
    ] },
  ] },
  { id: "cac_reg_business_name", label: "Business Name Registration", short: "CAC", category: "CAC", description: "Fill the form; our team files it with CAC", mode: "registration", providerCode: null, priceCode: "cac/registration (business_name)", fields: [] },
  { id: "cac_reg_company", label: "Company (LTD) Registration", short: "CAC", category: "CAC", description: "Fill the form; our team files it with CAC", mode: "registration", providerCode: null, priceCode: "cac/registration (company)", fields: [] },
  { id: "cac_reg_ngo", label: "NGO / Association Registration", short: "CAC", category: "CAC", description: "Fill the form; our team files it with CAC", mode: "registration", providerCode: null, priceCode: "cac/registration (ngo)", fields: [] },
];

export function verificationDef(id: string): VerificationServiceDef | null {
  return VERIFICATION_SERVICES.find((service) => service.id === id) ?? null;
}

export interface SavedVerificationService { id: VerificationServiceId; apiCostMinor: number; appPriceMinor: number; active: boolean }

export interface AdminVerificationRow extends SavedVerificationService {
  label: string; category: string; mode: VerificationMode; providerCode: string | null; saved: boolean; marginMinor: number;
}

/** Every service the app knows, joined with the admin's saved cost, price and activation. */
export function mergeVerificationServices(saved: SavedVerificationService[]): AdminVerificationRow[] {
  const byId = new Map(saved.map((row) => [row.id, row]));
  return VERIFICATION_SERVICES.map((def) => {
    const row = byId.get(def.id);
    const apiCostMinor = row?.apiCostMinor ?? 0;
    const appPriceMinor = row?.appPriceMinor ?? 0;
    return { id: def.id, label: def.label, category: def.category, mode: def.mode, providerCode: def.providerCode, saved: Boolean(row),
      apiCostMinor, appPriceMinor, active: row?.active ?? false, marginMinor: appPriceMinor - apiCostMinor };
  });
}

/** A service can only be switched on once it has a selling price. */
export function normalizeVerificationSave(input: SavedVerificationService): SavedVerificationService {
  const def = verificationDef(input.id);
  if (!def) throw new Error("Unknown service.");
  if (!Number.isSafeInteger(input.apiCostMinor) || input.apiCostMinor < 0) throw new Error(`Enter a valid API cost for ${def.label}.`);
  if (!Number.isSafeInteger(input.appPriceMinor) || input.appPriceMinor < 0) throw new Error(`Enter a valid selling price for ${def.label}.`);
  if (input.active && input.appPriceMinor <= 0) throw new Error(`Set a selling price for ${def.label} before activating it.`);
  return { id: def.id, apiCostMinor: input.apiCostMinor, appPriceMinor: input.appPriceMinor, active: input.active };
}

/** IDFixer's price list (naira per successful call) matched to our services, in kobo. */
export function providerCosts(list: unknown): Map<VerificationServiceId, number> {
  const out = new Map<VerificationServiceId, number>();
  if (!Array.isArray(list)) return out;
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const code = String(row["code"] ?? "").replace(/^\/+/, "").toLowerCase();
    const price = Number(row["price"]);
    const def = VERIFICATION_SERVICES.find((service) => (service.providerCode ?? service.priceCode) === code);
    if (def && Number.isFinite(price) && price >= 0) out.set(def.id, Math.round(price * 100));
  }
  return out;
}

export interface CustomerVerificationService {
  id: VerificationServiceId; label: string; short: string; category: string; description: string; mode: VerificationMode; fields: FieldDef[];
  available: boolean; priceMinor: number;
}

/** Customers see every service; only activated and priced ones can be bought, at the app price (never the API cost). */
export function customerVerificationServices(saved: SavedVerificationService[]): CustomerVerificationService[] {
  return mergeVerificationServices(saved).map((row) => {
    const def = verificationDef(row.id)!;
    const available = row.active && row.appPriceMinor > 0;
    return { id: row.id, label: row.label, short: def.short, category: row.category, description: def.description, mode: def.mode, fields: def.fields,
      available, priceMinor: available ? row.appPriceMinor : 0 };
  });
}

/** The customer must pay exactly the current app price of an available service. */
export function selectVerificationService(saved: SavedVerificationService | null, id: string, quotedMinor: number): SavedVerificationService {
  if (!verificationDef(id) || !saved || !saved.active || !(saved.appPriceMinor > 0)) throw new Error("This service is not available right now.");
  if (saved.appPriceMinor !== quotedMinor) throw new Error("The service price changed. Close this form and review the new price.");
  return saved;
}

/** Shows only the first 3 and last 2 characters of an ID or phone number. */
export function maskId(value: string): string {
  if (value.length <= 5) return "*".repeat(value.length);
  return `${value.slice(0, 3)}${"*".repeat(value.length - 5)}${value.slice(-2)}`;
}

const NAME = /^[A-Za-z' -]{2,50}$/;
const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

export interface ProviderCall { path: string; body: Record<string, string>; summary: string }

/** Checks what the customer typed and builds the IDFixer request for a service. */
export function buildProviderCall(id: string, input: Record<string, unknown>): ProviderCall {
  const def = verificationDef(id);
  if (!def || !def.providerCode) throw new Error("Unknown service.");
  const body: Record<string, string> = {};
  for (const field of def.fields) {
    const raw = text(input[field.key], field.maxLength ?? 150);
    const value = field.kind === "digits11" ? raw.replace(/[\s-]/g, "") : raw;
    if (!value) { if (field.optional) continue; throw new Error(`Enter the ${field.label.toLowerCase()}.`); }
    if (field.kind === "digits11" && !/^\d{11}$/.test(value)) throw new Error(`${field.label} must be exactly 11 digits.`);
    if (field.kind === "name" && !NAME.test(value)) throw new Error(`Enter a valid ${field.label.toLowerCase()}.`);
    if (field.kind === "select" && !field.options?.some((option) => option.value === value)) throw new Error(`Choose the ${field.label.toLowerCase()}.`);
    body[field.key] = value;
  }
  let summary = "";
  if (id === "cac_retrieval") {
    if (!body["cac_name"] && !body["registration_number"]) throw new Error("Enter the business name or the RC/BN number.");
    summary = body["cac_name"] || body["registration_number"] || "";
  } else if (id === "bvn_retrieval") {
    body["retrieval_type"] = "bvn_retrieval";
    summary = `${body["first_name"]} ${body["last_name"]} · ${maskId(body["phone"] ?? "")}`;
  } else {
    if (id === "nin_by_phone") body["variant"] = "premium";
    summary = maskId(body["nin"] ?? body["bvn"] ?? body["phone"] ?? "");
  }
  return { path: `/${def.providerCode}`, body, summary };
}

export type ProviderOutcome =
  | { status: "success" | "processing"; providerReference: string; message: string }
  | { status: "failed"; message: string }
  | { status: "unknown" };

const obj = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const NOT_CHARGED_STATUSES = [400, 401, 403, 404, 422, 502, 503];

/**
 * Reads IDFixer's answer to a paid call. Only an answer IDFixer says was not charged is refunded;
 * a timeout or unreadable answer stays on hold for review, because IDFixer may have charged and delivered.
 */
export function idfixerOutcome(mode: VerificationMode, httpStatus: number, body: unknown): ProviderOutcome {
  const record = obj(body);
  if (httpStatus >= 200 && httpStatus < 300 && record["success"] === true) {
    const providerReference = String(record["transaction_id"] ?? record["reference"] ?? "");
    return mode === "instant"
      ? { status: "success", providerReference, message: "Your official slip is ready." }
      : { status: "processing", providerReference, message: mode === "async" ? "Submitted. Check the status in a few minutes." : "Submitted. Our partner's team is processing it; check the status later." };
  }
  if (record["success"] === false && (record["charged"] === false || NOT_CHARGED_STATUSES.includes(httpStatus))) {
    const code = String(record["error_code"] ?? "");
    const raw = String(record["message"] ?? "").replace(/\s*You were not charged\.?/i, "").trim().slice(0, 200);
    const customerFault = [400, 404].includes(httpStatus) && !/balance|api[_ ]?key/i.test(raw) && !["UPSTREAM_UNAVAILABLE", "SERVICE_PAUSED", "SERVICE_UNAVAILABLE"].includes(code);
    return { status: "failed", message: `${customerFault && raw ? raw : "This service is temporarily unavailable. Please try again later."} Your wallet has been refunded.` };
  }
  return { status: "unknown" };
}

/** Reads a free IDFixer status check for a BVN retrieval or CAC request. */
export function idfixerStatus(httpStatus: number, body: unknown): { state: "success" | "failed" | "processing" | "unknown"; message: string } {
  const record = obj(body);
  if (httpStatus < 200 || httpStatus >= 300 || record["success"] !== true) return { state: "unknown", message: "" };
  const data = obj(record["data"]);
  const status = String(data["status"] ?? "").toLowerCase().replace(/[\s_]+/g, "-");
  const note = String(data["admin_response"] ?? data["message"] ?? "").slice(0, 300);
  if (["successful", "completed", "success"].includes(status)) return { state: "success", message: note || "Completed." };
  if (status === "failed") return { state: "failed", message: `${note || "The request could not be completed."} Your wallet has been refunded.` };
  return status ? { state: "processing", message: note || "Still being processed. Check again later." } : { state: "unknown", message: "" };
}

export interface SlipContent { slipPdf: string; photo: string; fields: { label: string; value: string }[] }

const humanize = (key: string) => key.replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/\s+/g, " ").trim().replace(/\b\w/g, (c) => c.toUpperCase());
const BASE64 = /^[A-Za-z0-9+/=\s]+$/;
const SKIPPED_KEYS = ["success", "api_key", "status", "message", "transaction_id", "reference", "refunded", "index", "extension", "size", "created_at", "updated_at"];

/** Pulls the official slip PDF, the photo and the record details out of IDFixer's answer. Nothing is redrawn by the app. */
export function extractSlip(body: unknown): SlipContent {
  const out: SlipContent = { slipPdf: "", photo: "", fields: [] };
  const visit = (value: unknown, key: string, depth: number) => {
    if (depth > 5 || value === null || value === undefined || SKIPPED_KEYS.includes(key)) return;
    const k = key.toLowerCase();
    if (typeof value === "string") {
      const v = value.trim();
      if (!v) return;
      const pdf = v.replace(/^data:application\/pdf;base64,/i, "");
      if (pdf.startsWith("JVBERi0")) { out.slipPdf ||= pdf.replace(/\s/g, ""); return; }
      if (/^data:image\/(png|jpe?g|webp);base64,/i.test(v)) { out.photo ||= v; return; }
      if (v.length > 200 && BASE64.test(v)) {
        if (v.startsWith("/9j/") || v.startsWith("iVBOR") || /photo|image|picture|face|passport/.test(k)) out.photo ||= `data:image/${v.startsWith("iVBOR") ? "png" : "jpeg"};base64,${v.replace(/\s/g, "")}`;
        return;
      }
      if (v.length <= 300 && out.fields.length < 60) out.fields.push({ label: humanize(key), value: v });
      return;
    }
    if (typeof value === "number" || typeof value === "boolean") {
      if (out.fields.length < 60) out.fields.push({ label: humanize(key), value: String(value) });
      return;
    }
    if (Array.isArray(value)) { value.forEach((item) => visit(item, key, depth + 1)); return; }
    for (const [childKey, child] of Object.entries(value as Record<string, unknown>)) visit(child, childKey, depth + 1);
  };
  for (const [key, value] of Object.entries(obj(body))) visit(value, key, 0);
  return out;
}

// ---------- CAC registration (the customer fills a form; the UNITYSUB admin files it) ----------
export const CAC_TYPES = [
  { value: "business_name", service: "cac_reg_business_name", label: "Business Name" },
  { value: "company", service: "cac_reg_company", label: "Company (LTD)" },
  { value: "ngo", service: "cac_reg_ngo", label: "NGO / Association" },
] as const;
export type CacType = (typeof CAC_TYPES)[number]["value"];

export const CAC_DOCUMENTS = [
  { key: "id_document", label: "Valid ID card" },
  { key: "passport_photo", label: "Passport photograph" },
  { key: "signature", label: "Signature on paper" },
] as const;
export type CacDocumentKey = (typeof CAC_DOCUMENTS)[number]["key"];

export const CAC_ADDRESS_FIELDS = [
  { key: "state", label: "State" },
  { key: "lga", label: "LGA" },
  { key: "city", label: "City / Town / Village" },
  { key: "house_number", label: "House number" },
  { key: "street", label: "Street name" },
  { key: "landmark", label: "Nearest landmark" },
] as const;

export const CAC_STATUSES = ["pending", "processing", "approved", "rejected"] as const;
export type CacStatus = (typeof CAC_STATUSES)[number];

export type CacFields = Record<string, string>;
export const CAC_REQUIRED_FIELDS = [
  "surname", "first_name", "date_of_birth", "gender", "phone", "email", "proposed_name_1", "proposed_name_2", "nature_of_business",
  ...["residential", "business"].flatMap((prefix) => CAC_ADDRESS_FIELDS.map((field) => `${prefix}_${field.key}`)),
];
export const CAC_FIELD_KEYS = [...CAC_REQUIRED_FIELDS, "other_name", "nin"];

/** Returns what is wrong with a CAC registration form, or null when it can be submitted. */
export function validateCacFields(fields: CacFields, today = new Date().toISOString().slice(0, 10)): string | null {
  if (CAC_REQUIRED_FIELDS.some((key) => !fields[key]?.trim())) return "Please fill all required fields.";
  if (!/^\d{11}$/.test(fields["phone"] ?? "")) return "Phone number must be 11 digits.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields["email"] ?? "")) return "Enter a valid email address.";
  if (!["male", "female"].includes(fields["gender"] ?? "")) return "Choose a gender.";
  if (fields["nin"] && !/^\d{11}$/.test(fields["nin"])) return "NIN must be 11 digits.";
  const dob = fields["date_of_birth"] ?? "";
  const parsed = new Date(`${dob}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== dob || dob >= today) return "Enter a valid date of birth in the past.";
  if ((fields["proposed_name_1"] ?? "").trim().length < 3 || (fields["proposed_name_2"] ?? "").trim().length < 3) return "Enter both proposed names (at least 3 characters each).";
  if ((fields["nature_of_business"] ?? "").trim().length < 3) return "Enter the nature of business or the association's objectives.";
  return null;
}

const address = (fields: CacFields, prefix: string) => Object.fromEntries(CAC_ADDRESS_FIELDS.map((field) => [field.key, (fields[`${prefix}_${field.key}`] ?? "").trim()]));
const addressLine = (a: Record<string, string>) => [a["house_number"], a["street"], a["city"], a["lga"], a["state"], a["landmark"]].filter(Boolean).join(", ");

/** The application record the admin reviews. */
export function buildCacApplication(fields: CacFields) {
  const residential = address(fields, "residential");
  const business = address(fields, "business");
  const part = (key: string) => (fields[key] ?? "").trim();
  return {
    proposedName1: part("proposed_name_1"), proposedName2: part("proposed_name_2"), natureOfBusiness: part("nature_of_business"),
    businessAddress: addressLine(business), residentialAddress: addressLine(residential),
    applicant: {
      surname: part("surname"), firstName: part("first_name"), otherName: part("other_name"),
      fullName: [part("first_name"), part("other_name"), part("surname")].filter(Boolean).join(" "),
      dateOfBirth: part("date_of_birth"), gender: part("gender"), phone: part("phone"), email: part("email"), nin: part("nin"),
    },
  };
}

/** A rejected application needs a reason the customer can read. */
export function cacReviewError(status: string, note: string): string | null {
  if (!(CAC_STATUSES as readonly string[]).includes(status)) return "Choose a status.";
  if (status === "rejected" && !note.trim()) return "Tell the customer why the application was rejected.";
  return null;
}
