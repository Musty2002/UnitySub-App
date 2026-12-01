let activeBank = 'paga';
let accounts = {};
let accountMessage = '';
let balanceMinor = null;
let plans = [];
let networks = {};
let period = 'hot';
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
  if (el('usPaName')) el('usPaName').textContent = ready ? account.accountName : (window.unitySubProfile?.displayName || 'Your registered name');
  if (el('usPaNumber')) el('usPaNumber').textContent = ready ? account.accountNumber : account?.status === 'pending' ? 'Awaiting confirmation' : 'Account not issued yet';
  for (const id of ['usPaCopyNumber', 'usPaCopyAll']) if (el(id)) el(id).disabled = !ready;
  const button = el('usPaGenerateBtn');
  if (button) { button.hidden = ready; button.disabled = account?.status === 'pending' || submitting; button.textContent = account?.status === 'pending' ? 'Confirming account…' : 'Retry account setup'; }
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

async function refreshAccount(bank) {
  if (!window.unitySubReadDocument) return;
  try { accounts[bank] = await window.unitySubReadDocument('virtualAccounts', bank); renderAccount(); }
  catch { accountMessage = 'Bank account details are awaiting Firebase service activation.'; renderAccount(); }
}
window.generateStrowalletAccount = async () => {
  if (submitting) return;
  if (!window.unitySubUser || !window.unitySubApi) { toast('Sign in first.'); return; }
  submitting = true; accountMessage = 'Requesting your permanent bank account…'; renderAccount();
  const bank = activeBank;
  try {
    const result = await window.unitySubApi('/api/strowallet-account', { bank });
    if (result.account) accounts[bank] = result.account;
    else if (result.pending) accounts[bank] = { bank, status: 'pending' };
    accountMessage = result.message || '';
  } catch (error) { accountMessage = error.message; }
  finally { submitting = false; renderAccount(); }
};

async function refreshWallet() {
  if (!window.unitySubReadDocument) return;
  try {
    const wallet = await window.unitySubReadDocument('wallets', 'NGN');
    balanceMinor = wallet && Number.isSafeInteger(wallet.balanceMinor) && wallet.balanceMinor >= 0 ? wallet.balanceMinor : wallet === null ? 0 : null;
  } catch { balanceMinor = null; }
  renderBalance();
}
function periodMatches(plan) {
  if (period === 'hot') return true;
  const rules = { daily: /daily|1.day|24.hour/i, weekly: /weekly|week|7.day/i, monthly: /monthly|month|30.day/i, yearly: /year|365.day|annual/i };
  return rules[period]?.test(plan.name) || false;
}
function renderPlans() {
  const holder = el('dataBundleCards');
  if (!holder) return;
  const networkName = el('dataNetwork')?.value || 'MTN';
  const networkId = Number(Object.entries(networks).find(([, name]) => name.toLowerCase() === networkName.toLowerCase() || (networkName === '9mobile' && ['t2', '9mobile'].includes(name.toLowerCase())))?.[0]);
  const shown = plans.filter(plan => plan.networkId === networkId && periodMatches(plan));
  holder.replaceChildren(); selectedPlan = null;
  if (el('dataBundle')) el('dataBundle').value = '';
  if (el('dataAmount')) el('dataAmount').value = '';
  if (el('dataCatalogStatus')) el('dataCatalogStatus').textContent = shown.length ? '' : 'No available plans for this selection.';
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
window.setDataPeriod = (value, button) => {
  period = value;
  document.querySelectorAll('.data-period-tab').forEach(tab => { tab.classList.toggle('active', tab === button); tab.setAttribute('aria-selected', String(tab === button)); });
  renderPlans();
};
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
        await Promise.all([refreshWallet(), refreshHistory()]);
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
      await Promise.all([refreshWallet(), refreshHistory()]);
    } catch (error) { toast(error.message); button.disabled = false; }
  });
  el('modalActions')?.append(button);
}
function clearPendingReference() {
  pendingReference = '';
  try { localStorage.removeItem('unitysub-pending-data-order'); } catch { /* Storage is optional. */ }
}
async function refreshHistory() {
  if (!window.unitySubListTransactions) return;
  const holder = el('fullTransactionHistory'); if (!holder) return;
  try {
    const items = await window.unitySubListTransactions();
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
  } catch { holder.replaceChildren(); const note = document.createElement('div'); note.className = 'empty'; note.textContent = 'Wallet activity is awaiting Firebase service activation.'; holder.append(note); }
}
window.refreshUnitySubWallet = async () => { await Promise.all([refreshAccount('paga'), refreshAccount('palmpay'), refreshWallet(), refreshHistory()]); };
window.renderZumaTransactionHistory = () => { void refreshHistory(); };
document.addEventListener('unitysub-profile-ready', () => {
  accounts = {}; accountMessage = ''; balanceMinor = null;
  try { pendingReference = localStorage.getItem('unitysub-pending-data-order') || ''; } catch { pendingReference = ''; }
  renderAccount(); void window.refreshUnitySubWallet(); void loadCatalog();
});
document.addEventListener('unitysub-signed-out', () => { accounts = {}; balanceMinor = null; accountMessage = ''; pendingOrder = null; pendingReference = ''; renderAccount(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && window.unitySubUser) void window.refreshUnitySubWallet(); });
window.addEventListener('focus', () => { if (window.unitySubUser) void window.refreshUnitySubWallet(); });
const dataPage = el('dataPage');
if (dataPage) new MutationObserver(() => { if (dataPage.classList.contains('active')) void loadCatalog(); }).observe(dataPage, { attributes: true, attributeFilter: ['class'] });
renderAccount();