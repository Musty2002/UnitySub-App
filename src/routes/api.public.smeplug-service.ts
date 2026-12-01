import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('plans') }),
  z.object({ action: z.literal('status'), reference: z.string().regex(/^[a-zA-Z0-9_-]{16,80}$/) }),
  z.object({ action: z.literal('purchase'), network_id: z.number().int().min(1).max(4), plan_id: z.number().int().positive(),
    phone: z.string().regex(/^0[789][01]\d{8}$/), customer_reference: z.string().regex(/^[a-zA-Z0-9_-]{16,80}$/) }),
]);

export const Route = createFileRoute('/api/public/smeplug-service')({ server: { handlers: {
  POST: async ({ request }) => {
    const { verifyFirebaseService, smeplugRequest } = await import('@/lib/smeplug.server');
    if (!(await verifyFirebaseService(request))) return Response.json({ error: 'Unauthorized service.' }, { status: 401 });
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: 'Invalid service request.' }, { status: 400 });
    try {
      if (parsed.data.action === 'plans') return Response.json(await smeplugRequest('/data/plans'));
      if (parsed.data.action === 'status') return Response.json(await smeplugRequest(`/transactions/${encodeURIComponent(parsed.data.reference)}`));
      const { action: _action, ...body } = parsed.data;
      return Response.json(await smeplugRequest('/data/purchase', body));
    } catch (error) {
      return Response.json({ error: error instanceof Error ? error.message : 'SMEPlug request failed.' }, { status: 503 });
    }
  },
} } });