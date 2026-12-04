import { describe, expect, it } from "vitest";
import {
  buildCacApplication, buildProviderCall, cacReviewError, customerVerificationServices, extractSlip, idfixerOutcome, idfixerStatus, maskId, mergeVerificationServices,
  normalizeVerificationSave, providerCosts, selectVerificationService, validateCacFields, CAC_REQUIRED_FIELDS, type SavedVerificationService,
} from "@/lib/verification-logic";
import { profitSummary } from "@/lib/wallet-logic";

const nin = (over: Partial<SavedVerificationService> = {}): SavedVerificationService => ({ id: "nin_premium_slip", apiCostMinor: 12000, appPriceMinor: 30000, active: true, ...over });
const PDF = "JVBERi0xLjQK" + "A".repeat(400);

describe("identity service pricing", () => {
  it("groups services into NIN & BVN and CAC, with CAC registration handled by the admin", () => {
    const rows = mergeVerificationServices([]);
    expect(rows.filter((r) => r.category === "NIN & BVN").map((r) => r.id)).toEqual(["nin_premium_slip", "nin_standard_slip", "nin_regular_slip", "nin_by_phone", "bvn_premium_slip", "bvn_standard_slip", "bvn_retrieval"]);
    expect(rows.filter((r) => r.category === "CAC").map((r) => r.id)).toEqual(["cac_retrieval", "cac_reg_business_name", "cac_reg_company", "cac_reg_ngo"]);
    expect(rows.filter((r) => r.mode === "registration").every((r) => r.providerCode === null)).toBe(true);
  });

  it("customers can only buy activated services, at the admin's app price, not the API cost", () => {
    const list = customerVerificationServices([nin(), { id: "bvn_premium_slip", apiCostMinor: 10500, appPriceMinor: 30000, active: false }]);
    expect(list.find((s) => s.id === "nin_premium_slip")).toMatchObject({ available: true, priceMinor: 30000 });
    expect(list.find((s) => s.id === "bvn_premium_slip")).toMatchObject({ available: false, priceMinor: 0 });
    expect(JSON.stringify(list)).not.toContain("12000");
  });

  it("a service needs a selling price before it can be activated", () => {
    expect(() => normalizeVerificationSave(nin({ appPriceMinor: 0 }))).toThrow(/selling price/);
  });

  it("the customer pays exactly the current app price", () => {
    expect(selectVerificationService(nin(), "nin_premium_slip", 30000).appPriceMinor).toBe(30000);
    expect(() => selectVerificationService(nin(), "nin_premium_slip", 25000)).toThrow(/price changed/);
    expect(() => selectVerificationService(nin({ active: false }), "nin_premium_slip", 30000)).toThrow(/not available/);
    expect(() => selectVerificationService(null, "nin_premium_slip", 30000)).toThrow(/not available/);
  });

  it("API cost is taken from IDFixer's price list, in kobo", () => {
    const costs = providerCosts([{ code: "nin/premium-slip", name: "NIN Premium Slip", price: 120, available: true }, { code: "bvn/premium-slip", price: 105 }, { code: "airtime", price: 1 }, { code: "cac/registration (business_name)", price: 23500 }]);
    expect(costs.get("nin_premium_slip")).toBe(12000);
    expect(costs.get("bvn_premium_slip")).toBe(10500);
    expect(costs.get("cac_reg_business_name")).toBe(2350000);
    expect(costs.size).toBe(3);
  });

  it("profit counts delivered identity sales only", () => {
    const rows = profitSummary([
      { uid: "a", type: "verification", status: "success", direction: "debit", amountMinor: 30000, costMinor: 12000 },
      { uid: "a", type: "verification", status: "failed", direction: "debit", amountMinor: 30000, costMinor: 12000 },
      { uid: "a", type: "verification", status: "pending", direction: "debit", amountMinor: 30000, costMinor: 12000 },
    ]);
    expect(rows).toEqual([{ service: "ID & CAC services", count: 1, revenueMinor: 30000, costMinor: 12000, profitMinor: 18000 }]);
  });
});

describe("identity requests", () => {
  it("checks the customer's input and builds the IDFixer request", () => {
    expect(buildProviderCall("nin_premium_slip", { nin: "123 4567 8901" })).toEqual({ path: "/nin/premium-slip", body: { nin: "12345678901" }, summary: "123******01" });
    expect(() => buildProviderCall("nin_premium_slip", { nin: "12345" })).toThrow(/11 digits/);
    expect(buildProviderCall("nin_by_phone", { phone: "08012345678" }).body).toEqual({ phone: "08012345678", variant: "premium" });
    expect(buildProviderCall("bvn_retrieval", { phone: "08012345678", first_name: "John", last_name: "Doe" })).toMatchObject({ path: "/bvn/retrieval", body: { retrieval_type: "bvn_retrieval", first_name: "John" } });
    expect(() => buildProviderCall("bvn_retrieval", { phone: "08012345678", first_name: "J0hn", last_name: "Doe" })).toThrow(/first name/);
    expect(() => buildProviderCall("cac_retrieval", { retrieval_document: "certificate" })).toThrow(/business name or the RC/);
    expect(() => buildProviderCall("cac_reg_company", {})).toThrow();
  });

  it("masks ID numbers", () => {
    expect(maskId("12345678901")).toBe("123******01");
  });

  it("a delivered slip is a success; a request IDFixer finishes later is processing", () => {
    expect(idfixerOutcome("instant", 200, { success: true, transaction_id: "abc", user_data: {} })).toMatchObject({ status: "success", providerReference: "abc" });
    expect(idfixerOutcome("async", 200, { success: true, transaction_id: "BVNR1", reference: "r1" })).toMatchObject({ status: "processing", providerReference: "BVNR1" });
    expect(idfixerOutcome("manual", 200, { success: true, reference: "REQ-1" })).toMatchObject({ status: "processing", providerReference: "REQ-1" });
  });

  it("refunds only when IDFixer says the call was not charged", () => {
    const notFound = idfixerOutcome("instant", 400, { success: false, message: "No record found for this NIN. You were not charged.", error_code: "NO_RECORD", charged: false });
    expect(notFound).toEqual({ status: "failed", message: "No record found for this NIN. Your wallet has been refunded." });
    const lowBalance = idfixerOutcome("instant", 400, { success: false, message: "Insufficient balance." });
    expect(lowBalance).toMatchObject({ status: "failed" });
    expect(JSON.stringify(lowBalance)).not.toMatch(/balance/i);
    expect(idfixerOutcome("instant", 503, { success: false, message: "Provider busy" })).toMatchObject({ status: "failed" });
  });

  it("holds the payment for review when the answer is missing or unclear, instead of refunding", () => {
    expect(idfixerOutcome("instant", 0, null)).toEqual({ status: "unknown" });
    expect(idfixerOutcome("instant", 500, { success: false, message: "Configuration problem" })).toEqual({ status: "unknown" });
    expect(idfixerOutcome("instant", 200, { message: "ok" })).toEqual({ status: "unknown" });
  });

  it("reads status checks for BVN retrievals and CAC requests", () => {
    expect(idfixerStatus(200, { success: true, data: { status: "In-Progress" } }).state).toBe("processing");
    expect(idfixerStatus(200, { success: true, data: { status: "Successful", bvn: "22123456789" } }).state).toBe("success");
    expect(idfixerStatus(200, { success: true, data: { status: "completed", admin_response: "Registered. BN 1234567" } })).toEqual({ state: "success", message: "Registered. BN 1234567" });
    expect(idfixerStatus(200, { success: true, data: { status: "Failed", refunded: true } }).state).toBe("failed");
    expect(idfixerStatus(404, { success: false }).state).toBe("unknown");
  });

  it("keeps IDFixer's own slip PDF and never builds one", () => {
    const ninAnswer = { success: true, transaction_id: "t1", user_data: { status: "success", message: "Record found", user_data: { nin: "12345678901", firstName: "JOHN", photo: "/9j/" + "A".repeat(300) }, pdf_base64: PDF, address: "12 SAMPLE STREET" } };
    const slip = extractSlip(ninAnswer);
    expect(slip.slipPdf).toBe(PDF);
    expect(slip.photo.startsWith("data:image/jpeg;base64,/9j/")).toBe(true);
    expect(slip.fields).toContainEqual({ label: "First Name", value: "JOHN" });
    expect(slip.fields.some((f) => /transaction|status/i.test(f.label))).toBe(false);
    expect(extractSlip({ success: true, data: { status: "completed", files: [{ index: 0, extension: "pdf", size: 10, base64: PDF }] } }).slipPdf).toBe(PDF);
    expect(extractSlip({ success: true, data: { status: "Successful", bvn: "22123456789", full_name: "JOHN DOE" } })).toMatchObject({ slipPdf: "", fields: [{ label: "Bvn", value: "22123456789" }, { label: "Full Name", value: "JOHN DOE" }] });
  });
});

describe("CAC registration form", () => {
  const filled = () => ({ ...Object.fromEntries(CAC_REQUIRED_FIELDS.map((key) => [key, "Sample value"])), phone: "08012345678", email: "john@example.com", gender: "male", date_of_birth: "1990-01-15", other_name: "", nin: "" });

  it("needs every required field before it can be submitted", () => {
    expect(validateCacFields(filled(), "2026-12-05")).toBeNull();
    expect(validateCacFields({ ...filled(), proposed_name_2: "" }, "2026-12-05")).toMatch(/required/);
    expect(validateCacFields({ ...filled(), phone: "0801234" }, "2026-12-05")).toMatch(/11 digits/);
    expect(validateCacFields({ ...filled(), date_of_birth: "2027-01-01" }, "2026-12-05")).toMatch(/date of birth/);
    expect(validateCacFields({ ...filled(), nin: "123" }, "2026-12-05")).toMatch(/NIN/);
  });

  it("gives the admin the applicant, names and addresses", () => {
    const application = buildCacApplication({ ...filled(), surname: "Doe", first_name: "John", proposed_name_1: "ACME VENTURES", business_state: "Kano", business_street: "Ahmadu Bello Way" });
    expect(application.proposedName1).toBe("ACME VENTURES");
    expect(application.applicant.fullName).toBe("John Doe");
    expect(application.businessAddress).toContain("Ahmadu Bello Way");
    expect(application.businessAddress).toContain("Kano");
  });

  it("a rejection must tell the customer why", () => {
    expect(cacReviewError("rejected", " ")).toMatch(/why/);
    expect(cacReviewError("rejected", "Name already taken")).toBeNull();
    expect(cacReviewError("approved", "")).toBeNull();
    expect(cacReviewError("done", "")).toMatch(/status/);
  });
});
