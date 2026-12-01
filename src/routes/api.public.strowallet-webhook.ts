import { createFileRoute } from "@tanstack/react-router";
import { z } from 'zod';

const schema = z.object({ sessionId: z.string().regex(/^[a-zA-Z0-9_-]{6,128}$/), accountNumber: z.string().regex(/^\d{8,16}$/),
  transactionAmount: z.union([z.number().positive(), z.string().regex(/^\d+(\.\d{1,2})?$/)]), currency: z.literal('NGN') }).passthrough();

export async function handleStrowalletWebhook(
  request: Request,
  upstreamFetch: typeof fetch = fetch,
): Promise<Response> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    return Response.json({ error: "Invalid webhook payload" }, { status: 400 });
  }

  try {
    const response = await upstreamFetch('https://us-central1-gen-lang-client-0044102200.cloudfunctions.net/strowalletDeposit', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(parsed.data), redirect: 'manual', signal: AbortSignal.timeout(30000),
    });
    const result = await response.json().catch(() => null) as { ok?: boolean; duplicate?: boolean; error?: string } | null;
    if (response.status === 404 || !result) return Response.json({ error: 'Firebase deposit processing is awaiting activation. No wallet was credited.' }, { status: 503 });
    if (!response.ok || result.ok !== true) return Response.json({ error: result.error || 'Transfer verification failed. No wallet was credited.' }, { status: 422 });
    return Response.json({ ok: true, duplicate: result.duplicate === true });
  } catch { return Response.json({ error: 'Deposit confirmation is pending. Retry this notification later.' }, { status: 503 }); }
}

export const Route = createFileRoute("/api/public/strowallet-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => handleStrowalletWebhook(request),
    },
  },
});