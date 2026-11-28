import { createFileRoute } from "@tanstack/react-router";
import {
  createStrowalletVirtualAccount,
  createVirtualAccountSchema,
} from "@/lib/strowallet.server";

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

        const parsed = createVirtualAccountSchema.safeParse(payload);
        if (!parsed.success) {
          return Response.json(
            {
              error:
                parsed.error.issues[0]?.message ?? "Invalid account details",
            },
            { status: 400 },
          );
        }

        try {
          const origin = new URL(request.url).origin;
          const webhookUrl =
            parsed.data.webhookUrl ??
            `${origin}/api/public/strowallet-webhook`;
          const account = await createStrowalletVirtualAccount({
            ...parsed.data,
            webhookUrl,
          });
          return Response.json({ success: true, account });
        } catch (err) {
          const message =
            err instanceof Error
              ? err.message
              : "Unable to create virtual account";
          return Response.json({ error: message }, { status: 422 });
        }
      },
    },
  },
});