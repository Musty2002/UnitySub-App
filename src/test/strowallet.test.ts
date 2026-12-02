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
