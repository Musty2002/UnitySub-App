import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const schema = z.object({ sessionId: z.string().regex(/^[a-zA-Z0-9_-]{6,128}$/), accountNumber: z.string().regex(/^\d{8,16}$/),
  transactionAmount: z.union([z.number().positive(), z.string().regex(/^\d+(\.\d{1,2})?$/)]), currency: z.literal("NGN") }).passthrough();

/** Credits a wallet only after StroWallet independently confirms the session, account and amount. */
export async function handleStrowalletWebhook(request: Request): Promise<Response> {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid webhook payload" }, { status: 400 });
  const { errorResponse } = await import("@/lib/firebase-auth.server");
  try {
    const { processDeposit } = await import("@/lib/wallet.server");
    return Response.json(await processDeposit(parsed.data));
  } catch (error) { return errorResponse(error); }
}

export const Route = createFileRoute("/api/public/strowallet-webhook")({
  server: { handlers: { POST: async ({ request }) => handleStrowalletWebhook(request) } },
});
