import { describe, expect, it, vi } from "vitest";
import {
  createStrowalletVirtualAccount,
  STROWALLET_BANK_ENDPOINTS,
  STROWALLET_PUBLIC_KEY,
} from "@/lib/strowallet.server";
import { handleStrowalletWebhook } from "@/routes/api.public.strowallet-webhook";

describe("StroWallet virtual account integration", () => {
  it("uses the configured Paga and Sterling endpoints with the public key", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          bank_name: "Sterling Bank",
          account_number: "9710840358",
          account_name: "UNITYSUB / Musa Bello",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const result = await createStrowalletVirtualAccount(
      {
        bank: "sterling",
        accountName: "Musa Bello",
        email: "musa@example.com",
        phone: "08012345678",
      },
      mockFetch as unknown as typeof fetch,
    );

    expect(mockFetch).toHaveBeenCalledWith(
      STROWALLET_BANK_ENDPOINTS.sterling,
      expect.objectContaining({ method: "POST" }),
    );
    const callBody = JSON.parse(
      String(mockFetch.mock.calls[0]?.[1]?.body ?? "{}"),
    );
    expect(callBody.public_key).toBe(STROWALLET_PUBLIC_KEY);
    expect(result.bankName).toBe("Sterling Bank");
    expect(result.accountNumber).toBe("9710840358");
  });

  it("rejects invalid Nigerian phone numbers", async () => {
    await expect(
      createStrowalletVirtualAccount({
        bank: "paga",
        accountName: "Musa Bello",
        email: "musa@example.com",
        phone: "12345",
      }),
    ).rejects.toThrow(/phone/i);
  });

  const alert = (url: string, body: Record<string, unknown>) => new Request(url, { method: "POST", body: JSON.stringify(body) });
  const payload = { sessionId: "SESS-TEST-001", accountNumber: "6621219401", transactionAmount: 5000, currency: "NGN" };

  it("refuses a deposit alert without the shared token, before asking StroWallet", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    vi.stubEnv("STROWALLET_WEBHOOK_TOKEN", "test-token-123");
    try {
      const response = await handleStrowalletWebhook(alert("https://example.com/api/public/strowallet-webhook?token=wrong", payload));
      expect(response.status).toBe(401);
      expect(fetcher).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
  });

  it("never credits a wallet when StroWallet does not confirm the session and amount", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ message: "Transaction not received.", status: 400 }));
    vi.stubGlobal("fetch", fetcher);
    vi.stubEnv("STROWALLET_WEBHOOK_TOKEN", "test-token-123");
    try {
      const response = await handleStrowalletWebhook(alert("https://example.com/api/public/strowallet-webhook?token=test-token-123", payload));
      expect(response.status).toBe(422);
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(String(fetcher.mock.calls[0]?.[0])).toContain("strowallet.com/api/verifysessionid");
    } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
  });
});
describe("reusing accounts StroWallet already issued", () => {
  const list = { success: true, data: [
    { account_number: "6612345678", account_name: "Ada Obi(STW)", bank_name: "PalmPay", email: "ada@example.com", phone: "2348031234567" },
  ] };

  it("returns StroWallet's own account name for a verified email", async () => {
    const { matchIssuedAccount } = await import("@/lib/strowallet.server");
    expect(matchIssuedAccount(list, "ADA@example.com", "", true)).toEqual({ accountNumber: "6612345678", accountName: "Ada Obi(STW)", bankName: "PalmPay" });
  });

  it("requires the phone to match when the email is not verified", async () => {
    const { matchIssuedAccount } = await import("@/lib/strowallet.server");
    expect(matchIssuedAccount(list, "ada@example.com", "08000000000", false)).toBeNull();
    expect(matchIssuedAccount(list, "ada@example.com", "08031234567", false)?.accountNumber).toBe("6612345678");
  });

  it("reads StroWallet field-error messages", async () => {
    const { strowalletMessage } = await import("@/lib/strowallet.server");
    expect(strowalletMessage({ message: { email: ["The email must be a valid email address."] } })).toBe("The email must be a valid email address.");
  });
});

describe("StroWallet Naira cards (virtual & physical)", () => {
  it("enrolls card customer with query params and returns customer_id", async () => {
    const { createStroWalletCardCustomer } = await import("@/lib/strowallet.server");
    const mockFetch = vi.fn().mockResolvedValue(
      Response.json({
        success: true,
        data: { customer_id: "cust_ngn_001", status: "active" },
      }),
    );

    const res = await createStroWalletCardCustomer(
      {
        firstname: "Musa",
        lastname: "Bello",
        email: "musa@example.com",
        phone: "2348012345678",
        nin: "12345678901",
        dob: "1998/05/12",
        name: "us_musa01",
        line1: "14 Ahmadu Bello Way",
        city: "Kano",
        state: "kn",
        provider: "black",
      },
      mockFetch as unknown as typeof fetch,
    );

    expect(res).toEqual({ customerId: "cust_ngn_001", status: "active" });
    const calledUrl = new URL(String(mockFetch.mock.calls[0]?.[0]));
    expect(calledUrl.pathname).toBe("/api/naira_carduser");
    expect(calledUrl.searchParams.get("public_key")).toBe(STROWALLET_PUBLIC_KEY);
    expect(calledUrl.searchParams.get("mode")).toBe("live");
    expect(calledUrl.searchParams.get("nin")).toBe("12345678901");
  });

  it("issues both virtual cards and linked physical cards", async () => {
    const { createStroWalletNairaCard } = await import("@/lib/strowallet.server");
    const mockFetch = vi.fn().mockImplementation(async (urlStr: string) => {
      const url = new URL(urlStr);
      const type = url.searchParams.get("type");
      return Response.json({
        success: true,
        data: {
          card_id: type === "physical" ? "card_phys_1" : "card_virt_1",
          customer_id: "cust_ngn_001",
          brand: url.searchParams.get("brand"),
          masked_pan: type === "physical" ? "5061 **** **** 9012" : "5061 **** **** 3456",
          expiry_month: "09",
          expiry_year: "2029",
          status: "active",
        },
      });
    });

    const virtual = await createStroWalletNairaCard(
      { customerId: "cust_ngn_001", type: "virtual", brand: "Verve", provider: "black" },
      mockFetch as unknown as typeof fetch,
    );
    expect(virtual.type).toBe("virtual");
    expect(virtual.cardId).toBe("card_virt_1");

    const physical = await createStroWalletNairaCard(
      {
        customerId: "cust_ngn_001",
        type: "physical",
        brand: "AfriGo",
        provider: "white",
        number: "5061012345679012",
      },
      mockFetch as unknown as typeof fetch,
    );
    expect(physical.type).toBe("physical");
    expect(physical.brand).toBe("AfriGo");
    expect(physical.cardId).toBe("card_phys_1");
    const physUrl = new URL(String(mockFetch.mock.calls[1]?.[0]));
    expect(physUrl.searchParams.get("number")).toBe("5061012345679012");
  });

  it("views card details, updates freeze status, and reads history", async () => {
    const {
      viewStroWalletNairaCard,
      updateStroWalletCardStatus,
      getStroWalletCardHistory,
    } = await import("@/lib/strowallet.server");

    const mockFetch = vi.fn().mockImplementation(async (urlStr: string) => {
      const url = new URL(urlStr);
      if (url.pathname === "/api/naira_viewcard") {
        return Response.json({
          success: true,
          data: {
            card_number_url: "https://strowallet.com/reveal/pan",
            cvv_url: "https://strowallet.com/reveal/cvv",
            expiry_month: "09",
            expiry_year: "2029",
            card_brand: "Verve",
            status: "active",
            customer_name: "Musa Bello",
          },
        });
      }
      if (url.pathname === "/api/naira_ChangeStatus") {
        return Response.json({ success: true, message: "Card status updated." });
      }
      return Response.json({
        success: true,
        data: [{ description: "POS Purchase", amount: 2500 }],
      });
    });

    const detail = await viewStroWalletNairaCard("card_virt_1", mockFetch as unknown as typeof fetch);
    expect(detail.cardNumberUrl).toBe("https://strowallet.com/reveal/pan");
    expect(detail.cvvUrl).toBe("https://strowallet.com/reveal/cvv");

    const frozen = await updateStroWalletCardStatus("card_virt_1", "inactive", mockFetch as unknown as typeof fetch);
    expect(frozen.status).toBe("inactive");

    const tx = await getStroWalletCardHistory("card_virt_1", mockFetch as unknown as typeof fetch);
    expect(tx).toHaveLength(1);
  });

  it("normalizes Nigerian phone numbers, DOBs, and state codes for StroWallet", async () => {
    const {
      toInternationalNigerianPhone,
      normalizeStroWalletDob,
      normalizeNigerianStateCode,
    } = await import("@/lib/cards.server");

    expect(toInternationalNigerianPhone("08012345678")).toBe("2348012345678");
    expect(toInternationalNigerianPhone("+234 801 234 5678")).toBe("2348012345678");
    expect(toInternationalNigerianPhone("12345")).toBe("");
    expect(normalizeStroWalletDob("1998-05-12")).toBe("1998/05/12");
    expect(normalizeNigerianStateCode("Kano")).toBe("kn");
    expect(normalizeNigerianStateCode("FCT")).toBe("fc");
  });
});

