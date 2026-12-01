import { createFileRoute } from "@tanstack/react-router";
import { z } from 'zod';

export const Route = createFileRoute("/api/strowallet-account")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let payload: unknown;
        try {
          payload = await request.json();
        } catch {
          return Response.json(
            { error: "Invalid JSON payload" },
            { status: 400 },
          );
        }

        const parsed = z.object({ bank: z.enum(['paga', 'palmpay']).default('paga') }).safeParse(payload);
        if (!parsed.success) {
          return Response.json(
            {
              error:
                parsed.error.issues[0]?.message ?? "Invalid account details",
            },
            { status: 400 },
          );
        }

        const { forwardFirebaseCallable } = await import('@/lib/firebase-callable.server');
        return forwardFirebaseCallable(request, 'ensureVirtualAccount', parsed.data);
      },
    },
  },
});