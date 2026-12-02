import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const schema = z.object({ sessionId: z.string().regex(/^[a-zA-Z0-9_-]{6,128}$/), accountNumber: z.string().regex(/^\d{8,16}$/),
  transactionAmount: z.union([z.number().positive(), z.string().regex(/^\d+(\.\d{1,2})?$/)]), currency: z.literal("NGN").default("NGN") }).passthrough();

/** StroWallet may post JSON or a form; read either. */
async function readBody(request: Request): Promise<unknown> {
  const text = await request.text().catch(() => "");
  try { return JSON.parse(text); } catch { return Object.fromEntries(new URLSearchParams(text)); }
}

/** Credits a wallet only with the shared URL token and after StroWallet confirms the session and amount. */
export async function handleStrowalletWebhook(request: Request): Promise<Response> {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  const parsed = schema.safeParse(await readBody(request));
  if (!parsed.success) return Response.json({ error: "Invalid webhook payload" }, { status: 400 });
  const { errorResponse } = await import("@/lib/firebase-auth.server");
  try {
    const { processDeposit } = await import("@/lib/wallet.server");
    return Response.json(await processDeposit(parsed.data, token));
  } catch (error) {
    console.error("StroWallet deposit alert not credited", error instanceof Error ? error.message : error);
    return errorResponse(error);
  }
}

export const Route = createFileRoute("/api/public/strowallet-webhook")({
  server: { handlers: { POST: async ({ request }) => handleStrowalletWebhook(request) } },
});
