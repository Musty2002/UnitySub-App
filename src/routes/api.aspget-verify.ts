import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const schema = z.object({
  service: z.enum(["nin", "bvn", "cac", "voter"]),
  idNumber: z.string().trim().min(1).max(40),
  quotedMinor: z.number().int().positive(),
  reference: z.string().regex(/^[a-zA-Z0-9_-]{16,80}$/),
  pin: z.string().regex(/^\d{4}$/),
  consent: z.literal(true),
});

// Signed-in customers buy an identity verification slip from their UNITYSUB wallet.
export const Route = createFileRoute("/api/aspget-verify")({
  server: { handlers: { POST: async ({ request }) => {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: "Check the ID number, consent and payment PIN.", safeToRetry: true }, { status: 400 });
    const { verifyIdToken, errorResponse } = await import("@/lib/firebase-auth.server");
    try {
      const caller = await verifyIdToken(request.headers.get("authorization"));
      const { purchaseVerification } = await import("@/lib/verification.server");
      const { consent: _consent, ...input } = parsed.data;
      return Response.json(await purchaseVerification(caller.uid, input), { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) { return errorResponse(error); }
  } } },
});
