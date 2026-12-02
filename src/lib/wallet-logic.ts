// Pure, client-safe wallet and pricing rules (unit tested).
import { moneyMinor } from "../../firebase/functions/payment-logic.js";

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
export interface AdminPlanRow extends SavedPlan { key: string; saved: boolean; availableAtProvider: boolean; marginMinor: number }

/** Joins the live SMEPlug catalogue with the admin's saved selling prices and activation. */
export function mergeAdminPlans(apiPlans: ApiPlan[], saved: SavedPlan[], networks: Record<string, string>): AdminPlanRow[] {
  const savedByKey = new Map(saved.map((plan) => [planKey(plan.networkId, plan.planId), plan]));
  const rows: AdminPlanRow[] = apiPlans.map((plan) => {
    const key = planKey(plan.networkId, plan.id);
    const existing = savedByKey.get(key);
    savedByKey.delete(key);
    const appPriceMinor = existing?.appPriceMinor ?? plan.priceMinor;
    return {
      key, networkId: plan.networkId, planId: plan.id, name: plan.name,
      networkName: networks[String(plan.networkId)] ?? existing?.networkName ?? "",
      apiPriceMinor: plan.priceMinor, appPriceMinor, active: existing?.active ?? false,
      saved: Boolean(existing), availableAtProvider: true, marginMinor: appPriceMinor - plan.priceMinor,
    };
  });
  for (const [key, plan] of savedByKey) rows.push({ ...plan, key, saved: true, availableAtProvider: false, marginMinor: plan.appPriceMinor - plan.apiPriceMinor });
  return rows.sort((a, b) => a.networkId - b.networkId || a.apiPriceMinor - b.apiPriceMinor);
}

/** Only activated plans with a selling price reach customers, priced at the app price. */
export function customerPlans(saved: SavedPlan[]) {
  return saved
    .filter((plan) => plan.active && Number.isSafeInteger(plan.appPriceMinor) && plan.appPriceMinor > 0)
    .map((plan) => ({ id: plan.planId, networkId: plan.networkId, name: plan.name, priceMinor: plan.appPriceMinor }))
    .sort((a, b) => a.networkId - b.networkId || a.priceMinor - b.priceMinor);
}

/** The customer must pay exactly the current app price of an active plan. */
export function selectActivePlan(saved: SavedPlan | null, quotedMinor: number): SavedPlan {
  if (!saved || !saved.active || !(saved.appPriceMinor > 0)) throw new Error("This data plan is no longer available.");
  if (saved.appPriceMinor !== quotedMinor) throw new Error("The plan price changed. Refresh the plans and review your order again.");
  return saved;
}

export interface LedgerEntry { uid: string; type: string; status: string; direction: string; amountMinor: number; costMinor?: number; name?: string }

/** Profit counts only delivered sales: selling price minus SMEPlug cost. */
export function profitSummary(entries: LedgerEntry[]) {
  const byService = new Map<string, { service: string; count: number; revenueMinor: number; costMinor: number }>();
  for (const entry of entries) {
    if (entry.type !== "data" || entry.status !== "success") continue;
    const row = byService.get("Data") ?? { service: "Data", count: 0, revenueMinor: 0, costMinor: 0 };
    row.count += 1; row.revenueMinor += entry.amountMinor; row.costMinor += entry.costMinor ?? entry.amountMinor;
    byService.set("Data", row);
  }
  return [...byService.values()].map((row) => ({ ...row, profitMinor: row.revenueMinor - row.costMinor }));
}

export function topSpenders(entries: LedgerEntry[], limit = 20) {
  const totals = new Map<string, { uid: string; count: number; volumeMinor: number }>();
  for (const entry of entries) {
    if (entry.type !== "data" || entry.status !== "success") continue;
    const row = totals.get(entry.uid) ?? { uid: entry.uid, count: 0, volumeMinor: 0 };
    row.count += 1; row.volumeMinor += entry.amountMinor;
    totals.set(entry.uid, row);
  }
  return [...totals.values()].sort((a, b) => b.volumeMinor - a.volumeMinor).slice(0, limit);
}
