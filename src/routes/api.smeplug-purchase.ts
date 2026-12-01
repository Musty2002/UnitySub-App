import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';

const schema = z.object({ networkId: z.number().int().min(1).max(4), planId: z.number().int().positive(),
  phone: z.string().regex(/^0[789][01]\d{8}$/), quotedMinor: z.number().int().positive(),
  reference: z.string().regex(/^[a-zA-Z0-9_-]{16,80}$/), pin: z.string().regex(/^\d{4}$/) });

export const Route = createFileRoute('/api/smeplug-purchase')({
  server: { handlers: { POST: async ({ request }) => {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: 'Check the phone number, plan and payment PIN.' }, { status: 400 });
    const { forwardFirebaseCallable } = await import('@/lib/firebase-callable.server');
    return forwardFirebaseCallable(request, 'purchaseUnitySubData', parsed.data);
  } } },
});