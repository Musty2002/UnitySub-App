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

describe("plan names and categories", () => {
  it("removes the SMEPlug price from plan names", async () => {
    const { cleanPlanName } = await import("@/lib/wallet-logic");
    expect(cleanPlanName("20MB Facebook Daily Plan [Social] [Gifting] - N24.00")).toBe("20MB Facebook Daily Plan [Social] [Gifting]");
    expect(cleanPlanName("2GB Share - Monthly - N1,090.00")).toBe("2GB Share - Monthly");
    expect(cleanPlanName("750MB - 1 Day - Awoof * - N192.00")).toBe("750MB - 1 Day - Awoof");
    expect(cleanPlanName("2.5GB Daily - N500 [Awoof]")).toBe("2.5GB Daily [Awoof]");
    expect(customerPlans([saved({ name: "1GB Monthly - N550.00" })])[0]?.name).toBe("1GB Monthly");
  });

  it("groups plans by the category in their name", async () => {
    const { planCategory } = await import("@/lib/wallet-logic");
    expect(planCategory("20MB Facebook Daily Plan [Social] [Gifting]")).toBe("Social");
    expect(planCategory("1GB Weekly Plan [Gifting]")).toBe("Gifting");
    expect(planCategory("1GB [Corporate]")).toBe("Corporate Gifting");
    expect(planCategory("500MB Share - Monthly")).toBe("SME Share");
    expect(planCategory("30GB Monthly Broadband Plan - Monthly")).toBe("Broadband");
    expect(planCategory("125MB - 1 Day")).toBe("Regular");
  });
});

describe("airtime purchases", () => {
  it("accepts whole naira amounts from ₦50 to ₦50,000 only", async () => {
    const { validAirtimeAmount } = await import("@/lib/wallet-logic");
    expect(validAirtimeAmount(5_000)).toBe(5_000);
    expect(validAirtimeAmount(5_000_000)).toBe(5_000_000);
    expect(() => validAirtimeAmount(4_900)).toThrow(/minimum/);
    expect(() => validAirtimeAmount(5_000_100)).toThrow(/maximum/);
    expect(() => validAirtimeAmount(10_050)).toThrow(/whole naira/);
  });

  it("counts delivered airtime in sales reports", () => {
    const rows = profitSummary([{ uid: "u", type: "airtime", status: "success", direction: "debit", amountMinor: 10_000, costMinor: 10_000 }]);
    expect(rows).toEqual([{ service: "Airtime", count: 1, revenueMinor: 10_000, costMinor: 10_000, profitMinor: 0 }]);
  });
});
