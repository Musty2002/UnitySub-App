// Paid identity services (IDFixer): NIN & BVN slips and retrievals, CAC retrieval, and CAC registration forms reviewed by the UNITYSUB admin.
let services = [];
let servicesPromise = null;
let submitting = false;
const $ = id => document.getElementById(id);
const money = minor => `₦${(minor / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const make = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };
const newReference = prefix => `${prefix}${crypto.randomUUID().replace(/-/g, '')}`;
const FORM_NOTE_DEFAULT = $('idServiceFormNote')?.textContent || '';
const CAC_TYPE = { cac_reg_business_name: 'business_name', cac_reg_company: 'company', cac_reg_ngo: 'ngo' };
const CAC_DOCUMENTS = [['id_document', 'Valid ID card'], ['passport_photo', 'Passport photograph'], ['signature', 'Signature on paper']];
const CAC_ADDRESS = [['state', 'State'], ['lga', 'LGA'], ['city', 'City / Town / Village'], ['house_number', 'House number'], ['street', 'Street name'], ['landmark', 'Nearest landmark']];
const STATUS_TEXT = { success: 'Completed', processing: 'Processing', pending: 'Pending', review: 'On hold · being checked', failed: 'Not completed · refunded', approved: 'Approved', rejected: 'Rejected' };

function card(service, index) {
  const node = make('button', 'idservice-card'); node.type = 'button';
  const text = make('span');
  text.append(make('b', '', service.label), make('small', '', service.available ? `${money(service.priceMinor)} · ${service.description}` : 'Not available yet'));
  node.append(make('span', `idservice-icon${index % 2 ? '' : ' gold'}`, service.short), text, make('i', '', '›'));
  if (!service.available) node.style.opacity = '0.6';
  node.addEventListener('click', () => void openService(service.id));
  return node;
}

function renderCatalog(failed = false) {
  document.querySelectorAll('[data-identity-category]').forEach(grid => {
    const list = services.filter(item => item.category === grid.dataset.identityCategory);
    if (list.length) { grid.replaceChildren(...list.map(card)); return; }
    const note = make('div', 'idservice-price-note'); note.style.gridColumn = '1 / -1';
    note.append(make('span', '', failed ? 'These services could not be loaded. Check your connection and reopen this page.' : 'Loading services…'));
    grid.replaceChildren(note);
  });
}

async function loadServices(force = false) {
  if (servicesPromise && !force) return servicesPromise;
  servicesPromise = (async () => {
    let failed = false;
    try {
      const response = await fetch('/api/verification-services', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Services are unavailable.');
      services = data.services || [];
    } catch { services = []; servicesPromise = null; failed = true; }
    renderCatalog(failed);
    return services;
  })();
  return servicesPromise;
}

// ---------- form building ----------
function field(label, control, full = false) {
  const wrap = make('label', `idservice-field${full ? ' full' : ''}`);
  wrap.append(make('span', '', label), control);
  return wrap;
}
function textInput(name, { type = 'text', placeholder = '', required = true, maxLength = 150, digits = false } = {}) {
  const input = make('input');
  Object.assign(input, { name, type, placeholder, required, autocomplete: 'off' });
  if (type === 'text' || type === 'tel' || type === 'email') input.maxLength = maxLength;
  if (digits) { input.inputMode = 'numeric'; input.maxLength = 11; input.minLength = 11; input.pattern = '[0-9]{11}'; input.title = 'Enter exactly 11 digits'; }
  return input;
}
function selectInput(name, options) {
  const select = make('select'); select.name = name; select.required = true;
  const first = make('option', '', 'Select one'); first.value = ''; select.append(first);
  for (const option of options) { const node = make('option', '', option.label); node.value = option.value; select.append(node); }
  return select;
}
const heading = text => { const node = make('div', 'idservice-section-label', text); node.style.gridColumn = '1 / -1'; return node; };

function lookupFields(service) {
  const grid = make('div', 'idservice-fields-grid');
  const single = service.fields.length === 1;
  for (const item of service.fields) {
    const label = `${item.label}${item.optional ? ' (optional)' : ''}`;
    const control = item.kind === 'select' ? selectInput(item.key, item.options || [])
      : textInput(item.key, { placeholder: item.placeholder || '', required: !item.optional, maxLength: item.maxLength || 150, digits: item.kind === 'digits11' });
    grid.append(field(label, control, single));
  }
  return grid;
}

function cacFields(service) {
  const grid = make('div', 'idservice-fields-grid');
  const who = service.id === 'cac_reg_ngo' ? 'Trustee' : 'Applicant';
  const area = make('textarea'); Object.assign(area, { name: 'nature_of_business', required: true, maxLength: 300, placeholder: service.id === 'cac_reg_ngo' ? 'Aims and objectives of the association' : 'What the business does' });
  const dob = textInput('date_of_birth', { type: 'date' }); dob.max = new Date().toISOString().slice(0, 10);
  grid.append(
    heading('PROPOSED NAMES'),
    field('Proposed name 1', textInput('proposed_name_1', { placeholder: 'First choice' })),
    field('Proposed name 2', textInput('proposed_name_2', { placeholder: 'Second choice' })),
    field(service.id === 'cac_reg_ngo' ? 'Objectives' : 'Nature of business', area, true),
    heading(`${who.toUpperCase()} DETAILS`),
    field('Surname', textInput('surname')), field('First name', textInput('first_name')),
    field('Other name (optional)', textInput('other_name', { required: false })), field('Date of birth', dob),
    field('Gender', selectInput('gender', [{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }])),
    field('Phone number', textInput('cac_phone', { type: 'tel', placeholder: '08012345678', digits: true })),
    field('Email address', textInput('email', { type: 'email' })),
    field('NIN (optional)', textInput('nin', { required: false, digits: true })),
  );
  for (const [prefix, title] of [['residential', 'RESIDENTIAL ADDRESS'], ['business', service.id === 'cac_reg_ngo' ? 'OFFICE ADDRESS' : 'BUSINESS ADDRESS']]) {
    grid.append(heading(title));
    for (const [key, label] of CAC_ADDRESS) grid.append(field(label, textInput(`${prefix}_${key}`, { maxLength: key === 'landmark' ? 300 : 150 }), key === 'landmark'));
  }
  grid.append(heading('DOCUMENTS (CLEAR PHOTOS)'));
  for (const [key, label] of CAC_DOCUMENTS) {
    const input = make('input'); Object.assign(input, { name: `file_${key}`, type: 'file', accept: 'image/*', required: true });
    grid.append(field(label, input, true));
  }
  return grid;
}

async function openService(id) {
  await loadServices(true);
  const service = services.find(item => item.id === id);
  if (!service) { window.showModal?.('Service unavailable', 'This service could not be loaded. Check your connection and try again.'); return; }
  if (!service.available) { window.showModal?.(`${service.label} is not available yet`, `${service.label} has not been switched on yet. Please check back soon. Nothing has been charged.`); return; }
  const wrap = $('idServiceFormWrap'), fields = $('idServiceFields'), form = $('idServiceDynamicForm');
  if (!wrap || !fields || !form) return;
  const registration = service.mode === 'registration';
  form.reset();
  form.dataset.verify = id;
  $('idServiceFormTitle').textContent = service.label;
  $('idServiceFormSub').textContent = registration ? 'Fill the form. Our team reviews it and files it with CAC.' : service.description;
  fields.replaceChildren(registration ? cacFields(service) : lookupFields(service));
  $('idServiceFee').textContent = money(service.priceMinor);
  const feeLabel = document.querySelector('#idServiceFormWrap .idservice-fee-box small'); if (feeLabel) feeLabel.textContent = 'SERVICE FEE';
  $('idServiceFeeCaption').textContent = registration ? 'Charged from your UNITYSUB wallet when you submit'
    : service.mode === 'instant' ? 'Charged from your UNITYSUB wallet · refunded automatically if no record is found'
      : 'Charged from your UNITYSUB wallet · refunded automatically if the request fails';
  if ($('idServiceFormNote')) $('idServiceFormNote').textContent = registration ? 'Follow your application under My Requests. Our team may contact you on the phone number you enter.'
    : service.mode === 'instant' ? 'Only check an ID you are authorised to check. Your official slip is saved under My Requests so you can print it again without paying.'
      : 'This request is not instant. Follow it under My Requests and tap it to check the status.';
  if ($('idServiceConsent')) $('idServiceConsent').checked = false;
  wrap.hidden = false;
  wrap.scrollIntoView({ behavior: 'auto', block: 'start' });
  fields.querySelector('input,select,textarea')?.focus({ preventScroll: true });
}
window.openUnitySubVerification = openService;

// Keep the original preview forms (onboarding, corrections, post-incorporation) working as before.
const originalShowForm = window.showIdServiceForm;
window.showIdServiceForm = type => {
  const form = $('idServiceDynamicForm');
  if (form) delete form.dataset.verify;
  if ($('idServiceFormNote')) $('idServiceFormNote').textContent = FORM_NOTE_DEFAULT;
  const feeLabel = document.querySelector('#idServiceFormWrap .idservice-fee-box small'); if (feeLabel) feeLabel.textContent = 'ESTIMATED SERVICE FEE';
  return originalShowForm?.(type);
};
const originalSubmit = window.submitIdServicePreview;
window.submitIdServicePreview = event => {
  const form = event.currentTarget;
  if (form?.dataset?.verify) { void review(event); return; }
  return originalSubmit?.(event);
};

// Shrinks a photo in the browser so each document stays small enough to store.
async function compressImage(file, label) {
  if (!file || !file.type.startsWith('image/')) throw new Error(`Choose a photo (JPG or PNG) for: ${label}.`);
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise((resolve, reject) => { const node = new Image(); node.onload = () => resolve(node); node.onerror = () => reject(new Error(`The photo for "${label}" could not be read. Choose another one.`)); node.src = url; });
    let side = 1500;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const scale = Math.min(1, side / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = make('canvas');
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale)); canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext('2d');
      context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL('image/jpeg', attempt < 2 ? 0.8 : 0.65);
      if (data.length <= 600000) return data;
      side = Math.round(side * 0.75);
    }
    throw new Error(`The photo for "${label}" is too large. Choose a smaller one.`);
  } finally { URL.revokeObjectURL(url); }
}

const RESULT_TITLE = { success: 'Request completed', processing: 'Request submitted', pending: 'Request submitted', review: 'Payment on hold', failed: 'Request not completed' };

async function review(event) {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  if (!window.unitySubUser || !window.unitySubApi) { window.showToast?.('Sign in first.'); return; }
  const service = services.find(item => item.id === form.dataset.verify);
  if (!service?.available) { window.showToast?.('This service is not available right now.'); return; }
  const data = new FormData(form);
  const value = key => String(data.get(key) || '').trim();
  const registration = service.mode === 'registration';
  let path, order, summary;
  if (registration) {
    const fields = {};
    for (const key of ['proposed_name_1', 'proposed_name_2', 'nature_of_business', 'surname', 'first_name', 'other_name', 'date_of_birth', 'gender', 'email', 'nin']) fields[key] = value(key);
    fields.phone = value('cac_phone');
    for (const prefix of ['residential', 'business']) for (const [key] of CAC_ADDRESS) fields[`${prefix}_${key}`] = value(`${prefix}_${key}`);
    const documents = {};
    try { for (const [key, label] of CAC_DOCUMENTS) documents[key] = await compressImage(data.get(`file_${key}`), label); }
    catch (error) { window.showModal?.('Check your documents', error.message); return; }
    path = '/api/cac-register';
    order = { type: CAC_TYPE[service.id], fields, documents, quotedMinor: service.priceMinor, consent: true, reference: newReference('US_CAC_') };
    summary = `Proposed name: ${fields.proposed_name_1}`;
  } else {
    const fields = {};
    for (const item of service.fields) { const text = item.kind === 'digits11' ? value(item.key).replace(/[\s-]/g, '') : value(item.key); if (text) fields[item.key] = text; }
    if (service.id === 'cac_retrieval' && !fields.cac_name && !fields.registration_number) { window.showToast?.('Enter the business name or the RC/BN number.'); return; }
    path = '/api/identity-purchase';
    order = { service: service.id, fields, quotedMinor: service.priceMinor, consent: true, reference: newReference('US_VER_') };
    const first = service.fields[0];
    summary = first.kind === 'digits11' ? `${first.label}: ${fields[first.key].slice(0, 3)}******${fields[first.key].slice(-2)}` : fields.cac_name || fields.registration_number || '';
  }
  window.showModal('Confirm request', `${service.label}\n${summary}\nTotal: ${money(service.priceMinor)}\nPayment: UNITYSUB wallet`);
  const confirm = make('button', 'primary', 'Confirm with Payment PIN'); confirm.type = 'button';
  confirm.addEventListener('click', () => {
    window.unitySubPaymentConfirmation = async pin => {
      if (submitting) return;
      submitting = true;
      window.showToast?.(service.mode === 'instant' ? 'Getting your slip… this can take up to a minute.' : 'Submitting your request…');
      try {
        const result = await window.unitySubApi(path, { ...order, pin });
        if (registration) {
          window.showModal('Application submitted', `Your ${service.label} application was received.\nFollow its status under My Requests.\nReference: ${result.reference}`);
          window.closeIdServiceForm?.();
        } else {
          window.showModal(RESULT_TITLE[result.status] || 'Request submitted', `${result.message}\nReference: ${result.reference}`);
          if (result.status === 'success' && result.hasSlip) addSlipButton(result.reference);
          if (result.status !== 'failed') window.closeIdServiceForm?.();
        }
        await window.refreshUnitySubWallet?.();
      } catch (error) {
        window.showModal('Request not confirmed', `${error.message}\nReference: ${order.reference}`);
      } finally { submitting = false; void loadRequests(); }
    };
    const subtitle = document.querySelector('#unityPinSheet .pin-subtitle');
    if (subtitle) subtitle.textContent = 'Enter your UNITYSUB payment PIN to authorise this request.';
    window.demoPinConfirm();
  });
  $('modalActions')?.append(confirm);
}

function addSlipButton(reference) {
  const view = make('button', 'primary', 'View official slip'); view.type = 'button';
  view.addEventListener('click', () => window.showUnitySubSlip(reference));
  $('modalActions')?.append(view);
}

// ---------- my requests ----------
async function openRequest(item) {
  if (item.kind === 'cac') {
    window.showModal(item.label, `${item.summary}\nStatus: ${STATUS_TEXT[item.status] || item.status}${item.refunded ? ' · fee refunded' : ''}\n${item.message ? `Note from UNITYSUB: ${item.message}` : 'Our team is reviewing your application.'}\nReference: ${item.reference}`);
    return;
  }
  if (item.status === 'success' && item.hasSlip) { await window.showUnitySubSlip(item.reference); return; }
  let current = item;
  if (item.canCheck) {
    window.showToast?.('Checking status…');
    try { current = await window.unitySubApi('/api/identity-status', { reference: item.reference }); }
    catch (error) { window.showModal('Status unavailable', error.message); return; }
    void loadRequests(); void window.refreshUnitySubWallet?.();
  }
  window.showModal(current.label || item.label, `${current.summary || item.summary}\nStatus: ${STATUS_TEXT[current.status] || current.status}\n${current.message || ''}\nReference: ${item.reference}`);
  if (current.status === 'success' && current.hasSlip) addSlipButton(item.reference);
}

async function loadRequests() {
  const holder = $('identityRequests');
  if (!holder || !window.unitySubUser || !window.unitySubApi) return;
  let items;
  try { ({ items } = await window.unitySubApi('/api/identity-requests', {})); } catch { return; }
  if (!items?.length) { const note = make('div', 'idservice-price-note'); note.append(make('span', '', 'Your slips, retrievals and CAC applications will appear here.')); holder.replaceChildren(note); return; }
  const list = make('div', 'idservice-grid'); list.style.gridTemplateColumns = '1fr';
  for (const item of items) {
    const row = make('button', 'idservice-card'); row.type = 'button'; row.style.minHeight = '64px';
    const text = make('span');
    const date = item.createdAt ? new Date(item.createdAt).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' }) : '';
    text.append(make('b', '', `${item.label}${item.summary ? ` · ${item.summary}` : ''}`), make('small', '', [STATUS_TEXT[item.status] || item.status, money(item.amountMinor), date].filter(Boolean).join(' · ')));
    row.append(make('span', `idservice-icon${item.kind === 'cac' ? ' gold' : ''}`, item.kind === 'cac' ? 'CAC' : item.label.slice(0, 3).toUpperCase()), text, make('i', '', '›'));
    row.addEventListener('click', () => void openRequest(item));
    list.append(row);
  }
  holder.replaceChildren(list);
}

function base64Blob(base64, type) {
  const bytes = atob(base64.replace(/\s/g, ''));
  const array = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i += 1) array[i] = bytes.charCodeAt(i);
  return new Blob([array], { type });
}

// Shows what IDFixer returned: the official PDF slip when provided, otherwise the returned record and photo. Nothing is redrawn by the app.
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
  } else {
    if (slip.photo) { const img = make('img'); Object.assign(img, { src: slip.photo, alt: 'Photo on record' }); img.style.cssText = 'width:120px;height:150px;object-fit:cover;border-radius:10px;display:block;margin:12px auto'; shell.append(img); }
    const lines = make('div', 'receipt-lines');
    for (const item of slip.fields || []) { const line = make('div', 'receipt-line'); line.append(make('span', '', item.label), make('b', '', item.value)); lines.append(line); }
    shell.append(lines, make('div', 'receipt-foot', slip.message || 'Our partner returned these details without a slip file.'));
    button('Print', 'receipt-print', () => window.printZumaReceipt?.());
  }
  button('Close', 'receipt-close', () => window.closeZumaHistoryReceipt?.());
  $('modalTitle').textContent = 'Official slip';
  $('modalText').replaceChildren(shell, actions);
  $('modalActions')?.replaceChildren();
  if ($('modalOkBtn')) $('modalOkBtn').style.display = 'none';
  $('modalBackdrop')?.classList.add('show', 'receipt-open');
};

const idPage = $('idservicesPage');
if (idPage) new MutationObserver(() => { if (idPage.classList.contains('active')) { void loadServices(true); void loadRequests(); } }).observe(idPage, { attributes: true, attributeFilter: ['class'] });
renderCatalog();
void loadServices();
