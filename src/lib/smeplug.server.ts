import { normalizePlans } from '../../firebase/functions/payment-logic.js';

export async function smeplugRequest(path: '/data/plans' | '/networks' | '/data/purchase' | '/airtime/purchase' | `/transactions/${string}`, body?: Record<string, unknown>, upstreamFetch: typeof fetch = fetch) {
  const appKey = process.env['LOVABLE_API_KEY'];
  const connectionKey = process.env['UDC_SMEPLUG_API_KEY'];
  if (!appKey || !connectionKey) throw new Error('SMEPlug is not connected in this workspace.');
  const response = await upstreamFetch(`https://connector-gateway.lovable.dev/udc_smeplug${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${appKey}`, 'X-Connection-Api-Key': connectionKey, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
    redirect: 'manual',
    signal: AbortSignal.timeout(25000),
  });
  const text = await response.text();
  if (!response.ok) {
    console.error('SMEPlug provider error', response.status, text);
    throw new Error(`SMEPlug could not complete the request (${response.status}). Your order may need confirmation.`);
  }
  try { return JSON.parse(text) as unknown; }
  catch { throw new Error('SMEPlug returned an unreadable response.'); }
}

export async function loadSmeplugCatalog() {
  const [plans, networks] = await Promise.all([smeplugRequest('/data/plans'), smeplugRequest('/networks')]);
  const source = networks as { status?: boolean; networks?: Record<string, string> };
  if (source.status !== true || !source.networks) throw new Error('SMEPlug networks are unavailable.');
  return { plans: normalizePlans(plans), networks: source.networks };
}