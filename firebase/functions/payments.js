import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall, onRequest } from 'firebase-functions/v2/https';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { GoogleAuth } from 'google-auth-library';
import { localNigerianPhone, moneyMinor, purchaseOutcome, reserveBalance, selectPurchasePlan, verifiedDeposit } from './payment-logic.js';

const projectId = 'gen-lang-client-0044102200';
const databaseId = 'ai-studio-unitysub-c568ff52-8f9c-471f-b919-6b50d674db4b';
const app = getApps()[0] || initializeApp();
const db = getFirestore(app, databaseId);
const options = { region: 'us-central1', maxInstances: 10, serviceAccount: `${projectId}@appspot.gserviceaccount.com` };
const publicKey = 'pub_g7PIVjlVkKpFehQD31FntcsHfucaerLya83UNp1A';

function requireUser(request) {
  if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'Sign in to your UNITYSUB account first.');
  return request.auth.uid;
}
function bankValue(value) {
  if (!['paga', 'palmpay'].includes(value)) throw new HttpsError('invalid-argument', 'Choose Paga or PalmPay.');
  return value;
}
function accountResult(bank, raw, name) {
  const account = raw?.data || raw;
  const accountNumber = String(account?.account_number || account?.accountNumber || '');
  if (!/^\d{8,16}$/.test(accountNumber)) throw new Error(raw?.message || 'StroWallet has not issued an account number.');
  return { bank, bankName: String(account.bank_name || account.bankName || (bank === 'paga' ? 'Paga' : 'PalmPay')).slice(0, 100), accountNumber, accountName: String(account.account_name || account.accountName || name).slice(0, 160), status: 'ready' };
}

async function provisionAccount(uid, bank) {
  const ref = db.doc(`users/${uid}/virtualAccounts/${bank}`);
  const profile = (await db.doc(`users/${uid}`).get()).data();
  const identity = await getAuth(app).getUser(uid);
  const phone = localNigerianPhone(profile?.phoneNumber);
  if (!phone || !profile?.displayName || !identity.email) throw new HttpsError('failed-precondition', 'Save your Nigerian phone number and full name in Profile first.');
  const claimed = await db.runTransaction(async tx => {
    const existing = (await tx.get(ref)).data();
    if (existing?.status === 'ready') return { account: existing };
    if (existing?.status === 'pending') return { pending: true };
    tx.set(ref, { bank, status: 'pending', updatedAt: FieldValue.serverTimestamp() });
    return { claimed: true };
  });
  if (claimed.account) return { success: true, account: claimed.account };
  if (claimed.pending) return { success: false, pending: true, message: 'Your permanent bank account is being confirmed. Do not create another account.' };
  let response;
  try {
    response = await fetch(`https://strowallet.com/api/virtual-bank/${bank}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ public_key: publicKey, account_name: profile.displayName, email: identity.email, phone,
        webhook_url: `https://us-central1-${projectId}.cloudfunctions.net/strowalletDeposit` }),
      signal: AbortSignal.timeout(25000),
    });
  } catch {
    // Keep the durable pending lock: an uncertain response must not create another account.
    throw new HttpsError('unavailable', 'Account creation is awaiting confirmation. Please contact UNITYSUB before retrying.');
  }
  const raw = await response.json().catch(() => null);
  let account;
  try {
    if (!response.ok || !raw || raw.success === false || raw.status === false) throw new Error(raw?.message || 'StroWallet could not create your account.');
    account = accountResult(bank, raw, profile.displayName);
  } catch (error) {
    if (!raw) throw new HttpsError('unavailable', 'Account creation is awaiting confirmation.');
    if (response.ok && raw.success !== false && raw.status !== false && raw.status !== 'error') {
      throw new HttpsError('unavailable', 'StroWallet has not confirmed account creation. Do not create another account until this is reviewed.');
    }
    await ref.set({ bank, status: 'failed', message: error.message.slice(0, 300), updatedAt: FieldValue.serverTimestamp() });
    throw new HttpsError('failed-precondition', error.message);
  }
  await db.runTransaction(async tx => {
    const mapping = db.doc(`virtualAccountOwners/${account.accountNumber}`);
    const owner = (await tx.get(mapping)).data();
    if (owner && owner.uid !== uid) throw new HttpsError('internal', 'This bank account needs manual ownership review.');
    tx.set(ref, { ...account, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    tx.set(mapping, { uid, bank });
  });
  return { success: true, account };
}

export const ensureVirtualAccount = onCall(options, request => provisionAccount(requireUser(request), bankValue(request.data?.bank || 'paga')));
export const provisionSignupAccount = onDocumentCreated({ ...options, database: databaseId, document: 'users/{uid}' }, async event => {
  try { await provisionAccount(event.params.uid, 'paga'); }
  catch (error) { console.warn('Signup bank account awaits provider approval', error.message); }
});

export const setupUnitySubPaymentPin = onCall(options, async request => {
  const uid = requireUser(request);
  const pin = request.data?.pin;
  if (typeof pin !== 'string' || !/^\d{4}$/.test(pin)) throw new HttpsError('invalid-argument', 'Enter a valid four-digit UNITYSUB PIN.');
  if (Date.now() / 1000 - Number(request.auth.token.auth_time) > 300) throw new HttpsError('failed-precondition', 'Sign in again before activating your payment PIN.');
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(pin, salt, 32).toString('hex');
  await db.runTransaction(async tx => {
    const ref = db.doc(`users/${uid}/private/paymentSecurity`);
    if ((await tx.get(ref)).exists) throw new HttpsError('already-exists', 'Your payment PIN is already activated.');
    tx.create(ref, { salt, hash, failures: 0, blockedUntil: 0 });
  });
  return { success: true };
});

async function verifyPin(uid, pin) {
  const ref = db.doc(`users/${uid}/private/paymentSecurity`);
  const ok = await db.runTransaction(async tx => {
    const record = (await tx.get(ref)).data();
    if (!record) throw new HttpsError('failed-precondition', 'Activate your payment PIN in your profile before buying data.');
    if (Number(record.blockedUntil) > Date.now()) throw new HttpsError('resource-exhausted', 'Too many incorrect PINs. Try again in 15 minutes.');
    const actual = scryptSync(pin, record.salt, 32);
    const expected = Buffer.from(record.hash, 'hex');
    const matches = expected.length === actual.length && timingSafeEqual(expected, actual);
    const failures = matches ? 0 : (Number(record.failures) || 0) + 1;
    tx.update(ref, { failures: failures >= 5 ? 0 : failures, blockedUntil: failures >= 5 ? Date.now() + 15 * 60 * 1000 : 0 });
    return matches;
  });
  if (!ok) throw new HttpsError('permission-denied', 'Incorrect payment PIN.');
}

async function providerRequest(data) {
  const origin = process.env.UNITYSUB_APP_ORIGIN;
  if (!origin || !/^https:\/\/[^/]+$/.test(origin)) throw new HttpsError('failed-precondition', 'Data purchases are awaiting UNITYSUB service activation.');
  const url = `${origin}/api/public/smeplug-service`;
  const client = await new GoogleAuth().getIdTokenClient(url);
  const response = await client.request({ url, method: 'POST', data, timeout: 30000, retry: false });
  return response.data;
}
function orderResult(order) {
  return { reference: order.reference, status: order.status, name: order.name, phone: order.phone, amountMinor: order.amountMinor,
    message: order.message || (order.status === 'success' ? 'Data delivered.' : order.status === 'failed' ? 'Data purchase failed. The wallet debit was refunded.' : 'Delivery is awaiting confirmation. Do not submit another order.') };
}
async function settleOrder(uid, reference, status, provider) {
  const ref = db.doc(`users/${uid}/transactions/${reference}`);
  return db.runTransaction(async tx => {
    const current = (await tx.get(ref)).data();
    if (!current) throw new HttpsError('not-found', 'Order not found.');
    if (current.status !== 'pending') return orderResult(current);
    const walletRef = db.doc(`users/${uid}/wallets/NGN`);
    const wallet = status === 'failed' ? (await tx.get(walletRef)).data() : null;
    if (status === 'failed') tx.set(walletRef, { balanceMinor: (Number(wallet?.balanceMinor) || 0) + current.amountMinor, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    const updated = { ...current, status, providerReference: String(provider?.data?.reference || provider?.reference || current.providerReference || ''),
      message: String(provider?.data?.msg || provider?.response || '').slice(0, 400) };
    tx.update(ref, { status: updated.status, providerReference: updated.providerReference, message: updated.message, updatedAt: FieldValue.serverTimestamp() });
    return orderResult(updated);
  });
}

export const purchaseUnitySubData = onCall({ ...options, timeoutSeconds: 120 }, async request => {
  const uid = requireUser(request);
  const data = request.data || {};
  if (!Number.isSafeInteger(data.networkId) || data.networkId < 1 || data.networkId > 4 || !Number.isSafeInteger(data.planId) || data.planId < 1
    || !Number.isSafeInteger(data.quotedMinor) || data.quotedMinor <= 0 || !/^[a-zA-Z0-9_-]{16,80}$/.test(data.reference || '') || !/^\d{4}$/.test(data.pin || '')
    || localNigerianPhone(data.phone) !== data.phone) throw new HttpsError('invalid-argument', 'Check your data order details.');
  await verifyPin(uid, data.pin);
  const ref = db.doc(`users/${uid}/transactions/${data.reference}`);
  const existing = (await ref.get()).data();
  if (existing) {
    if (existing.networkId !== data.networkId || existing.planId !== data.planId || existing.phone !== data.phone) throw new HttpsError('already-exists', 'This reference belongs to another order.');
    return orderResult(existing);
  }
  let plan;
  try { plan = selectPurchasePlan(await providerRequest({ action: 'plans' }), data.networkId, data.planId, data.quotedMinor); }
  catch (error) { throw new HttpsError('failed-precondition', error.message); }
  const claimed = await db.runTransaction(async tx => {
    const current = (await tx.get(ref)).data();
    if (current) return { existing: current };
    const walletRef = db.doc(`users/${uid}/wallets/NGN`);
    const wallet = (await tx.get(walletRef)).data();
    let next;
    try { next = reserveBalance(Number(wallet?.balanceMinor) || 0, plan.priceMinor); }
    catch (error) { throw new HttpsError('failed-precondition', error.message); }
    const order = { reference: data.reference, type: 'data', name: plan.name, networkId: data.networkId, planId: data.planId, phone: data.phone,
      amountMinor: plan.priceMinor, status: 'pending', direction: 'debit', createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() };
    tx.set(walletRef, { balanceMinor: next, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    tx.create(ref, order);
    return { order };
  });
  if (claimed.existing) return orderResult(claimed.existing);
  try {
    const result = await providerRequest({ action: 'purchase', network_id: data.networkId, plan_id: data.planId, phone: data.phone, customer_reference: data.reference });
    return await settleOrder(uid, data.reference, purchaseOutcome(result), result);
  } catch {
    // A timeout may already have delivered data. Hold the debit and reconcile, never blindly refund or re-vend.
    return orderResult(claimed.order);
  }
});

export const refreshUnitySubDataOrder = onCall(options, async request => {
  const uid = requireUser(request);
  const reference = request.data?.reference;
  if (typeof reference !== 'string' || !/^[a-zA-Z0-9_-]{16,80}$/.test(reference)) throw new HttpsError('invalid-argument', 'Invalid order reference.');
  const order = (await db.doc(`users/${uid}/transactions/${reference}`).get()).data();
  if (!order) throw new HttpsError('not-found', 'Order not found.');
  if (order.type !== 'data' || order.status !== 'pending') return orderResult(order);
  const result = await providerRequest({ action: 'status', reference });
  // Requery responses are trusted only when bound to this customer's order and beneficiary.
  if (result.customer_reference !== reference || localNigerianPhone(result.beneficiary) !== order.phone) return orderResult(order);
  const state = String(result.status).toLowerCase();
  return settleOrder(uid, reference, state === 'success' ? 'success' : ['failed', 'failure', 'reversed'].includes(state) ? 'failed' : 'pending', result);
});

export const strowalletDeposit = onRequest(options, async (request, response) => {
  if (request.method !== 'POST') { response.status(405).json({ error: 'POST required' }); return; }
  const body = request.body;
  if (!body || !/^[a-zA-Z0-9_-]{6,128}$/.test(body.sessionId || '') || !/^\d{8,16}$/.test(String(body.accountNumber || '')) || body.currency !== 'NGN') { response.status(400).json({ error: 'Invalid deposit' }); return; }
  let deposit;
  try {
    moneyMinor(body.transactionAmount);
    const url = new URL('https://strowallet.com/api/verifysessionid/');
    url.search = new URLSearchParams({ public_key: publicKey, amount: String(body.transactionAmount), sessionID: body.sessionId }).toString();
    const verification = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!verification.ok) throw new Error('Unverified transfer.');
    deposit = verifiedDeposit(body, await verification.json());
  } catch (error) { response.status(422).json({ error: error.message }); return; }
  const owner = (await db.doc(`virtualAccountOwners/${deposit.accountNumber}`).get()).data();
  if (!owner?.uid) { response.status(404).json({ error: 'Unknown deposit account' }); return; }
  const duplicate = await db.runTransaction(async tx => {
    const sessionRef = db.doc(`depositSessions/${deposit.sessionId}`);
    if ((await tx.get(sessionRef)).exists) return true;
    const walletRef = db.doc(`users/${owner.uid}/wallets/NGN`);
    const wallet = (await tx.get(walletRef)).data();
    tx.set(walletRef, { balanceMinor: (Number(wallet?.balanceMinor) || 0) + deposit.amountMinor, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    tx.create(sessionRef, { uid: owner.uid, amountMinor: deposit.amountMinor, createdAt: FieldValue.serverTimestamp() });
    tx.create(db.doc(`users/${owner.uid}/transactions/deposit_${deposit.sessionId}`), { reference: deposit.sessionId, type: 'deposit', direction: 'credit', status: 'success', amountMinor: deposit.amountMinor, name: 'Bank transfer', createdAt: FieldValue.serverTimestamp() });
    return false;
  });
  response.json({ ok: true, duplicate });
});