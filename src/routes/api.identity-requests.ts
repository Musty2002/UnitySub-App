import { createFileRoute } from "@tanstack/react-router";

// A signed-in customer's own recent slips, retrievals and CAC applications.
export const Route = createFileRoute("/api/identity-requests")({
  server: { handlers: { POST: async ({ request }) => {
    const { verifyIdToken, errorResponse } = await import("@/lib/firebase-auth.server");
    try {
      const caller = await verifyIdToken(request.headers.get("authorization"));
      const { customerRequests } = await import("@/lib/verification.server");
      return Response.json(await customerRequests(caller.uid), { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) { return errorResponse(error); }
  } } },
});
