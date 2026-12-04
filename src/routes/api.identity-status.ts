import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const schema = z.object({ reference: z.string().regex(/^[a-zA-Z0-9_-]{16,80}$/) });

// A signed-in customer checks one of their own requests that finishes later (free).
export const Route = createFileRoute("/api/identity-status")({
  server: { handlers: { POST: async ({ request }) => {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: "Unknown request reference.", safeToRetry: true }, { status: 400 });
    const { verifyIdToken, errorResponse } = await import("@/lib/firebase-auth.server");
    try {
      const caller = await verifyIdToken(request.headers.get("authorization"));
      const { refreshVerification } = await import("@/lib/verification.server");
      return Response.json(await refreshVerification(caller.uid, parsed.data.reference), { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) { return errorResponse(error); }
  } } },
});
