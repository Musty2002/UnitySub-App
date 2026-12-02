import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

export const Route = createFileRoute("/api/unitysub-payment-pin")({ server: { handlers: {
  POST: async ({ request }) => {
    const parsed = z.object({ pin: z.string().regex(/^\d{4}$/) }).safeParse(await request.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: "Enter your four-digit UNITYSUB PIN." }, { status: 400 });
    const { verifyIdToken, errorResponse } = await import("@/lib/firebase-auth.server");
    try {
      const caller = await verifyIdToken(request.headers.get("authorization"));
      const { setupPin } = await import("@/lib/wallet.server");
      return Response.json(await setupPin(caller, parsed.data.pin));
    } catch (error) { return errorResponse(error); }
  },
} } });
