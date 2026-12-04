import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { VERIFICATION_IDS, type VerificationServiceId } from "@/lib/verification-logic";

const schema = z.object({
  service: z.string().refine((value) => (VERIFICATION_IDS as readonly string[]).includes(value)),
  fields: z.record(z.string().max(40), z.string().max(200)),
  quotedMinor: z.number().int().positive(),
  reference: z.string().regex(/^[a-zA-Z0-9_-]{16,80}$/),
  pin: z.string().regex(/^\d{4}$/),
  consent: z.literal(true),
});

// Signed-in customers buy an identity slip or retrieval from their UNITYSUB wallet.
export const Route = createFileRoute("/api/identity-purchase")({
  server: { handlers: { POST: async ({ request }) => {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: "Check the details, consent and payment PIN.", safeToRetry: true }, { status: 400 });
    const { verifyIdToken, errorResponse } = await import("@/lib/firebase-auth.server");
    try {
      const caller = await verifyIdToken(request.headers.get("authorization"));
      const { purchaseVerification } = await import("@/lib/verification.server");
      const { service, fields, quotedMinor, reference, pin } = parsed.data;
      return Response.json(await purchaseVerification(caller.uid, { service: service as VerificationServiceId, fields, quotedMinor, reference, pin }), { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) { return errorResponse(error); }
  } } },
});
