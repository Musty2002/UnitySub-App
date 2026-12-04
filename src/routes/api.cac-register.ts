import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const image = z.string().max(700_000);
const schema = z.object({
  type: z.enum(["business_name", "company", "ngo"]),
  fields: z.record(z.string().max(40), z.string().max(400)),
  documents: z.object({ id_document: image, passport_photo: image, signature: image }),
  quotedMinor: z.number().int().positive(),
  reference: z.string().regex(/^[a-zA-Z0-9_-]{16,80}$/),
  pin: z.string().regex(/^\d{4}$/),
  consent: z.literal(true),
});

// Signed-in customers pay for and submit a CAC registration form; the UNITYSUB admin reviews it.
export const Route = createFileRoute("/api/cac-register")({
  server: { handlers: { POST: async ({ request }) => {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: "Check the form, the three photos and your payment PIN.", safeToRetry: true }, { status: 400 });
    const { verifyIdToken, errorResponse } = await import("@/lib/firebase-auth.server");
    try {
      const caller = await verifyIdToken(request.headers.get("authorization"));
      const { submitCacApplication } = await import("@/lib/verification.server");
      const { consent: _consent, ...input } = parsed.data;
      return Response.json(await submitCacApplication(caller.uid, input), { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) { return errorResponse(error); }
  } } },
});
