// Pure, client-safe rules for paid identity verification slips (ASPGET). Unit tested.

export type VerificationServiceId = "nin" | "bvn" | "cac" | "voter";
export const VERIFICATION_IDS = ["nin", "bvn", "cac", "voter"] as const;

/** The two customer categories, in display order. */
export const VERIFICATION_CATEGORIES = ["NIN & BVN", "CAC & Voter's Card"] as const;

export interface VerificationServiceDef {
  id: VerificationServiceId;
  label: string;
  category: (typeof VERIFICATION_CATEGORIES)[number];
  idLabel: string;
  placeholder: string;
  pattern: RegExp;
  /** False while ASPGET has not published an API endpoint for this service. */
  offered: boolean;
}

export const VERIFICATION_SERVICES: VerificationServiceDef[] = [
  { id: "nin", label: "NIN Slip", category: "NIN & BVN", idLabel: "NIN", placeholder: "Enter 11-digit NIN", pattern: /^\d{11}$/, offered: true },
  { id: "bvn", label: "BVN Slip", category: "NIN & BVN", idLabel: "BVN", placeholder: "Enter 11-digit BVN", pattern: /^\d{11}$/, offered: true },
  { id: "cac", label: "CAC Verification", category: "CAC & Voter's Card", idLabel: "RC / BN number", placeholder: "e.g. RC1234567", pattern: /^(RC|BN|IT)?\d{1,8}$/i, offered: false },
  { id: "voter", label: "Voter's Card", category: "CAC & Voter's Card", idLabel: "VIN", placeholder: "Enter 19-character VIN", pattern: /^[A-Z0-9]{19}$/i, offered: false },
];

export function verificationDef(id: string): VerificationServiceDef | null {
  return VERIFICATION_SERVICES.find((service) => service.id === id) ?? null;
}

export interface SavedVerificationService { id: VerificationServiceId; apiCostMinor: number; appPriceMinor: number; active: boolean }

export interface AdminVerificationRow extends SavedVerificationService {
  label: string; category: string; idLabel: string; offered: boolean; saved: boolean; marginMinor: number;
}

/** Every service the app knows, joined with the admin's saved cost, price and activation. */
export function mergeVerificationServices(saved: SavedVerificationService[]): AdminVerificationRow[] {
  const byId = new Map(saved.map((row) => [row.id, row]));
  return VERIFICATION_SERVICES.map((def) => {
    const row = byId.get(def.id);
    const apiCostMinor = row?.apiCostMinor ?? 0;
    const appPriceMinor = row?.appPriceMinor ?? 0;
    return { id: def.id, label: def.label, category: def.category, idLabel: def.idLabel, offered: def.offered, saved: Boolean(row),
      apiCostMinor, appPriceMinor, active: def.offered && (row?.active ?? false), marginMinor: appPriceMinor - apiCostMinor };
  });
}

/** A service can only be switched on when ASPGET offers it and it has a selling price. */
export function normalizeVerificationSave(input: SavedVerificationService): SavedVerificationService {
  const def = verificationDef(input.id);
  if (!def) throw new Error("Unknown verification service.");
  if (!Number.isSafeInteger(input.apiCostMinor) || input.apiCostMinor < 0) throw new Error(`Enter a valid API cost for ${def.label}.`);
  if (!Number.isSafeInteger(input.appPriceMinor) || input.appPriceMinor < 0) throw new Error(`Enter a valid selling price for ${def.label}.`);
  if (input.active && !def.offered) throw new Error(`${def.label} cannot be activated until ASPGET publishes its API.`);
  if (input.active && input.appPriceMinor <= 0) throw new Error(`Set a selling price for ${def.label} before activating it.`);
  return { id: def.id, apiCostMinor: input.apiCostMinor, appPriceMinor: input.appPriceMinor, active: input.active };
}

export interface CustomerVerificationService {
  id: VerificationServiceId; label: string; category: string; idLabel: string; placeholder: string; idPattern: string;
  available: boolean; priceMinor: number;
}

/** Customers see every service; only offered, activated and priced ones can be bought, at the app price. */
export function customerVerificationServices(saved: SavedVerificationService[]): CustomerVerificationService[] {
  return mergeVerificationServices(saved).map((row) => {
    const def = verificationDef(row.id)!;
    const available = row.offered && row.active && row.appPriceMinor > 0;
    return { id: row.id, label: row.label, category: row.category, idLabel: row.idLabel, placeholder: def.placeholder, idPattern: def.pattern.source,
      available, priceMinor: available ? row.appPriceMinor : 0 };
  });
}

/** The customer must pay exactly the current app price of an available service. */
export function selectVerificationService(saved: SavedVerificationService | null, id: string, quotedMinor: number): SavedVerificationService {
  const def = verificationDef(id);
  if (!def || !def.offered || !saved || !saved.active || !(saved.appPriceMinor > 0)) throw new Error("This verification service is not available right now.");
  if (saved.appPriceMinor !== quotedMinor) throw new Error("The service price changed. Close this form and review the new price.");
  return saved;
}

/** Cleans and checks the ID number the customer typed for a service. */
export function validIdNumber(id: string, raw: string): string {
  const def = verificationDef(id);
  if (!def) throw new Error("Unknown verification service.");
  const value = raw.replace(/[\s-]/g, "").toUpperCase();
  if (!def.pattern.test(value)) throw new Error(`Enter a valid ${def.idLabel}.`);
  return value;
}

/** Shows only the first 3 and last 2 characters of an ID number. */
export function maskId(value: string): string {
  if (value.length <= 5) return "*".repeat(value.length);
  return `${value.slice(0, 3)}${"*".repeat(value.length - 5)}${value.slice(-2)}`;
}

export type VerificationFailure = "not_found" | "provider_unavailable" | "rejected";

/** Reads ASPGET's answer: success only with a true status and a record; everything else is refunded. */
export function aspgetOutcome(body: unknown, httpOk: boolean): { status: "success" } | { status: "failed"; reason: VerificationFailure } {
  if (!httpOk || !body || typeof body !== "object" || Array.isArray(body)) return { status: "failed", reason: "provider_unavailable" };
  const record = body as Record<string, unknown>;
  const message = String(record["message"] ?? record["msg"] ?? "");
  if (/insufficient|fund|balance|token|authori[sz]/i.test(message)) return { status: "failed", reason: "provider_unavailable" };
  if (/not\s*found|no\s*record|invalid|does\s*not\s*exist/i.test(message)) return { status: "failed", reason: "not_found" };
  const ok = record["status"] === true || record["status"] === "true" || record["status"] === "success" || record["status"] === 200 || record["success"] === true;
  const hasRecord = Object.keys(record).some((key) => !["status", "message", "msg", "success", "code"].includes(key));
  return ok && hasRecord ? { status: "success" } : { status: "failed", reason: "rejected" };
}

export function failureMessage(reason: VerificationFailure, def: Pick<VerificationServiceDef, "label" | "idLabel">): string {
  if (reason === "not_found") return `No record was found for that ${def.idLabel}. Your wallet has been refunded.`;
  if (reason === "provider_unavailable") return `${def.label} is temporarily unavailable. Your wallet has been refunded. Please try again later.`;
  return "The verification could not be completed. Your wallet has been refunded.";
}

export interface SlipContent { slipPdf: string; slipUrl: string; photo: string; fields: { label: string; value: string }[] }

const humanize = (key: string) => key.replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/\s+/g, " ").trim().replace(/\b\w/g, (c) => c.toUpperCase());
const BASE64 = /^[A-Za-z0-9+/=\s]+$/;

/** Pulls the official slip (PDF or link), the photo and the record details out of ASPGET's answer. */
export function extractSlip(body: unknown): SlipContent {
  const out: SlipContent = { slipPdf: "", slipUrl: "", photo: "", fields: [] };
  const visit = (value: unknown, key: string, depth: number) => {
    if (depth > 4 || value === null || value === undefined) return;
    const k = key.toLowerCase();
    if (typeof value === "string") {
      const v = value.trim();
      if (!v) return;
      if (/^data:application\/pdf;base64,/i.test(v)) { out.slipPdf ||= v.replace(/^data:application\/pdf;base64,/i, ""); return; }
      if (v.startsWith("JVBERi0")) { out.slipPdf ||= v; return; }
      if (/^data:image\/(png|jpe?g|webp);base64,/i.test(v)) { out.photo ||= v; return; }
      if (v.length > 200 && BASE64.test(v) && (v.startsWith("/9j/") || v.startsWith("iVBOR") || /photo|image|picture|face|passport/.test(k))) {
        out.photo ||= `data:image/${v.startsWith("iVBOR") ? "png" : "jpeg"};base64,${v.replace(/\s/g, "")}`; return;
      }
      if (/^https:\/\/\S+$/i.test(v) && /slip|pdf|url|link|download|file|document/.test(k)) { out.slipUrl ||= v; return; }
      if (v.length <= 300 && out.fields.length < 60) out.fields.push({ label: humanize(key), value: v });
      return;
    }
    if (typeof value === "number" || typeof value === "boolean") {
      if (out.fields.length < 60) out.fields.push({ label: humanize(key), value: String(value) });
      return;
    }
    if (Array.isArray(value)) { value.forEach((item, index) => visit(item, `${key} ${index + 1}`, depth + 1)); return; }
    if (typeof value === "object") for (const [childKey, child] of Object.entries(value as Record<string, unknown>)) visit(child, childKey, depth + 1);
  };
  if (body && typeof body === "object") {
    for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
      if (["status", "message", "msg", "success", "code"].includes(key)) continue;
      visit(value, key, 0);
    }
  }
  return out;
}
