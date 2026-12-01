import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/api/smeplug-plans')({
  server: { handlers: { GET: async () => {
    try {
      const { loadSmeplugCatalog } = await import('@/lib/smeplug.server');
      return Response.json(await loadSmeplugCatalog(), { headers: { 'Cache-Control': 'no-store' } });
    } catch (error) {
      return Response.json({ error: error instanceof Error ? error.message : 'Data plans are unavailable.' }, { status: 503 });
    }
  } } },
});