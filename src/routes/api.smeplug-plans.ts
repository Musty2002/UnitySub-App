import { createFileRoute } from "@tanstack/react-router";

// Public list of admin-activated data plans at the app selling price (no private data).
export const Route = createFileRoute("/api/smeplug-plans")({
  server: { handlers: { GET: async () => {
    try {
      const { activeCatalog } = await import("@/lib/wallet.server");
      return Response.json(await activeCatalog(), { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      console.error("Data plan catalogue failed", error);
      return Response.json({ error: "Data plans are unavailable right now. Please try again." }, { status: 503 });
    }
  } } },
});
