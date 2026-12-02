import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const schema = z.object({ reference: z.string().regex(/^[a-zA-Z0-9_-]{16,80}$/) });

// A signed-in customer's own verification slip, for viewing and re-printing.
export const Route = createFileRoute("/api/verification-slip")({
  server: { handlers: { POST: async ({ request }) => {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: "Unknown slip reference.", safeToRetry: true }, { status: 400 });
    const { verifyIdToken, errorResponse } = await import("@/lib/firebase-auth.server");
    try {
      const caller = await verifyIdToken(request.headers.get("authorization"));
      const { customerSlip } = await import("@/lib/verification.server");
      return Response.json(await customerSlip(caller.uid, parsed.data.reference), { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) { return errorResponse(error); }
  } } },
});
