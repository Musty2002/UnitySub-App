import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const schema = z.object({
  networkId: z.number().int().min(1).max(4), amountMinor: z.number().int().positive(),
  phone: z.string().regex(/^0[789][01]\d{8}$/), reference: z.string().regex(/^[a-zA-Z0-9_-]{16,80}$/), pin: z.string().regex(/^\d{4}$/),
});

// Signed-in customers buy airtime from their UNITYSUB wallet.
export const Route = createFileRoute("/api/smeplug-airtime")({
  server: { handlers: { POST: async ({ request }) => {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: "Check the network, phone number, amount and payment PIN.", safeToRetry: true }, { status: 400 });
    const { verifyIdToken, errorResponse } = await import("@/lib/firebase-auth.server");
    try {
      const caller = await verifyIdToken(request.headers.get("authorization"));
      const { purchaseAirtime } = await import("@/lib/wallet.server");
      return Response.json(await purchaseAirtime(caller.uid, parsed.data), { headers: { "Cache-Control": "no-store" } });
    } catch (error) { return errorResponse(error); }
  } } },
});
