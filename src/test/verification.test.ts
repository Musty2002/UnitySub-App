import { describe, expect, it } from "vitest";
import {
  aspgetOutcome, customerVerificationServices, extractSlip, maskId, mergeVerificationServices, normalizeVerificationSave,
  selectVerificationService, validIdNumber, type SavedVerificationService,
} from "@/lib/verification-logic";
import { profitSummary } from "@/lib/wallet-logic";

const nin = (over: Partial<SavedVerificationService> = {}): SavedVerificationService => ({ id: "nin", apiCostMinor: 20000, appPriceMinor: 30000, active: true, ...over });

describe("verification pricing", () => {
  it("groups services into the two categories: NIN & BVN, and CAC & Voter's Card", () => {
    const rows = mergeVerificationServices([]);
    expect(rows.filter((r) => r.category === "NIN & BVN").map((r) => r.id)).toEqual(["nin", "bvn"]);
    expect(rows.filter((r) => r.category === "CAC & Voter's Card").map((r) => r.id)).toEqual(["cac", "voter"]);
  });

  it("customers can only buy activated services, at the admin's app price, not the API cost", () => {
    const list = customerVerificationServices([nin(), { id: "bvn", apiCostMinor: 20000, appPriceMinor: 30000, active: false }]);
    expect(list.find((s) => s.id === "nin")).toMatchObject({ available: true, priceMinor: 30000 });
    expect(list.find((s) => s.id === "bvn")).toMatchObject({ available: false, priceMinor: 0 });
  });

  it("services ASPGET has no API for cannot be activated or bought", () => {
    expect(() => normalizeVerificationSave({ id: "cac", apiCostMinor: 0, appPriceMinor: 50000, active: true })).toThrow(/cannot be activated/);
    expect(customerVerificationServices([{ id: "voter", apiCostMinor: 0, appPriceMinor: 50000, active: true }]).find((s) => s.id === "voter")?.available).toBe(false);
  });

  it("a service needs a selling price before it can be activated", () => {
    expect(() => normalizeVerificationSave(nin({ appPriceMinor: 0 }))).toThrow(/selling price/);
  });

  it("rejects purchases of inactive services or at a stale price", () => {
    expect(() => selectVerificationService(nin({ active: false }), "nin", 30000)).toThrow(/not available/);
    expect(() => selectVerificationService(nin(), "nin", 25000)).toThrow(/price changed/);
    expect(selectVerificationService(nin(), "nin", 30000).appPriceMinor).toBe(30000);
  });

  it("profit counts delivered slips as app price minus ASPGET cost", () => {
    const rows = profitSummary([
      { uid: "a", type: "verification", status: "success", direction: "debit", amountMinor: 30000, costMinor: 20000 },
      { uid: "a", type: "verification", status: "failed", direction: "debit", amountMinor: 30000, costMinor: 20000 },
    ]);
    expect(rows).toEqual([{ service: "Verification slips", count: 1, revenueMinor: 30000, costMinor: 20000, profitMinor: 10000 }]);
  });
});

describe("ID numbers", () => {
  it("NIN and BVN must be 11 digits", () => {
    expect(validIdNumber("nin", "123 4567 8901")).toBe("12345678901");
    expect(() => validIdNumber("bvn", "1234")).toThrow(/valid BVN/);
  });
  it("masks all but the first 3 and last 2 characters", () => {
    expect(maskId("12345678901")).toBe("123******01");
  });
});

describe("ASPGET answers", () => {
  it("refunds when no record is found or ASPGET's wallet is empty", () => {
    expect(aspgetOutcome({ message: "ID Number Not Found" }, true)).toEqual({ status: "failed", reason: "not_found" });
    expect(aspgetOutcome({ status: false, message: "InSufficient Fund to perform operation" }, true)).toEqual({ status: "failed", reason: "provider_unavailable" });
    expect(aspgetOutcome(null, false)).toEqual({ status: "failed", reason: "provider_unavailable" });
  });
  it("succeeds only with a true status and a returned record", () => {
    expect(aspgetOutcome({ status: true, data: { firstName: "Ada" } }, true)).toEqual({ status: "success" });
    expect(aspgetOutcome({ status: true }, true)).toEqual({ status: "failed", reason: "rejected" });
  });
  it("keeps the official slip file and photo ASPGET returns", () => {
    const photo = `/9j/${"A".repeat(300)}`;
    const slip = extractSlip({ status: true, data: { firstName: "Ada", photo, slip: "JVBERi0xLjQK", download_url: "https://api.aspget.com/slip/1.pdf" } });
    expect(slip.slipPdf).toBe("JVBERi0xLjQK");
    expect(slip.slipUrl).toBe("https://api.aspget.com/slip/1.pdf");
    expect(slip.photo.startsWith("data:image/jpeg;base64,/9j/")).toBe(true);
    expect(slip.fields).toEqual([{ label: "First Name", value: "Ada" }]);
  });
});
