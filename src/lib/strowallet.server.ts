import { z } from "zod";

export const STROWALLET_PUBLIC_KEY =
  "pub_g7PIVjlVkKpFehQD31FntcsHfucaerLya83UNp1A";

export const STROWALLET_BANK_ENDPOINTS = {
  paga: "https://strowallet.com/api/virtual-bank/paga",
  sterling: "https://strowallet.com/api/virtual-bank/sterling",
} as const;

export type StrowalletBank = keyof typeof STROWALLET_BANK_ENDPOINTS;

// PalmPay was replaced by Sterling: StroWallet stopped issuing PalmPay accounts.
export const STROWALLET_BANK_LABELS: Record<StrowalletBank, string> = { paga: "Paga", sterling: "Sterling Bank" };

export const createVirtualAccountSchema = z.object({
  bank: z.enum(["paga", "sterling"]).default("paga"),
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
    STROWALLET_BANK_LABELS[parsed.bank];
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
export interface IssuedAccount { accountNumber: string; accountName: string; bankName: string }

/** Turns StroWallet's message (a string or a field → errors map) into one readable sentence. */
export function strowalletMessage(raw: unknown): string {
  const message = raw && typeof raw === "object" ? (raw as Record<string, unknown>)["message"] : undefined;
  if (typeof message === "string") return message.slice(0, 300);
  if (message && typeof message === "object") {
    return Object.values(message as Record<string, unknown>).flat().filter((item): item is string => typeof item === "string").join(" ").slice(0, 300);
  }
  return "";
}

const digits = (value: unknown) => String(value ?? "").replace(/\D/g, "");
const samePhone = (a: unknown, b: unknown) => { const x = digits(a).slice(-10); return x.length === 10 && x === digits(b).slice(-10); };

/**
 * Picks the account StroWallet already issued to this customer. Email alone is
 * trusted only when Firebase verified it; otherwise the phone must match too.
 */
export function matchIssuedAccount(list: unknown, email: string, phone: string, emailVerified: boolean): IssuedAccount | null {
  const rows = list && typeof list === "object" ? (list as Record<string, unknown>)["data"] : undefined;
  if (!Array.isArray(rows) || !email) return null;
  for (const row of rows as Record<string, unknown>[]) {
    if (String(row["email"] ?? "").trim().toLowerCase() !== email.trim().toLowerCase()) continue;
    if (!emailVerified && !samePhone(row["phone"], phone)) continue;
    const accountNumber = digits(row["account_number"]);
    if (!/^\d{8,16}$/.test(accountNumber)) continue;
    return { accountNumber, accountName: String(row["account_name"] ?? "").trim().slice(0, 160), bankName: String(row["bank_name"] ?? "").trim().slice(0, 100) };
  }
  return null;
}

/** Looks up an existing StroWallet account for this customer; null when none or when the lookup fails. */
export async function findIssuedAccount(bank: StrowalletBank, email: string, phone: string, emailVerified: boolean, upstreamFetch: typeof fetch = fetch) {
  try {
    const url = `https://strowallet.com/api/virtual-bank/get-vaccounts?public_key=${encodeURIComponent(getStrowalletPublicKey())}&bank=${bank}`;
    const response = await upstreamFetch(url, { headers: { accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(20000) });
    if (!response.ok) return { found: null, checked: false };
    const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || body["success"] !== true) return { found: null, checked: false };
    return { found: matchIssuedAccount(body, email, phone, emailVerified), checked: true };
  } catch {
    return { found: null, checked: false };
  }
}
