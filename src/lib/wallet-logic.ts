// Pure, client-safe wallet and pricing rules (unit tested).
import { cleanPlanName, moneyMinor } from "../../firebase/functions/payment-logic.js";

export { cleanPlanName };

export type Direction = "credit" | "debit";

export function nairaToMinor(value: string | number): number {
  return moneyMinor(value);
}

/** Applies an admin or system adjustment; a debit can never take a wallet below zero. */
export function adjustBalance(balanceMinor: number, amountMinor: number, direction: Direction): number {
  if (!Number.isSafeInteger(balanceMinor) || balanceMinor < 0) throw new Error("Invalid wallet balance.");
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new Error("Enter an amount greater than zero.");
  if (direction === "credit") return balanceMinor + amountMinor;
  if (balanceMinor < amountMinor) throw new Error("This wallet does not have enough balance for that debit.");
  return balanceMinor - amountMinor;
}

export const planKey = (networkId: number, planId: number) => `${networkId}_${planId}`;

export interface ApiPlan { id: number; networkId: number; name: string; priceMinor: number }
export interface SavedPlan { networkId: number; planId: number; name: string; networkName: string; apiPriceMinor: number; appPriceMinor: number; active: boolean }
export interface AdminPlanRow extends SavedPlan { key: string; category: string; saved: boolean; availableAtProvider: boolean; marginMinor: number }

/** Display order of plan categories in the admin dashboard. */
export const PLAN_CATEGORIES = ["SME Share", "Gifting", "Corporate Gifting", "Awoof", "Social", "Special", "Night", "Weekend", "Campus", "TV", "Broadband", "Digital", "Regular"] as const;

const TAG_CATEGORIES: [RegExp, string][] = [[/^soc(ial|lai)$/, "Social"], [/^awoof$/, "Awoof"], [/^special$/, "Special"], [/^corporate/, "Corporate Gifting"], [/^gifting$/, "Gifting"]];
const NAME_CATEGORIES: [RegExp, string][] = [
  [/broadband/, "Broadband"], [/\bshare\b|\bsme\b/, "SME Share"], [/awoof/, "Awoof"], [/corporate/, "Corporate Gifting"],
  [/social|my-g|facebook|whatsapp|instagram|tiktok|youtube/, "Social"], [/special/, "Special"], [/campus/, "Campus"],
  [/glo ?tv|\btv\b|showmax/, "TV"], [/weekend/, "Weekend"], [/digital bundle/, "Digital"], [/gifting/, "Gifting"],
];

/** Groups a SMEPlug plan by the category named in its [Tag] or its wording. */
export function planCategory(name: string): string {
  const lower = name.toLowerCase();
  const tags = [...lower.matchAll(/\[([^\]]+)\]/g)].map((match) => (match[1] ?? "").trim());
  for (const [pattern, category] of TAG_CATEGORIES) if (tags.some((tag) => pattern.test(tag))) return category;
  for (const [pattern, category] of NAME_CATEGORIES) if (pattern.test(lower)) return category;
  if (/\bnight\b/.test(lower) && !/\bincl/.test(lower)) return "Night";
  return "Regular";
}

/** Joins the live SMEPlug catalogue with the admin's saved selling prices and activation. */
export function mergeAdminPlans(apiPlans: ApiPlan[], saved: SavedPlan[], networks: Record<string, string>): AdminPlanRow[] {
  const savedByKey = new Map(saved.map((plan) => [planKey(plan.networkId, plan.planId), plan]));
  const rows: AdminPlanRow[] = apiPlans.map((plan) => {
    const key = planKey(plan.networkId, plan.id);
    const existing = savedByKey.get(key);
    savedByKey.delete(key);
    const appPriceMinor = existing?.appPriceMinor ?? plan.priceMinor;
    const name = cleanPlanName(plan.name) || plan.name;
    return {
      key, networkId: plan.networkId, planId: plan.id, name, category: planCategory(name),
      networkName: networks[String(plan.networkId)] ?? existing?.networkName ?? "",
      apiPriceMinor: plan.priceMinor, appPriceMinor, active: existing?.active ?? false,
      saved: Boolean(existing), availableAtProvider: true, marginMinor: appPriceMinor - plan.priceMinor,
    };
  });
  for (const [key, plan] of savedByKey) rows.push({ ...plan, name: cleanPlanName(plan.name) || plan.name, category: planCategory(plan.name), key, saved: true, availableAtProvider: false, marginMinor: plan.appPriceMinor - plan.apiPriceMinor });
  return rows.sort((a, b) => a.networkId - b.networkId || a.apiPriceMinor - b.apiPriceMinor);
}

/** Only activated plans with a selling price reach customers, priced at the app price. */
export function customerPlans(saved: SavedPlan[]) {
  return saved
    .filter((plan) => plan.active && Number.isSafeInteger(plan.appPriceMinor) && plan.appPriceMinor > 0)
    .map((plan) => ({ id: plan.planId, networkId: plan.networkId, name: cleanPlanName(plan.name) || plan.name, priceMinor: plan.appPriceMinor }))
    .sort((a, b) => a.networkId - b.networkId || a.priceMinor - b.priceMinor);
}

/** The customer must pay exactly the current app price of an active plan. */
export function selectActivePlan(saved: SavedPlan | null, quotedMinor: number): SavedPlan {
  if (!saved || !saved.active || !(saved.appPriceMinor > 0)) throw new Error("This data plan is no longer available.");
  if (saved.appPriceMinor !== quotedMinor) throw new Error("The plan price changed. Refresh the plans and review your order again.");
  return saved;
}

export const AIRTIME_MIN_MINOR = 5_000;
export const AIRTIME_MAX_MINOR = 5_000_000;

/** Airtime is sold in whole naira between ₦50 and ₦50,000. */
export function validAirtimeAmount(amountMinor: number): number {
  if (!Number.isSafeInteger(amountMinor) || amountMinor % 100 !== 0) throw new Error("Enter a whole naira amount.");
  if (amountMinor < AIRTIME_MIN_MINOR) throw new Error("The minimum airtime amount is ₦50.");
  if (amountMinor > AIRTIME_MAX_MINOR) throw new Error("The maximum airtime amount is ₦50,000.");
  return amountMinor;
}

const SALE_SERVICES: Record<string, string> = { data: "Data", airtime: "Airtime", verification: "Verification slips" };

export interface LedgerEntry { uid: string; type: string; status: string; direction: string; amountMinor: number; costMinor?: number; name?: string }

/** Profit counts only delivered sales: selling price minus provider (SMEPlug or ASPGET) cost. */
export function profitSummary(entries: LedgerEntry[]) {
  const byService = new Map<string, { service: string; count: number; revenueMinor: number; costMinor: number }>();
  for (const entry of entries) {
    const service = SALE_SERVICES[entry.type];
    if (!service || entry.status !== "success") continue;
    const row = byService.get(service) ?? { service, count: 0, revenueMinor: 0, costMinor: 0 };
    row.count += 1; row.revenueMinor += entry.amountMinor; row.costMinor += entry.costMinor ?? entry.amountMinor;
    byService.set(service, row);
  }
  return [...byService.values()].map((row) => ({ ...row, profitMinor: row.revenueMinor - row.costMinor }));
}

export function topSpenders(entries: LedgerEntry[], limit = 20) {
  const totals = new Map<string, { uid: string; count: number; volumeMinor: number }>();
  for (const entry of entries) {
    if (!SALE_SERVICES[entry.type] || entry.status !== "success") continue;
    const row = totals.get(entry.uid) ?? { uid: entry.uid, count: 0, volumeMinor: 0 };
    row.count += 1; row.volumeMinor += entry.amountMinor;
    totals.set(entry.uid, row);
  }
  return [...totals.values()].sort((a, b) => b.volumeMinor - a.volumeMinor).slice(0, limit);
}

// ---------- bank deposits ----------
/** StroWallet's verify-session answer confirms a transfer only with status 200 and no "not received" message. */
export function sessionConfirmed(answer: unknown): boolean {
  if (!answer || typeof answer !== "object") return false;
  const record = answer as Record<string, unknown>;
  const message = typeof record["message"] === "string" ? record["message"] : "";
  if (/not\s+received/i.test(message)) return false;
  return record["status"] === 200 || record["status"] === "200" || record["success"] === true;
}

export const DEPOSIT_SESSION_PATTERN = /^[A-Za-z0-9_-]{6,128}$/;

/** Naira text for StroWallet: "100" for whole naira, otherwise two decimals. */
export function minorToNairaText(minor: number): string {
  return minor % 100 === 0 ? String(minor / 100) : (minor / 100).toFixed(2);
}

/** Constant-time comparison for the webhook token. */
export function sameSecret(given: string, expected: string): boolean {
  if (!expected || given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

/**
 * Wallet credit for a bank deposit: the amount after StroWallet's fee.
 * The lower of StroWallet's settled amount and sent minus fee; never more than was sent.
 */
export function depositCreditMinor(gross: number | string, settled?: unknown, fee?: unknown): number {
  const grossMinor = moneyMinor(gross);
  const toMinor = (value: unknown) => {
    const amount = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : Number.NaN;
    return Number.isFinite(amount) && amount >= 0 ? Math.round(amount * 100) : null;
  };
  const settledMinor = toMinor(settled);
  const feeMinor = toMinor(fee);
  // StroWallet's static-account alerts can report settled = sent while still listing a fee, so take the lower.
  const afterFee = grossMinor - (feeMinor ?? 0);
  const credit = settledMinor !== null && settledMinor > 0 ? Math.min(settledMinor, afterFee) : afterFee;
  if (credit <= 0 || credit > grossMinor) throw new Error("Invalid settled amount.");
  return credit;
}
