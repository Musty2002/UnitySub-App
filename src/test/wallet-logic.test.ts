import { describe, expect, it } from "vitest";
import { adjustBalance, customerPlans, mergeAdminPlans, profitSummary, selectActivePlan, type SavedPlan } from "@/lib/wallet-logic";

const saved = (over: Partial<SavedPlan> = {}): SavedPlan => ({ networkId: 1, planId: 173, name: "1GB Monthly", networkName: "MTN", apiPriceMinor: 55000, appPriceMinor: 60000, active: true, ...over });

describe("admin data pricing", () => {
  it("shows customers only activated plans, at the admin's app price instead of the API price", () => {
    const plans = customerPlans([saved(), saved({ planId: 2, active: false })]);
    expect(plans).toEqual([{ id: 173, networkId: 1, name: "1GB Monthly", priceMinor: 60000 }]);
  });

  it("keeps saved price and activation when SMEPlug plans are re-fetched, new plans start inactive", () => {
    const rows = mergeAdminPlans(
      [{ id: 173, networkId: 1, name: "1GB Monthly", priceMinor: 56000 }, { id: 200, networkId: 1, name: "2GB", priceMinor: 100000 }],
      [saved()], { "1": "MTN" },
    );
    const existing = rows.find((row) => row.planId === 173);
    const fresh = rows.find((row) => row.planId === 200);
    expect(existing).toMatchObject({ apiPriceMinor: 56000, appPriceMinor: 60000, active: true, marginMinor: 4000 });
    expect(fresh).toMatchObject({ active: false, saved: false, appPriceMinor: 100000 });
  });

  it("rejects purchases of inactive plans or at a stale price", () => {
    expect(() => selectActivePlan(saved({ active: false }), 60000)).toThrow(/no longer available/);
    expect(() => selectActivePlan(saved(), 55000)).toThrow(/price changed/);
    expect(selectActivePlan(saved(), 60000).appPriceMinor).toBe(60000);
  });
});

describe("manual wallet funding", () => {
  it("credits add to the balance and debits cannot go below zero", () => {
    expect(adjustBalance(10000, 5000, "credit")).toBe(15000);
    expect(adjustBalance(10000, 4000, "debit")).toBe(6000);
    expect(() => adjustBalance(1000, 4000, "debit")).toThrow(/enough balance/);
    expect(() => adjustBalance(1000, 0, "credit")).toThrow();
  });
});

describe("profit report", () => {
  it("counts only delivered data sales as app price minus SMEPlug cost", () => {
    const [row] = profitSummary([
      { uid: "a", type: "data", status: "success", direction: "debit", amountMinor: 60000, costMinor: 55000 },
      { uid: "a", type: "data", status: "failed", direction: "debit", amountMinor: 60000, costMinor: 55000 },
      { uid: "b", type: "admin_credit", status: "success", direction: "credit", amountMinor: 900000 },
    ]);
    expect(row).toMatchObject({ count: 1, revenueMinor: 60000, costMinor: 55000, profitMinor: 5000 });
  });
});
