import { describe, expect, it, vi } from "vitest";
import {
  createStrowalletVirtualAccount,
  STROWALLET_BANK_ENDPOINTS,
  STROWALLET_PUBLIC_KEY,
} from "@/lib/strowallet.server";
import { handleStrowalletWebhook } from "@/routes/api.public.strowallet-webhook";

describe("StroWallet virtual account integration", () => {
  it("uses the configured Paga and PalmPay endpoints with the public key", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          bank_name: "PalmPay",
          account_number: "6621219401",
          account_name: "UNITYSUB / Musa Bello",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const result = await createStrowalletVirtualAccount(
      {
        bank: "palmpay",
        accountName: "Musa Bello",
        email: "musa@example.com",
        phone: "08012345678",
      },
      mockFetch as unknown as typeof fetch,
    );

    expect(mockFetch).toHaveBeenCalledWith(
      STROWALLET_BANK_ENDPOINTS.palmpay,
      expect.objectContaining({ method: "POST" }),
    );
    const callBody = JSON.parse(
      String(mockFetch.mock.calls[0]?.[1]?.body ?? "{}"),
    );
    expect(callBody.public_key).toBe(STROWALLET_PUBLIC_KEY);
    expect(result.bankName).toBe("PalmPay");
    expect(result.accountNumber).toBe("6621219401");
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

  it("rejects unverified webhooks and accepts verified ones once", async () => {
    const payload = {
      sessionId: "SESS-TEST-001",
      accountNumber: "6621219401",
      transactionAmount: 5000,
      currency: "NGN",
    };

    const rejected = await handleStrowalletWebhook(
      new Request("https://example.com/api/public/strowallet-webhook", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
      async () => false,
    );
    expect(rejected.status).toBe(401);

    const accepted = await handleStrowalletWebhook(
      new Request("https://example.com/api/public/strowallet-webhook", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
      async () => true,
    );
    expect(accepted.status).toBe(200);

    const duplicate = await handleStrowalletWebhook(
      new Request("https://example.com/api/public/strowallet-webhook", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
      async () => true,
    );
    const dupJson = (await duplicate.json()) as { duplicate?: boolean };
    expect(dupJson.duplicate).toBe(true);
  });
});