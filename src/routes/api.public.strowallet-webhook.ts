import { createFileRoute } from "@tanstack/react-router";
import {
  strowalletWebhookSchema,
  verifyStrowalletSession,
} from "@/lib/strowallet.server";

const processedSessions = new Set<string>();

export async function handleStrowalletWebhook(
  request: Request,
  verifyFn: (sessionId: string) => Promise<boolean> = verifyStrowalletSession,
): Promise<Response> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = strowalletWebhookSchema.safeParse(payload);
  if (!parsed.success) {
    return Response.json({ error: "Invalid webhook payload" }, { status: 400 });
  }

  const { sessionId, accountNumber, transactionAmount } = parsed.data;

  if (processedSessions.has(sessionId)) {
    return Response.json({ ok: true, duplicate: true });
  }

  const verified = await verifyFn(sessionId);
  if (!verified) {
    return Response.json(
      { error: "Unverified StroWallet session" },
      { status: 401 },
    );
  }

  processedSessions.add(sessionId);
  return Response.json({
    ok: true,
    sessionId,
    accountNumber,
    amount: Number(transactionAmount),
  });
}

export const Route = createFileRoute("/api/public/strowallet-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => handleStrowalletWebhook(request),
    },
  },
});