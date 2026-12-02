import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

export const Route = createFileRoute("/api/strowallet-account")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const parsed = z.object({ bank: z.enum(["paga", "sterling"]).default("paga") }).safeParse(await request.json().catch(() => null));
        if (!parsed.success) return Response.json({ error: "Choose Paga or Sterling Bank." }, { status: 400 });
        const { verifyIdToken, errorResponse } = await import("@/lib/firebase-auth.server");
        try {
          const caller = await verifyIdToken(request.headers.get("authorization"));
          const { provisionAccount } = await import("@/lib/wallet.server");
          return Response.json(await provisionAccount(caller, parsed.data.bank, new URL(request.url).origin), { headers: { "Cache-Control": "no-store" } });
        } catch (error) { return errorResponse(error); }
      },
    },
  },
});
