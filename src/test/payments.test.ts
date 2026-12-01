import { describe, expect, it, vi } from 'vitest';
import { localNigerianPhone, moneyMinor, normalizePlans, purchaseOutcome, reserveBalance, selectPurchasePlan, verifiedDeposit } from '../../firebase/functions/payment-logic.js';
import { smeplugRequest, verifyFirebaseService } from '@/lib/smeplug.server';
import { forwardFirebaseCallable } from '@/lib/firebase-callable.server';

const catalog = { status: true, data: {
  '1': [{ id: 173, name: '1GB Share - Monthly', price: 550, dispense_method: 'WALLET', input_type: 0 }, { id: 259, name: 'SIM-only plan', price: 1455, dispense_method: 'SIM' }],
  '4': [{ id: 33, name: 'Glo 1GB', price: '500.00', dispense_method: 'WALLET' }],
} };
describe('UNITYSUB wallet-funded data purchases', () => {
  it('accepts signup phones in local and +234 format', () => {
    expect(localNigerianPhone('+2348143405279')).toBe('08143405279');
    expect(localNigerianPhone('08143405279')).toBe('08143405279');
    expect(localNigerianPhone('')).toBe('');
    expect(localNigerianPhone('+14155552671')).toBe('');
  });
  it('loads exact provider prices and excludes SIM-only delivery', () => {
    expect(normalizePlans(catalog)).toEqual([
      { id: 173, networkId: 1, name: '1GB Share - Monthly', priceMinor: 55000 },
      { id: 33, networkId: 4, name: 'Glo 1GB', priceMinor: 50000 },
    ]);
  });
  it('charges the confirmed current provider price from a funded wallet', () => {
    const plan = selectPurchasePlan(catalog, 1, 173, 55000);
    expect(reserveBalance(100000, plan.priceMinor)).toBe(45000);
  });
  it('rejects purchases without sufficient customer funds', () => {
    expect(() => reserveBalance(54999, 55000)).toThrow(/Insufficient/);
  });
  it('rejects a stale or forged price instead of silently charging more', () => {
    expect(() => selectPurchasePlan(catalog, 1, 173, 1)).toThrow(/price changed/);
    expect(() => selectPurchasePlan(catalog, 4, 173, 55000)).toThrow(/no longer available/);
  });
  it('keeps uncertain deliveries pending and only refunds explicit failures', () => {
    expect(purchaseOutcome(null)).toBe('pending');
    expect(purchaseOutcome({ status: true, data: { reference: 'provider1', current_status: 'processing' } })).toBe('pending');
    expect(purchaseOutcome({ status: false })).toBe('failed');
    expect(purchaseOutcome({ status: true, data: { reference: 'provider1', msg: 'Delivered' } })).toBe('success');
  });
  it('stores money in integer kobo and rejects poisoned deposit amounts', () => {
    expect(moneyMinor('5000.25')).toBe(500025);
    for (const amount of ['NaN', '-1', '0', '1e6', '12.345', Infinity]) expect(() => moneyMinor(amount)).toThrow();
  });
  it('refuses to credit a session-only StroWallet acknowledgement', () => {
    expect(() => verifiedDeposit({ sessionId: 'session1', accountNumber: '6621219401', transactionAmount: 5000, currency: 'NGN' }, { status: 200 })).toThrow(/provider confirmation/);
  });
  it('requires independently verified account, session, amount and NGN currency before crediting', () => {
    const payload = { sessionId: 'session1', accountNumber: '6621219401', transactionAmount: 5000, currency: 'NGN' };
    const verification = { status: 200, data: { ...payload, settledAmount: 4950 } };
    expect(verifiedDeposit(payload, verification)).toEqual({ sessionId: 'session1', accountNumber: '6621219401', amountMinor: 495000 });
    expect(() => verifiedDeposit({ ...payload, accountNumber: '1234567890' }, verification)).toThrow();
    expect(() => verifiedDeposit({ ...payload, transactionAmount: 9000 }, verification)).toThrow();
    expect(() => verifiedDeposit({ ...payload, currency: 'USD' }, verification)).toThrow();
  });
  it('blocks unauthenticated calls to the paid service and account provisioning', async () => {
    const request = new Request('https://example.com/api/strowallet-account', { method: 'POST' });
    expect((await forwardFirebaseCallable(request, 'ensureVirtualAccount', { bank: 'paga' })).status).toBe(401);
    expect(await verifyFirebaseService(new Request('https://example.com/api/public/smeplug-service', { method: 'POST' }))).toBe(false);
  });
  it('uses only the linked SMEPlug gateway and never exposes provider credentials', async () => {
    vi.stubEnv('LOVABLE_API_KEY', 'test-app-key'); vi.stubEnv('UDC_SMEPLUG_API_KEY', 'test-connection-key');
    const fetcher = vi.fn().mockResolvedValue(Response.json(catalog));
    try {
      expect(await smeplugRequest('/data/plans', undefined, fetcher)).toEqual(catalog);
      expect(fetcher).toHaveBeenCalledWith('https://connector-gateway.lovable.dev/udc_smeplug/data/plans', expect.objectContaining({ method: 'GET', headers: expect.objectContaining({ 'X-Connection-Api-Key': 'test-connection-key' }) }));
    } finally { vi.unstubAllEnvs(); }
  });
});