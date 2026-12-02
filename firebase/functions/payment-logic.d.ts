export type DataPlan = { id: number; networkId: number; name: string; priceMinor: number };
export function localNigerianPhone(value: unknown): string;
export function moneyMinor(value: unknown): number;
export function cleanPlanName(name: unknown): string;
export function normalizePlans(payload: unknown): DataPlan[];
export function selectPurchasePlan(payload: unknown, networkId: number, planId: number, quotedMinor: number): DataPlan;
export function reserveBalance(balanceMinor: number, priceMinor: number): number;
export function purchaseOutcome(payload: unknown): 'pending' | 'success' | 'failed';
export function verifiedDeposit(payload: unknown, verification: unknown): { sessionId: string; accountNumber: string; amountMinor: number };