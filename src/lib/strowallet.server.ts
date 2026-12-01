import { z } from "zod";

export const STROWALLET_PUBLIC_KEY =
  "pub_g7PIVjlVkKpFehQD31FntcsHfucaerLya83UNp1A";

export const STROWALLET_BANK_ENDPOINTS = {
  paga: "https://strowallet.com/api/virtual-bank/paga",
  palmpay: "https://strowallet.com/api/virtual-bank/palmpay",
} as const;

export type StrowalletBank = keyof typeof STROWALLET_BANK_ENDPOINTS;

export const createVirtualAccountSchema = z.object({
  bank: z.enum(["paga", "palmpay"]).default("paga"),
  accountName: z.string().trim().min(2, "Account name is required").max(120),
  email: z.string().trim().email("Valid email is required"),
  phone: z
    .string()
    .trim()
    .regex(/^0[789][01]\d{8}$/, "Enter a valid 11-digit Nigerian phone number"),
  webhookUrl: z.string().url().optional(),
});

export type CreateVirtualAccountInput = z.infer<
  typeof createVirtualAccountSchema
>;

export interface VirtualAccountResult {
  bank: StrowalletBank;
  bankName: string;
  accountNumber: string;
  accountName: string;
}

export const strowalletWebhookSchema = z.object({
  sessionId: z.string().min(1),
  accountNumber: z.string().min(6),
  transactionAmount: z.union([z.number(), z.string()]),
  settledAmount: z.union([z.number(), z.string()]).optional(),
  feeAmount: z.union([z.number(), z.string()]).optional(),
  currency: z.string().default("NGN"),
  sourceAccountName: z.string().optional(),
  sourceBankName: z.string().optional(),
  tranRemarks: z.string().optional(),
  tranDateTime: z.string().optional(),
});

export type StrowalletWebhookPayload = z.infer<typeof strowalletWebhookSchema>;

export function getStrowalletPublicKey(): string {
  return process.env["STROWALLET_PUBLIC_KEY"] || STROWALLET_PUBLIC_KEY;
}

export async function createStrowalletVirtualAccount(
  input: CreateVirtualAccountInput,
  upstreamFetch: typeof fetch = fetch,
): Promise<VirtualAccountResult> {
  const parsed = createVirtualAccountSchema.parse(input);
  const endpoint = STROWALLET_BANK_ENDPOINTS[parsed.bank];
  const publicKey = getStrowalletPublicKey();

  const body: Record<string, string> = {
    public_key: publicKey,
    account_name: parsed.accountName,
    email: parsed.email,
    phone: parsed.phone,
  };
  if (parsed.webhookUrl) {
    body["webhook_url"] = parsed.webhookUrl;
  }

  const response = await upstreamFetch(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify(body),
    redirect: "manual",
  });

  const raw = (await response.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;

  if (!response.ok || !raw) {
    const msg =
      (raw && typeof raw["message"] === "string" && raw["message"]) ||
      `StroWallet request failed (${response.status})`;
    throw new Error(msg);
  }

  const accountNumber =
    (typeof raw["account_number"] === "string" && raw["account_number"]) ||
    (typeof raw["accountNumber"] === "string" && raw["accountNumber"]) ||
    "";
  const bankName =
    (typeof raw["bank_name"] === "string" && raw["bank_name"]) ||
    (typeof raw["bankName"] === "string" && raw["bankName"]) ||
    (parsed.bank === "palmpay" ? "PalmPay" : "Paga");
  const accountName =
    (typeof raw["account_name"] === "string" && raw["account_name"]) ||
    (typeof raw["accountName"] === "string" && raw["accountName"]) ||
    parsed.accountName;

  if (!accountNumber) {
    const msg =
      (typeof raw["message"] === "string" && raw["message"]) ||
      "StroWallet did not return an account number.";
    throw new Error(msg);
  }

  return {
    bank: parsed.bank,
    bankName,
    accountNumber,
    accountName,
  };
}

export async function verifyStrowalletSession(
  sessionId: string,
  amount: number,
  upstreamFetch: typeof fetch = fetch,
): Promise<boolean> {
  const publicKey = getStrowalletPublicKey();
  const url = `https://strowallet.com/api/verifysessionid/?public_key=${encodeURIComponent(publicKey)}&amount=${encodeURIComponent(amount)}&sessionID=${encodeURIComponent(sessionId)}`;
  const response = await upstreamFetch(url, {
    method: "GET",
    headers: { accept: "application/json" },
    redirect: "manual",
  });
  if (!response.ok) return false;
  const data = (await response.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  return Boolean(data && (data["success"] === true || data["status"] === true || data['status'] === 200));
}