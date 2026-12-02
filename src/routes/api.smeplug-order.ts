import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

export const Route = createFileRoute("/api/smeplug-order")({ server: { handlers: {
  POST: async ({ request }) => {
    const parsed = z.object({ reference: z.string().regex(/^[a-zA-Z0-9_-]{16,80}$/) }).safeParse(await request.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: "Invalid order reference." }, { status: 400 });
    const { verifyIdToken, errorResponse } = await import("@/lib/firebase-auth.server");
    try {
      const caller = await verifyIdToken(request.headers.get("authorization"));
      const { refreshOrder } = await import("@/lib/wallet.server");
      return Response.json(await refreshOrder(caller.uid, parsed.data.reference), { headers: { "Cache-Control": "no-store" } });
    } catch (error) { return errorResponse(error); }
  },
} } });
