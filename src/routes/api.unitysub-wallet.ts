import { createFileRoute } from "@tanstack/react-router";

// Signed-in customer's own balance, bank accounts and recent history.
export const Route = createFileRoute("/api/unitysub-wallet")({ server: { handlers: {
  POST: async ({ request }) => {
    const { verifyIdToken, errorResponse } = await import("@/lib/firebase-auth.server");
    try {
      const caller = await verifyIdToken(request.headers.get("authorization"));
      const { customerWallet } = await import("@/lib/wallet.server");
      return Response.json(await customerWallet(caller.uid), { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) { return errorResponse(error); }
  },
} } });
