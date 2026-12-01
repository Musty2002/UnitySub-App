import { FIREBASE_PROJECT } from './smeplug.server';

export async function forwardFirebaseCallable(request: Request, name: 'ensureVirtualAccount' | 'purchaseUnitySubData' | 'setupUnitySubPaymentPin' | 'refreshUnitySubDataOrder', data: unknown): Promise<Response> {
  const authorization = request.headers.get('authorization');
  if (!authorization?.match(/^Bearer \S+$/i)) return Response.json({ error: 'Sign in to your UNITYSUB account first.' }, { status: 401 });
  try {
    const response = await fetch(`https://us-central1-${FIREBASE_PROJECT}.cloudfunctions.net/${name}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: authorization },
      body: JSON.stringify({ data }), redirect: 'manual', signal: AbortSignal.timeout(60000),
    });
    const result = await response.json().catch(() => null) as { result?: unknown; error?: { message?: string; status?: string } } | null;
    if (response.status === 404 || !result) return Response.json({ error: 'This service is awaiting Firebase activation. Your account is safe and no payment was made.', safeToRetry: response.status === 404 }, { status: 503 });
    if (!response.ok || result.error) return Response.json({ error: result.error?.message || 'Unable to complete this request.', safeToRetry: ['INVALID_ARGUMENT', 'UNAUTHENTICATED', 'PERMISSION_DENIED', 'FAILED_PRECONDITION', 'RESOURCE_EXHAUSTED'].includes(result.error?.status || '') }, { status: response.status === 401 ? 401 : 422 });
    return Response.json(result.result, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return Response.json({ error: 'We could not confirm the service response. Check your transaction history before trying again.' }, { status: 503 });
  }
}