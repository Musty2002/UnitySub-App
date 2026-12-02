import { createFileRoute } from "@tanstack/react-router";

// Public list of verification services with the admin's selling price (no private data).
export const Route = createFileRoute("/api/verification-services")({
  server: { handlers: { GET: async () => {
    try {
      const { activeVerificationServices } = await import("@/lib/verification.server");
      return Response.json(await activeVerificationServices(), { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      console.error("Verification services failed", error);
      return Response.json({ error: "Verification services are unavailable right now. Please try again." }, { status: 503 });
    }
  } } },
});
