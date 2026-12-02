let activeBank = 'paga';
let accounts = {};
let accountMessage = '';
let balanceMinor = null;
let plans = [];
let networks = {};
let selectedPlan = null;
let catalogPromise;
let pendingOrder = null;
let pendingReference = '';
let submitting = false;
const el = id => document.getElementById(id);
const money = minor => `₦${(minor / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const toast = text => window.showToast?.(text);

function renderAccount() {
  const account = accounts[activeBank];
  const ready = account?.status === 'ready' && /^\d{8,16}$/.test(account.accountNumber || '');
  const bankName = account?.bankName || (activeBank === 'paga' ? 'Paga' : 'PalmPay');
  if (el('usPaBankName')) el('usPaBankName').textContent = `${bankName.toUpperCase()} · VIRTUAL ACCOUNT`;
  // The account name always comes from StroWallet, never from the profile.
  if (el('usPaName')) el('usPaName').textContent = ready ? (account.accountName || '—') : 'Shown once StroWallet issues the account';
  if (el('usPaNumber')) el('usPaNumber').textContent = ready ? account.accountNumber : account?.status === 'pending' ? 'Being confirmed by StroWallet' : 'Account not issued yet';
  for (const id of ['usPaCopyName', 'usPaCopyNumber', 'usPaCopyAll']) if (el(id)) el(id).disabled = !ready;
  const button = el('usPaGenerateBtn');
  if (button) { button.hidden = ready; button.disabled = submitting; button.textContent = submitting ? 'Please wait…' : account?.status === 'pending' ? 'Check account status' : 'Retry account setup'; }
  if (el('usPaNote')) el('usPaNote').textContent = accountMessage || account?.message || (ready ? 'Your permanent bank account is ready. Transfer only to the account shown above; wallet crediting requires confirmed payment-provider settlement.' : 'Your Paga account is requested automatically after signup. Account issuance depends on StroWallet approval.');
  for (const [id, bank] of [['usBankTabPaga', 'paga'], ['usBankTabPalmpay', 'palmpay']]) {
    const button = el(id);
    if (button) { button.classList.toggle('selected', activeBank === bank); button.setAttribute('aria-selected', String(activeBank === bank)); }
  }
}
function renderBalance() {
  const target = el('walletBalance');
  if (target && target.dataset.visible === 'true') target.textContent = balanceMinor === null ? 'Balance unavailable' : money(balanceMinor);
}
window.unitySubFormatWalletBalance = () => balanceMinor === null ? 'Balance unavailable' : money(balanceMinor);
window.renderStrowalletAccount = renderAccount;
window.selectStrowalletBank = bank => { activeBank = bank === 'palmpay' ? 'palmpay' : 'paga'; accountMessage = ''; renderAccount(); void refreshAccount(activeBank); };

let walletSnapshot = null;
let walletPromise = null;
// One server call returns the signed-in customer's balance, bank accounts and history.
async function loadWallet() {
  if (!window.unitySubUser || !window.unitySubApi) return null;
  if (!walletPromise) walletPromise = window.unitySubApi('/api/unitysub-wallet', {}).then(data => { walletSnapshot = data; return data; }).finally(() => { setTimeout(() => { walletPromise = null; }, 500); });
  return walletPromise;
}
async function refreshAccount(bank) {
  try {
    const data = await loadWallet();
    if (!data) return;
    accounts = { ...accounts, ...(data.accounts || {}) };
    if (!data.accounts?.[bank]) delete accounts[bank];
    renderAccount();
  } catch (error) { accountMessage = error.message || 'Bank account details are unavailable right now.'; renderAccount(); }
}
window.generateStrowalletAccount = async () => {
  if (submitting) return;
  if (!window.unitySubUser || !window.unitySubApi) { toast('Sign in first.'); return; }
  submitting = true; accountMessage = 'Requesting your permanent bank account…'; renderAccount();
  const bank = activeBank;
  try {
    const result = await window.unitySubApi('/api/strowallet-account', { bank });
    if (result.account) accounts[bank] = result.account;
    else if (result.pending) accounts[bank] = { bank, status: 'pending', message: result.message || '' };
    accountMessage = result.message || '';
  } catch (error) { accountMessage = error.message; }
  finally { submitting = false; renderAccount(); }
};

async function refreshWallet() {
  try {
    const data = await loadWallet();
    if (!data) return;
    balanceMinor = Number.isSafeInteger(data.balanceMinor) && data.balanceMinor >= 0 ? data.balanceMinor : null;
  } catch { balanceMinor = null; }
  renderBalance();
}
function renderPlans() {
  const holder = el('dataBundleCards');
  if (!holder) return;
  const networkName = el('dataNetwork')?.value || 'MTN';
  const networkId = Number(Object.entries(networks).find(([, name]) => name.toLowerCase() === networkName.toLowerCase() || (networkName === '9mobile' && ['t2', '9mobile'].includes(name.toLowerCase())))?.[0]);
  const shown = plans.filter(plan => plan.networkId === networkId);
  holder.replaceChildren(); selectedPlan = null;
  if (el('dataBundle')) el('dataBundle').value = '';
  if (el('dataAmount')) el('dataAmount').value = '';
  if (el('dataCatalogStatus')) el('dataCatalogStatus').textContent = shown.length ? `${shown.length} ${networkName} plan${shown.length === 1 ? '' : 's'} available` : `No ${networkName} data plans are available right now.`;
  shown.forEach(plan => {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'bundle-option';
    const title = document.createElement('strong'); title.textContent = plan.name.match(/[\d.]+\s*(GB|MB)/i)?.[0] || 'Data plan';
    const description = document.createElement('small'); description.textContent = plan.name;
    const price = document.createElement('b'); price.textContent = money(plan.priceMinor);
    button.append(title, description, price);
    button.addEventListener('click', () => {
      selectedPlan = plan;
      holder.querySelectorAll('.bundle-option').forEach(item => item.classList.toggle('selected', item === button));
      if (el('dataBundle')) el('dataBundle').value = String(plan.id);
      if (el('dataAmount')) el('dataAmount').value = String(plan.priceMinor / 100);
    });
    holder.append(button);
  });
}
async function loadCatalog(force = false) {
  if (catalogPromise && !force) return catalogPromise;
  if (el('dataCatalogStatus')) el('dataCatalogStatus').textContent = 'Loading available data plans…';
  catalogPromise = (async () => {
    try {
      const response = await fetch('/api/smeplug-plans');
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Data plans could not be loaded.');
      plans = data.plans; networks = data.networks; renderPlans();
    } catch (error) {
      plans = []; renderPlans();
      if (el('dataCatalogStatus')) el('dataCatalogStatus').textContent = error.message;
      catalogPromise = null;
    }
  })();
  return catalogPromise;
}
window.renderDataBundles = renderPlans;
window.updateBundles = () => { renderPlans(); void loadCatalog(); };
window.refreshUnitySubDataPlans = () => loadCatalog(true);

window.reviewUnitySubData = event => {
  event.preventDefault();
  if (pendingReference) { window.showModal('Previous order awaiting confirmation', `Reference: ${pendingReference}`); addRefreshAction(pendingReference); return; }
  if (!event.currentTarget.reportValidity()) return;
  if (!selectedPlan) { toast('Choose an available data plan.'); return; }
  if (!window.unitySubUser) { toast('Sign in first.'); return; }
  pendingOrder = { networkId: selectedPlan.networkId, planId: selectedPlan.id, phone: el('dataPhone').value, quotedMinor: selectedPlan.priceMinor,
    reference: `US_DATA_${crypto.randomUUID().replace(/-/g, '')}` };
  window.showModal('Confirm data purchase', `${selectedPlan.name}\nPhone: ${pendingOrder.phone}\nTotal: ${money(pendingOrder.quotedMinor)}\nPayment: UNITYSUB wallet`);
  const actions = el('modalActions');
  const confirm = document.createElement('button'); confirm.type = 'button'; confirm.className = 'primary'; confirm.textContent = 'Confirm with Payment PIN';
  confirm.addEventListener('click', () => {
    window.unitySubPaymentConfirmation = async pin => {
      if (!pendingOrder || submitting) return;
      const order = pendingOrder; submitting = true;
      pendingReference = order.reference;
      try { localStorage.setItem('unitysub-pending-data-order', pendingReference); } catch { /* Storage is optional. */ }
      try {
        const result = await window.unitySubApi('/api/smeplug-purchase', { ...order, pin });
        pendingOrder = null;
        if (result.status !== 'pending') clearPendingReference();
        window.showModal(result.status === 'success' ? 'Data delivered' : result.status === 'failed' ? 'Data purchase failed' : 'Delivery pending', `${result.message}\nReference: ${result.reference}`);
        if (result.status === 'pending') addRefreshAction(result.reference);
        walletPromise = null; await Promise.all([refreshWallet(), refreshHistory()]);
      } catch (error) {
        if (error.safeToRetry) { clearPendingReference(); pendingOrder = null; }
        window.showModal('Purchase not confirmed', `${error.message}\nOrder reference: ${order.reference}`);
        if (!error.safeToRetry) addRefreshAction(order.reference);
      } finally { submitting = false; }
    };
    const subtitle = document.querySelector('#unityPinSheet .pin-subtitle');
    if (subtitle) subtitle.textContent = 'Enter your UNITYSUB payment PIN to authorise this wallet purchase.';
    window.demoPinConfirm();
  });
  actions?.append(confirm);
};
function addRefreshAction(reference) {
  const button = document.createElement('button'); button.type = 'button'; button.className = 'secondary'; button.textContent = 'Check delivery status';
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      const result = await window.unitySubApi('/api/smeplug-order', { reference });
      window.showModal('Data order status', `${result.message}\nReference: ${reference}`);
      if (result.status === 'pending') addRefreshAction(reference);
      else { pendingOrder = null; clearPendingReference(); }
      walletPromise = null; await Promise.all([refreshWallet(), refreshHistory()]);
    } catch (error) { toast(error.message); button.disabled = false; }
  });
  el('modalActions')?.append(button);
}
function clearPendingReference() {
  pendingReference = '';
  try { localStorage.removeItem('unitysub-pending-data-order'); } catch { /* Storage is optional. */ }
}
async function refreshHistory() {
  const holder = el('fullTransactionHistory'); if (!holder) return;
  try {
    const data = await loadWallet();
    if (!data) return;
    const items = data.transactions || [];
    holder.replaceChildren();
    if (!items.length) { const empty = document.createElement('div'); empty.className = 'empty'; empty.textContent = 'No wallet transactions yet.'; holder.append(empty); }
    for (const item of items) {
      const row = document.createElement('div'); row.className = 'transaction tx';
      const text = document.createElement('div'); const title = document.createElement('strong'); title.textContent = item.name || item.type;
      const status = document.createElement('p'); status.textContent = `${item.phone || ''} · ${item.status} · ${item.reference}`;
      text.append(title, status); const amount = document.createElement('b'); amount.textContent = `${item.direction === 'credit' ? '+' : '−'}${money(item.amountMinor)}`;
      row.append(text, amount);
      if (item.status === 'pending' && item.type === 'data') { const check = document.createElement('button'); check.type = 'button'; check.className = 'secondary'; check.textContent = 'Check status'; check.addEventListener('click', () => { window.showModal('Data order', item.reference); addRefreshAction(item.reference); }); row.append(check); }
      holder.append(row);
    }
    const query = el('unityTxSearch');
    if (query) query.dispatchEvent(new Event('input'));
  } catch { holder.replaceChildren(); const note = document.createElement('div'); note.className = 'empty'; note.textContent = 'Wallet activity could not be loaded. Pull to refresh or try again shortly.'; holder.append(note); }
}
window.refreshUnitySubWallet = async () => { walletPromise = null; await Promise.all([refreshAccount('paga'), refreshAccount('palmpay'), refreshWallet(), refreshHistory()]); };
window.renderZumaTransactionHistory = () => { void refreshHistory(); };
document.addEventListener('unitysub-profile-ready', () => {
  accounts = {}; accountMessage = ''; balanceMinor = null;
  try { pendingReference = localStorage.getItem('unitysub-pending-data-order') || ''; } catch { pendingReference = ''; }
  renderAccount(); void window.refreshUnitySubWallet(); void loadCatalog();
});
document.addEventListener('unitysub-signed-out', () => { walletSnapshot = null; walletPromise = null; accounts = {}; balanceMinor = null; accountMessage = ''; pendingOrder = null; pendingReference = ''; renderAccount(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && window.unitySubUser) void window.refreshUnitySubWallet(); });
window.addEventListener('focus', () => { if (window.unitySubUser) void window.refreshUnitySubWallet(); });
const dataPage = el('dataPage');
if (dataPage) new MutationObserver(() => { if (dataPage.classList.contains('active')) void loadCatalog(); }).observe(dataPage, { attributes: true, attributeFilter: ['class'] });
renderAccount();
// Contact picker: Capacitor Contacts plugin inside the native app, Contact Picker API in supported browsers, clipboard fallback.
function normalizeContactPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('234') && digits.length >= 13) return `0${digits.slice(3, 13)}`;
  if (!digits.startsWith('0') && digits.length === 10) return `0${digits}`;
  return digits.slice(0, 11);
}
function contactNavigators() {
  const list = [navigator];
  try { if (window.top && window.top !== window && window.top.navigator) list.push(window.top.navigator); } catch { /* Cross-origin parent. */ }
  return list;
}
let pickingContact = false;
window.pickUnitySubContact = async inputId => {
  const input = el(inputId);
  if (!input || pickingContact) return;
  pickingContact = true;
  const apply = raw => { input.value = normalizeContactPhone(raw); input.dispatchEvent(new Event('input', { bubbles: true })); input.focus(); };
  try {
    let capacitor = window.Capacitor;
    try { capacitor = capacitor || window.parent?.Capacitor; } catch { /* Cross-origin parent. */ }
    const plugin = capacitor?.isNativePlatform?.() ? capacitor.Plugins?.Contacts : null;
    if (plugin) {
      const permission = await plugin.requestPermissions();
      if (permission?.contacts !== 'granted') { toast('Allow contacts access in your phone settings to pick a number.'); return; }
      const result = await plugin.pickContact({ projection: { name: true, phones: true } });
      const phone = result?.contact?.phones?.[0]?.number;
      if (phone) apply(phone); else toast('That contact has no phone number.');
      return;
    }
    for (const nav of contactNavigators()) {
      if (!nav.contacts?.select) continue;
      const [contact] = await nav.contacts.select(['tel'], { multiple: false });
      if (contact?.tel?.[0]) apply(contact.tel[0]);
      return;
    }
    if (navigator.clipboard?.readText) {
      const text = await navigator.clipboard.readText().catch(() => '');
      if (text.replace(/\D/g, '').length >= 10) { apply(text); toast('Phone number pasted from clipboard.'); return; }
    }
    toast('Contact picker is not available on this device. Type or paste the number.');
  } catch (error) {
    if (error?.name !== 'AbortError') toast('Type or paste the phone number.');
  } finally { pickingContact = false; }
};
