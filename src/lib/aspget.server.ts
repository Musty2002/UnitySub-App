// ASPGET identity verification API (https://aspget.gitbook.io/api). Server-only; the key never reaches the browser.
import type { VerificationServiceId } from "./verification-logic";

/** Endpoints ASPGET has published. CAC and Voter's Card have none yet. */
const ENDPOINTS: Partial<Record<VerificationServiceId, { url: string; field: string }>> = {
  nin: { url: "https://api.aspget.com/nin/", field: "nin" },
  bvn: { url: "https://api.aspget.com/bvn/", field: "bvn" },
};

function apiKey(): string {
  const key = process.env["ASPGET_API_KEY"];
  if (!key) throw new Error("ASPGET is not connected.");
  return key;
}

export function aspgetOffers(service: VerificationServiceId): boolean {
  return Boolean(ENDPOINTS[service]);
}

/** Looks up an ID with ASPGET. Never throws for provider answers; a network failure returns ok: false. */
export async function aspgetVerify(service: VerificationServiceId, idNumber: string): Promise<{ ok: boolean; status: number; body: unknown }> {
  const endpoint = ENDPOINTS[service];
  if (!endpoint) return { ok: false, status: 0, body: null };
  try {
    const response = await fetch(endpoint.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey()}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ [endpoint.field]: idNumber, consent: true }),
      redirect: "manual",
      signal: AbortSignal.timeout(45000),
    });
    const body = (await response.json().catch(() => null)) as unknown;
    return { ok: response.ok, status: response.status, body };
  } catch (error) {
    console.error("ASPGET request got no answer", service, error instanceof Error ? error.message : error);
    return { ok: false, status: 0, body: null };
  }
}

/** The owner's ASPGET developer wallet balance, for the admin pricing page. */
export async function aspgetBalance(): Promise<{ balanceMinor: number | null; error: string }> {
  try {
    const response = await fetch("https://api.aspget.com/user/", {
      headers: { Authorization: `Bearer ${apiKey()}`, Accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(15000),
    });
    const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    const balance = Number(body?.["balance"]);
    if (!response.ok || body?.["status"] !== true || !Number.isFinite(balance)) return { balanceMinor: null, error: "ASPGET balance is unavailable." };
    return { balanceMinor: Math.round(balance * 100), error: "" };
  } catch (error) {
    return { balanceMinor: null, error: error instanceof Error && error.message === "ASPGET is not connected." ? error.message : "ASPGET did not answer." };
  }
}
