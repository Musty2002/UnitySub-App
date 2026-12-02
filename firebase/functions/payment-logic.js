export function localNigerianPhone(value) {
  const digits = String(value || '').replace(/\D/g, '');
  const phone = digits.startsWith('234') ? `0${digits.slice(3)}` : digits.length === 10 ? `0${digits}` : digits;
  return /^0[789][01]\d{8}$/.test(phone) ? phone : '';
}

export function moneyMinor(value) {
  if (typeof value !== 'number' && typeof value !== 'string') throw new Error('Invalid amount');
  if (typeof value === 'string' && !/^\d+(\.\d{1,2})?$/.test(value.trim())) throw new Error('Invalid amount');
  const amount = Number(value);
  const minor = Math.round(amount * 100);
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isSafeInteger(minor)) throw new Error('Invalid amount');
  return minor;
}

/** Removes the provider's price suffix (e.g. " - N24.00") and trailing markers from a plan name. */
export function cleanPlanName(name) {
  return String(name || '')
    .replace(/\s*-?\s*\*?\s*-\s*(?:N|₦)\s?[\d,]+(?:\.\d{1,2})?\s*$/i, '')
    .replace(/\s*\*\s*$/, '')
    .replace(/\s*-\s*(?:N|₦)\s?[\d,]+(?:\.\d{1,2})?(?=\s|\[|$)/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function normalizePlans(payload) {
  if (payload?.status !== true || !payload.data || typeof payload.data !== 'object') throw new Error('SMEPlug plans are unavailable.');
  const plans = [];
  for (const [network, items] of Object.entries(payload.data)) {
    if (!/^[1-4]$/.test(network) || !Array.isArray(items)) continue;
    for (const item of items) {
      if (item.dispense_method && item.dispense_method !== 'WALLET') continue;
      if (item.input_type && Number(item.input_type) !== 0) continue;
      const id = Number(item.id);
      if (!Number.isSafeInteger(id) || id <= 0 || typeof item.name !== 'string') continue;
      try {
        plans.push({ id, networkId: Number(network), name: cleanPlanName(item.name).slice(0, 200) || item.name.slice(0, 200), priceMinor: moneyMinor(item.price) });
      } catch { /* Ignore malformed or unpriced provider plans. */ }
    }
  }
  return plans;
}

export function selectPurchasePlan(payload, networkId, planId, quotedMinor) {
  const plan = normalizePlans(payload).find(item => item.networkId === networkId && item.id === planId);
  if (!plan) throw new Error('This data plan is no longer available.');
  if (plan.priceMinor !== quotedMinor) throw new Error('The plan price changed. Refresh the plans and review your order again.');
  return plan;
}

export function reserveBalance(balanceMinor, priceMinor) {
  if (!Number.isSafeInteger(balanceMinor) || balanceMinor < 0 || !Number.isSafeInteger(priceMinor) || priceMinor <= 0) throw new Error('Invalid wallet amount');
  if (balanceMinor < priceMinor) throw new Error('Insufficient UNITYSUB wallet balance. Add money first.');
  return balanceMinor - priceMinor;
}

export function purchaseOutcome(payload) {
  const data = payload?.data;
  const state = String(data?.current_status || data?.status || '').toLowerCase();
  if (payload?.status === false || ['failed', 'failure', 'reversed'].includes(state)) return 'failed';
  if (payload?.status === true && data?.reference && (!state || ['success', 'successful', 'completed'].includes(state))) return 'success';
  return 'pending';
}

export function verifiedDeposit(payload, verification) {
  if (verification?.status !== 200 && verification?.status !== true && verification?.success !== true) throw new Error('Unverified StroWallet transfer.');
  const trusted = verification.data || verification.transaction;
  // A session-only acknowledgement does not bind the deposit to an account.
  // Never trust a caller-supplied account or net amount without that binding.
  if (!trusted || String(trusted.accountNumber || trusted.account_number) !== String(payload.accountNumber)) throw new Error('Transfer account details require payment-provider confirmation. No wallet was credited.');
  if (String(trusted.sessionId || trusted.sessionID) !== String(payload.sessionId)) throw new Error('Transfer reference does not match.');
  if ((trusted.currency || 'NGN') !== 'NGN' || payload.currency !== 'NGN') throw new Error('Only NGN deposits are supported.');
  const grossMinor = moneyMinor(trusted.transactionAmount);
  if (grossMinor !== moneyMinor(payload.transactionAmount)) throw new Error('Transfer amount does not match.');
  const settledMinor = trusted.settledAmount === undefined ? grossMinor : moneyMinor(trusted.settledAmount);
  if (settledMinor > grossMinor) throw new Error('Invalid settled amount.');
  return { sessionId: payload.sessionId, accountNumber: payload.accountNumber, amountMinor: settledMinor };
}