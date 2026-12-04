// IDFixer identity API (https://idfixer.com.ng/docs). Server-only; the key never reaches the browser.
const BASE = "https://idfixer.com.ng/api/v1";

export interface IdfixerAnswer { kind: "config" | "network" | "http"; status: number; body: unknown }

/** POSTs to IDFixer. Slip calls can take about a minute and return a large PDF. Answers are never logged (they hold identity data). */
export async function idfixerCall(path: string, body: Record<string, unknown>, timeoutMs = 85_000): Promise<IdfixerAnswer> {
  const key = process.env["IDFIXER_API_KEY"];
  if (!key) return { kind: "config", status: 0, body: null };
  try {
    const response = await fetch(`${BASE}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ api_key: key, ...body }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { kind: "http", status: response.status, body: await response.json().catch(() => null) };
  } catch (error) {
    console.error("IDFixer request did not complete", path, error instanceof Error ? error.name : "error");
    return { kind: "network", status: 0, body: null };
  }
}

const record = (value: unknown) => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});

function problem(answer: IdfixerAnswer): string {
  if (answer.kind === "config") return "IDFixer is not connected yet. Add the IDFixer API key to switch these services on.";
  if (answer.kind === "network") return "IDFixer could not be reached. Try again shortly.";
  if (answer.status === 401) return "IDFixer rejected the API key. Check or regenerate it on IDFixer's Developer API page.";
  return "IDFixer did not answer as expected. Try again shortly.";
}

/** The IDFixer wallet that pays for every lookup (free call). */
export async function idfixerBalance(): Promise<{ balanceMinor: number | null; error: string }> {
  const answer = await idfixerCall("/balance", {}, 20_000);
  const balance = Number(record(answer.body)["wallet_balance"]);
  if (answer.kind === "http" && answer.status === 200 && record(answer.body)["success"] === true && Number.isFinite(balance)) return { balanceMinor: Math.round(balance * 100), error: "" };
  return { balanceMinor: null, error: problem(answer) };
}

/** What each endpoint costs on this IDFixer account (free call). */
export async function idfixerPrices(): Promise<{ services: unknown[]; error: string }> {
  const answer = await idfixerCall("/services", {}, 20_000);
  const services = record(answer.body)["services"];
  if (answer.kind === "http" && answer.status === 200 && Array.isArray(services)) return { services, error: "" };
  return { services: [], error: problem(answer) };
}
