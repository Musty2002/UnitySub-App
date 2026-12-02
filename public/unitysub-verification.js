// Paid identity verification slips (ASPGET): NIN & BVN, CAC & Voter's Card. Prices come from the admin.
let services = [];
let servicesPromise = null;
let verifySubmitting = false;
const $ = id => document.getElementById(id);
const money = minor => `₦${(minor / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const mask = value => value.length <= 5 ? '*'.repeat(value.length) : `${value.slice(0, 3)}${'*'.repeat(value.length - 5)}${value.slice(-2)}`;
const make = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };
const FORM_NOTE_DEFAULT = $('idServiceFormNote')?.textContent || '';

function renderCards() {
  document.querySelectorAll('[data-verify-service]').forEach(card => {
    const service = services.find(item => item.id === card.dataset.verifyService);
    const caption = card.querySelector('[data-verify-caption]');
    const available = Boolean(service?.available);
    if (caption) caption.textContent = !service ? 'Loading price…' : available ? `${money(service.priceMinor)} · official slip` : 'Not available yet';
    card.style.opacity = !service || available ? '' : '0.6';
  });
}

async function loadServices(force = false) {
  if (servicesPromise && !force) return servicesPromise;
  servicesPromise = (async () => {
    try {
      const response = await fetch('/api/verification-services', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Verification services are unavailable.');
      services = data.services || [];
    } catch { services = []; servicesPromise = null; }
    renderCards();
    return services;
  })();
  return servicesPromise;
}

window.openUnitySubVerification = async id => {
  await loadServices(true);
  const service = services.find(item => item.id === id);
  if (!service) { window.showModal?.('Service unavailable', 'Verification services could not be loaded. Check your connection and try again.'); return; }
  if (!service.available) {
    const soon = id === 'cac' || id === 'voter';
    window.showModal?.(`${service.label} is not available yet`, soon ? `${service.label} will open here as soon as our verification partner releases it. Nothing has been charged.` : `${service.label} has not been switched on yet. Please check back soon. Nothing has been charged.`);
    return;
  }
  const wrap = $('idServiceFormWrap'), fields = $('idServiceFields'), form = $('idServiceDynamicForm');
  if (!wrap || !fields || !form) return;
  form.reset();
  form.dataset.verify = id;
  $('idServiceFormTitle').textContent = service.label;
  $('idServiceFormSub').textContent = `Official ${service.label.replace(/ Slip$/, '')} slip from your ${service.idLabel}`;
  const label = make('label', 'idservice-field full');
  const input = make('input');
  Object.assign(input, { name: 'idNumber', type: 'text', placeholder: service.placeholder, required: true, autocomplete: 'off' });
  if (service.idPattern === '^\\d{11}$') { input.inputMode = 'numeric'; input.maxLength = 11; input.minLength = 11; }
  label.append(make('span', '', /number/i.test(service.idLabel) ? service.idLabel : `${service.idLabel} number`), input);
  const grid = make('div', 'idservice-fields-grid'); grid.append(label);
  fields.replaceChildren(grid);
  $('idServiceFee').textContent = money(service.priceMinor);
  $('idServiceFeeCaption').textContent = 'Charged from your UNITYSUB wallet · refunded automatically if no record is found';
  if ($('idServiceFormNote')) $('idServiceFormNote').textContent = 'Only verify an ID you are authorised to check. Your official slip is saved to your transaction history so you can print it again without paying.';
  if ($('idServiceConsent')) $('idServiceConsent').checked = false;
  wrap.hidden = false;
  wrap.scrollIntoView({ behavior: 'auto', block: 'start' });
  input.focus();
};

// Keep the original preview forms (onboarding, corrections, CAC registration) working as before.
const originalShowForm = window.showIdServiceForm;
window.showIdServiceForm = type => {
  const form = $('idServiceDynamicForm');
  if (form) delete form.dataset.verify;
  if ($('idServiceFormNote')) $('idServiceFormNote').textContent = FORM_NOTE_DEFAULT;
  return originalShowForm?.(type);
};
const originalSubmit = window.submitIdServicePreview;
window.submitIdServicePreview = event => {
  const form = event.currentTarget;
  if (form?.dataset?.verify) { reviewVerification(event); return; }
  return originalSubmit?.(event);
};

function reviewVerification(event) {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  if (!window.unitySubUser || !window.unitySubApi) { window.showToast?.('Sign in first.'); return; }
  const service = services.find(item => item.id === form.dataset.verify);
  if (!service?.available) { window.showToast?.('This service is not available right now.'); return; }
  const idNumber = String(new FormData(form).get('idNumber') || '').replace(/[\s-]/g, '').toUpperCase();
  if (!new RegExp(service.idPattern, 'i').test(idNumber)) { window.showToast?.(`Enter a valid ${service.idLabel}.`); return; }
  const order = { service: service.id, idNumber, quotedMinor: service.priceMinor, consent: true, reference: `US_VER_${crypto.randomUUID().replace(/-/g, '')}` };
  window.showModal('Confirm verification', `${service.label}\n${service.idLabel}: ${mask(idNumber)}\nTotal: ${money(service.priceMinor)}\nPayment: UNITYSUB wallet\n\nIf no record is found, your wallet is refunded automatically.`);
  const confirm = make('button', 'primary', 'Confirm with Payment PIN'); confirm.type = 'button';
  confirm.addEventListener('click', () => {
    window.unitySubPaymentConfirmation = async pin => {
      if (verifySubmitting) return;
      verifySubmitting = true;
      try {
        const result = await window.unitySubApi('/api/aspget-verify', { ...order, pin });
        const title = result.status === 'success' ? 'Verification successful' : result.status === 'failed' ? 'Verification not completed' : 'Verification pending';
        window.showModal(title, `${result.message}\nReference: ${result.reference}`);
        if (result.status === 'success') {
          const view = make('button', 'primary', 'View official slip'); view.type = 'button';
          view.addEventListener('click', () => window.showUnitySubSlip(result.reference));
          $('modalActions')?.append(view);
          window.closeIdServiceForm?.();
        }
        await window.refreshUnitySubWallet?.();
      } catch (error) {
        window.showModal('Verification not confirmed', `${error.message}\nReference: ${order.reference}`);
      } finally { verifySubmitting = false; }
    };
    const subtitle = document.querySelector('#unityPinSheet .pin-subtitle');
    if (subtitle) subtitle.textContent = 'Enter your UNITYSUB payment PIN to authorise this verification.';
    window.demoPinConfirm();
  });
  $('modalActions')?.append(confirm);
}

function base64Blob(base64, type) {
  const bytes = atob(base64.replace(/\s/g, ''));
  const array = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i += 1) array[i] = bytes.charCodeAt(i);
  return new Blob([array], { type });
}

// Shows the slip ASPGET returned: the official PDF or link when provided, otherwise the returned record and photo.
window.showUnitySubSlip = async reference => {
  let slip;
  try { slip = await window.unitySubApi('/api/verification-slip', { reference }); }
  catch (error) { window.showModal('Slip unavailable', error.message || 'This slip could not be loaded.'); return; }
  const shell = make('div', 'receipt-shell'); shell.id = 'zumaReceiptPrint';
  shell.append(make('strong', '', `${slip.label} · ${slip.idMasked}`));
  const actions = make('div', 'receipt-actions');
  const button = (text, className, action) => { const node = make('button', className, text); node.type = 'button'; node.addEventListener('click', action); actions.append(node); };
  if (slip.slipPdf) {
    const url = URL.createObjectURL(base64Blob(slip.slipPdf, 'application/pdf'));
    const frame = make('iframe'); Object.assign(frame, { src: url, title: `${slip.label} official slip` });
    frame.style.cssText = 'width:100%;height:60vh;border:0;border-radius:12px;margin-top:10px;background:#fff';
    shell.append(frame);
    button('Download slip', 'receipt-print', () => { const a = make('a'); a.href = url; a.download = `${slip.label.replace(/\s+/g, '-')}-${reference}.pdf`; a.click(); });
    button('Print slip', 'receipt-share', () => { try { frame.contentWindow?.print(); } catch { window.open(url, '_blank'); } });
  } else if (slip.slipUrl) {
    shell.append(make('p', '', 'Your official slip is ready from our verification partner.'));
    button('Open official slip', 'receipt-print', () => window.open(slip.slipUrl, '_blank', 'noopener'));
  } else {
    if (slip.photo) { const img = make('img'); Object.assign(img, { src: slip.photo, alt: 'Photo on record' }); img.style.cssText = 'width:120px;height:150px;object-fit:cover;border-radius:10px;display:block;margin:12px auto'; shell.append(img); }
    const lines = make('div', 'receipt-lines');
    for (const field of slip.fields || []) { const line = make('div', 'receipt-line'); line.append(make('span', '', field.label), make('b', '', field.value)); lines.append(line); }
    shell.append(lines, make('div', 'receipt-foot', 'Our verification partner returned the record details for this lookup without a slip file.'));
    button('Print', 'receipt-print', () => window.printZumaReceipt?.());
  }
  button('Close', 'receipt-close', () => window.closeZumaHistoryReceipt?.());
  $('modalTitle').textContent = 'Verification slip';
  $('modalText').replaceChildren(shell, actions);
  $('modalActions')?.replaceChildren();
  if ($('modalOkBtn')) $('modalOkBtn').style.display = 'none';
  $('modalBackdrop')?.classList.add('show', 'receipt-open');
};

const idPage = $('idservicesPage');
if (idPage) new MutationObserver(() => { if (idPage.classList.contains('active')) void loadServices(true); }).observe(idPage, { attributes: true, attributeFilter: ['class'] });
void loadServices();
