// UNITYSUB StroWallet Cards (Virtual & Physical Naira Debit Cards)
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);

  let state = {
    tab: 'virtual',
    enrolled: false,
    provider: 'black',
    cards: [],
    selectedId: { virtual: '', physical: '' },
    loading: false,
    busy: false,
    loaded: false,
  };

  function toast(msg) {
    if (typeof window.showToast === 'function') window.showToast(msg);
  }

  function showMsg(title, msg) {
    if (typeof window.showModal === 'function') window.showModal(title, msg);
    else toast(msg);
  }

  function cardsOfType(type) {
    return state.cards.filter((c) => c.type === type);
  }

  function activeCard(type = state.tab) {
    const list = cardsOfType(type);
    if (!list.length) return null;
    const chosen = state.selectedId[type];
    return list.find((c) => c.id === chosen) || list[0];
  }

  function profileName() {
    const p = window.unitySubProfile || {};
    const u = window.unitySubUser || {};
    return String(p.displayName || u.displayName || 'UNITYSUB USER').trim();
  }

  function brandLabel(brand) {
    return String(brand || '').toLowerCase() === 'afrigo' ? 'UnityCard' : (brand || 'Verve');
  }

  function updateCardFace(type, card) {
    const isVirtual = type === 'virtual';
    const numEl = $(isVirtual ? 'unityVirtualCardNumber' : 'unityPhysicalCardNumber');
    const nameEl = $(isVirtual ? 'unityVirtualCardName' : 'unityPhysicalCardName');
    const expEl = $(isVirtual ? 'unityVirtualCardExpiry' : 'unityPhysicalCardExpiry');
    const brandEl = $(isVirtual ? 'unityVirtualCardBrand' : 'unityPhysicalCardBrand');
    const kindEl = $(isVirtual ? 'unityVirtualCardKind' : 'unityPhysicalCardKind');

    if (numEl) numEl.textContent = card ? card.maskedPan : '••••  ••••  ••••  ••••';
    if (nameEl) nameEl.textContent = (card?.cardholderName || profileName()).toUpperCase().slice(0, 24);
    if (expEl) {
      expEl.textContent = card?.expiryMonth && card?.expiryYear
        ? `${card.expiryMonth}/${String(card.expiryYear).slice(-2)}`
        : '••/••';
    }
    if (brandEl) brandEl.textContent = brandLabel(card?.brand);
    if (kindEl) kindEl.textContent = isVirtual ? 'VIRTUAL · NGN' : 'PHYSICAL · NGN';
  }

  function renderSwitcherCount() {
    const vCount = cardsOfType('virtual').length;
    const pCount = cardsOfType('physical').length;
    const vTab = $('virtualCardTab');
    const pTab = $('physicalCardTab');
    if (vTab) {
      const small = vTab.querySelector('small');
      if (small) small.textContent = vCount ? `${vCount} active · Instant web` : 'Instant NGN web card';
    }
    if (pTab) {
      const small = pTab.querySelector('small');
      if (small) small.textContent = pCount ? `${pCount} card${pCount === 1 ? '' : 's'} · ATM & POS` : 'Verve & UnityCard ATM';
    }
  }

  function renderCardSelector(type) {
    const wrap = $('unityCardMultiSelect');
    if (!wrap) return;
    const list = cardsOfType(type);
    wrap.replaceChildren();
    if (list.length <= 1) {
      wrap.hidden = true;
      return;
    }
    wrap.hidden = false;
    list.forEach((card, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip' + (activeCard(type)?.id === card.id ? ' active' : '');
      const last4 = card.maskedPan.replace(/[^0-9*]/g, '').slice(-4) || String(idx + 1);
      btn.textContent = `${brandLabel(card.brand)} · ${last4 === '****' ? `#${idx + 1}` : last4}`;
      btn.addEventListener('click', () => {
        state.selectedId[type] = card.id;
        render();
      });
      wrap.append(btn);
    });
  }

  function renderStatusAndActions() {
    const type = state.tab;
    const card = activeCard(type);
    const statusDot = $('unityCardStatusDot');
    const statusTitle = $('unityCardStatusTitle');
    const statusSub = $('unityCardStatusSub');
    const statusPill = $('unityCardStatusPill');
    const caption = $('unityCardCaption');
    const actionTitle = $('unityCardActionTitle');
    const actionDesc = $('unityCardActionText');
    const manageGrid = $('unityCardManageGrid');
    const freezeBtn = $('unityCardFreezeBtn');
    const requestBtn = $('unityRequestCardBtn');
    const requestLabel = $('unityRequestCardLabel');
    const historyBox = $('unityCardHistoryWrap');

    const isVirtual = type === 'virtual';
    if (caption) {
      caption.textContent = card
        ? `Tap card to flip · Issued via StroWallet (${brandLabel(card.brand)} NGN)`
        : isVirtual
          ? 'Instant StroWallet virtual NGN card for online payments.'
          : 'StroWallet Verve or UnityCard physical ATM card for POS, ATM & web.';
    }

    if (!card) {
      if (statusDot) statusDot.style.background = '#d1a94c';
      if (statusTitle) statusTitle.textContent = isVirtual ? 'NO VIRTUAL CARD YET' : 'NO PHYSICAL CARD YET';
      if (statusSub) {
        statusSub.textContent = state.loading
          ? 'Checking your StroWallet cards…'
          : state.enrolled
            ? 'Your StroWallet card profile is verified. Create a card below.'
            : 'Verify your KYC details once to issue StroWallet virtual & physical cards.';
      }
      if (statusPill) statusPill.textContent = state.enrolled ? 'VERIFIED' : 'STROWALLET';
      if (actionTitle) actionTitle.textContent = isVirtual ? 'Get a Virtual Card' : 'Get a Physical ATM Card';
      if (actionDesc) {
        actionDesc.textContent = isVirtual
          ? 'Create an instant Verve or UnityCard virtual Naira card backed by StroWallet.'
          : 'Order a physical Verve/UnityCard debit card or link an issued card PAN.';
      }
      if (manageGrid) manageGrid.hidden = true;
      if (historyBox) historyBox.hidden = true;
      if (requestBtn) requestBtn.hidden = false;
      if (requestLabel) requestLabel.textContent = isVirtual ? 'Create Virtual Card' : 'Order / Link Physical Card';
      return;
    }

    const st = String(card.status || 'active').toLowerCase();
    const isFrozen = st === 'inactive' || st === 'frozen';
    const isRequested = st === 'requested' || !card.cardId;

    if (statusDot) {
      statusDot.style.background = isRequested ? '#d1a94c' : isFrozen ? '#b85050' : '#1b8a5a';
    }
    if (statusTitle) {
      statusTitle.textContent = isRequested
        ? `${brandLabel(card.brand).toUpperCase()} PHYSICAL · PENDING DISPATCH`
        : isFrozen
          ? `${brandLabel(card.brand).toUpperCase()} ${type.toUpperCase()} · FROZEN`
          : `${brandLabel(card.brand).toUpperCase()} ${type.toUpperCase()} · ACTIVE`;
    }
    if (statusSub) {
      statusSub.textContent = isRequested
        ? `Delivery to: ${card.deliveryAddress || 'Saved address'}`
        : `Currency: ${card.currency} · Tap card to flip`;
    }
    if (statusPill) {
      statusPill.textContent = isRequested ? 'PENDING' : isFrozen ? 'FROZEN' : 'ACTIVE';
    }
    if (actionTitle) actionTitle.textContent = `${brandLabel(card.brand)} ${isVirtual ? 'Virtual' : 'Physical'} Card Controls`;
    if (actionDesc) {
      actionDesc.textContent = isRequested
        ? 'Your physical card request is logged. Once you receive the card, link its PAN to activate controls.'
        : 'Reveal card details, freeze or unfreeze anytime, update card PIN, and view transactions.';
    }

    if (manageGrid) manageGrid.hidden = isRequested;
    if (freezeBtn) {
      freezeBtn.classList.toggle('is-frozen', isFrozen);
      const freezeLabel = $('unityCardFreezeLabel');
      if (freezeLabel) freezeLabel.textContent = isFrozen ? 'Unfreeze' : 'Freeze';
      else freezeBtn.textContent = isFrozen ? 'Unfreeze Card' : 'Freeze Card';
    }
    if (requestBtn) requestBtn.hidden = false;
    if (requestLabel) {
      requestLabel.textContent = isRequested
        ? 'Link Issued Physical Card PAN'
        : isVirtual
          ? 'Issue Another Virtual Card'
          : 'Order / Link Another Physical Card';
    }
  }

  function render() {
    const isVirtual = state.tab === 'virtual';
    const vEl = $('unityVirtualCard');
    const pEl = $('unityPhysicalCard');
    const vTab = $('virtualCardTab');
    const pTab = $('physicalCardTab');

    if (vEl && pEl) {
      vEl.hidden = !isVirtual;
      pEl.hidden = isVirtual;
      vEl.classList.remove('is-flipped');
      pEl.classList.remove('is-flipped');
    }
    if (vTab && pTab) {
      vTab.classList.toggle('active', isVirtual);
      pTab.classList.toggle('active', !isVirtual);
      vTab.setAttribute('aria-selected', String(isVirtual));
      pTab.setAttribute('aria-selected', String(!isVirtual));
    }

    updateCardFace('virtual', activeCard('virtual'));
    updateCardFace('physical', activeCard('physical'));
    renderSwitcherCount();
    renderCardSelector(state.tab);
    renderStatusAndActions();
  }

  async function callCardsApi(payload) {
    if (!window.unitySubUser || !window.unitySubApi) {
      throw new Error('Sign in to your UNITYSUB account first.');
    }
    return window.unitySubApi('/api/strowallet-cards', payload);
  }

  window.refreshUnitySubCards = async function () {
    if (!window.unitySubUser || !window.unitySubApi) return;
    state.loading = true;
    render();
    try {
      const data = await callCardsApi({ action: 'list' });
      state.enrolled = Boolean(data.enrolled);
      state.provider = data.provider === 'white' ? 'white' : 'black';
      state.cards = Array.isArray(data.cards) ? data.cards : [];
      state.loaded = true;
    } catch (err) {
      const statusSub = $('unityCardStatusSub');
      if (statusSub) statusSub.textContent = err instanceof Error ? err.message : 'Unable to load cards right now.';
    } finally {
      state.loading = false;
      render();
    }
  };

  window.selectUnityCard = function (type) {
    state.tab = type === 'physical' ? 'physical' : 'virtual';
    const historyBox = $('unityCardHistoryWrap');
    if (historyBox) historyBox.hidden = true;
    render();
  };

  window.openCardsPage = function () {
    const subpage = $('settingsSubpage');
    if (subpage) subpage.classList.remove('active');
    if (typeof window.go === 'function') window.go('cards');
  };

  window.openReferralPage = window.openCardsPage;

  function ensureCardModal() {
    let overlay = $('unityStroCardModalOverlay');
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.id = 'unityStroCardModalOverlay';
    overlay.className = 'modal-backdrop';
    overlay.style.zIndex = '10050';
    overlay.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="uscModalTitle" style="max-height:90dvh;overflow:auto">
        <button aria-label="Close" class="close" type="button" id="uscModalClose">×</button>
        <h3 id="uscModalTitle">UNITYSUB Card</h3>
        <p id="uscModalDesc" style="margin-bottom:12px"></p>
        <div id="uscModalBody"></div>
      </div>`;
    document.body.append(overlay);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeCardModal();
    });
    $('uscModalClose')?.addEventListener('click', closeCardModal);
    return overlay;
  }

  function closeCardModal() {
    const overlay = $('unityStroCardModalOverlay');
    if (overlay) overlay.classList.remove('show');
  }

  function openCardModal(title, desc, builder) {
    const overlay = ensureCardModal();
    const t = $('uscModalTitle');
    const d = $('uscModalDesc');
    const b = $('uscModalBody');
    if (t) t.textContent = title;
    if (d) d.textContent = desc;
    if (b) {
      b.replaceChildren();
      builder(b);
    }
    overlay.classList.add('show');
  }

  function field(labelText, inputEl) {
    const wrap = document.createElement('div');
    wrap.style.marginBottom = '12px';
    const label = document.createElement('label');
    label.className = 'field-label';
    label.textContent = labelText;
    label.style.marginBottom = '6px';
    wrap.append(label, inputEl);
    return wrap;
  }

  function makeInput(attrs) {
    const el = document.createElement(attrs.tag || 'input');
    el.className = 'field';
    el.style.marginBottom = '0';
    Object.entries(attrs).forEach(([k, v]) => {
      if (k !== 'tag' && v !== undefined) el.setAttribute(k, String(v));
    });
    return el;
  }

  function openEnrollModal(onEnrolled) {
    const p = window.unitySubProfile || {};
    const parts = String(p.displayName || '').trim().split(/\s+/).filter(Boolean);
    const firstDefault = parts[0] || '';
    const lastDefault = parts.slice(1).join(' ') || '';

    openCardModal(
      'Activate StroWallet Cards',
      'StroWallet requires a one-time cardholder KYC profile before issuing virtual or physical Naira cards.',
      (body) => {
        const form = document.createElement('form');
        const firstInput = makeInput({ type: 'text', required: true, value: firstDefault, placeholder: 'First name' });
        const lastInput = makeInput({ type: 'text', required: true, value: lastDefault, placeholder: 'Last name' });
        const phoneInput = makeInput({ type: 'tel', required: true, value: p.phoneNumber || '', placeholder: '08012345678' });
        const ninInput = makeInput({ type: 'text', inputmode: 'numeric', maxlength: 11, required: true, placeholder: '11-digit NIN' });
        const dobInput = makeInput({ type: 'date', required: true, value: p.dateOfBirth || '' });
        const line1Input = makeInput({ type: 'text', required: true, value: p.address || '', placeholder: 'House number and street' });
        const cityInput = makeInput({ type: 'text', required: true, placeholder: 'City / LGA' });
        const stateInput = makeInput({ type: 'text', required: true, value: p.state || '', placeholder: 'e.g. Lagos or Kano' });

        const provSelect = document.createElement('select');
        provSelect.className = 'field';
        provSelect.style.marginBottom = '0';
        provSelect.innerHTML = '<option value="black">Standard (Black scheme)</option><option value="white">White scheme</option>';

        const errEl = document.createElement('p');
        errEl.style.color = '#a64242';
        errEl.style.fontSize = '12px';
        errEl.style.margin = '8px 0 0';

        const btn = document.createElement('button');
        btn.type = 'submit';
        btn.className = 'primary';
        btn.style.marginTop = '14px';
        btn.textContent = 'Verify & Continue';

        form.append(
          field('First name', firstInput),
          field('Last name', lastInput),
          field('Phone number', phoneInput),
          field('NIN (sent securely to StroWallet only)', ninInput),
          field('Date of birth', dobInput),
          field('Street address', line1Input),
          field('City', cityInput),
          field('State', stateInput),
          field('Card programme', provSelect),
          errEl,
          btn,
        );

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          if (state.busy) return;
          state.busy = true;
          btn.disabled = true;
          btn.textContent = 'Verifying with StroWallet…';
          errEl.textContent = '';
          try {
            const res = await callCardsApi({
              action: 'enroll',
              firstname: firstInput.value.trim(),
              lastname: lastInput.value.trim(),
              phone: phoneInput.value.trim(),
              nin: ninInput.value.trim(),
              dob: dobInput.value.trim(),
              line1: line1Input.value.trim(),
              city: cityInput.value.trim(),
              state: stateInput.value.trim(),
              provider: provSelect.value === 'white' ? 'white' : 'black',
            });
            state.enrolled = true;
            state.provider = res.provider === 'white' ? 'white' : 'black';
            toast('StroWallet card profile verified.');
            closeCardModal();
            if (onEnrolled) onEnrolled();
            else render();
          } catch (err) {
            errEl.textContent = err instanceof Error ? err.message : 'Verification failed.';
          } finally {
            state.busy = false;
            btn.disabled = false;
            btn.textContent = 'Verify & Continue';
          }
        });
        body.append(form);
      },
    );
  }

  function openIssueCardModal(type = state.tab) {
    if (!window.unitySubUser) {
      toast('Sign in first.');
      return;
    }
    if (!state.enrolled) {
      openEnrollModal(() => openIssueCardModal(type));
      return;
    }

    const isPhysical = type === 'physical';
    const p = window.unitySubProfile || {};

    openCardModal(
      isPhysical ? 'Physical Naira Card' : 'Create Virtual Naira Card',
      isPhysical
        ? 'Order a physical Verve/UnityCard ATM card for delivery, or enter a physical card PAN to link it right away.'
        : 'Issue an instant StroWallet Naira virtual card for online shopping and subscriptions.',
      (body) => {
        const form = document.createElement('form');

        const brandSelect = document.createElement('select');
        brandSelect.className = 'field';
        brandSelect.style.marginBottom = '0';
        brandSelect.innerHTML = '<option value="Verve">Verve (NGN)</option><option value="AfriGo">UnityCard (NGN)</option>';

        const provSelect = document.createElement('select');
        provSelect.className = 'field';
        provSelect.style.marginBottom = '0';
        provSelect.innerHTML = `<option value="black" ${state.provider === 'black' ? 'selected' : ''}>Black programme</option><option value="white" ${state.provider === 'white' ? 'selected' : ''}>White programme</option>`;

        let modeSelect = null;
        let panInput = null;
        let addrInput = null;
        let panWrap = null;
        let addrWrap = null;

        const current = activeCard(type);
        const pendingCard = isPhysical && current && !current.cardId ? current : null;

        if (isPhysical) {
          modeSelect = document.createElement('select');
          modeSelect.className = 'field';
          modeSelect.style.marginBottom = '0';
          modeSelect.innerHTML = '<option value="order">Request physical card delivery</option><option value="link">Link physical card PAN I already have</option>';

          panInput = makeInput({ type: 'text', inputmode: 'numeric', maxlength: 19, placeholder: 'Enter 16–19 digit card PAN' });
          addrInput = makeInput({
            tag: 'textarea',
            rows: 3,
            placeholder: 'House number, street, city and state for card delivery',
          });
          addrInput.value = [p.address, p.state].filter(Boolean).join(', ');

          panWrap = field('Physical Card PAN', panInput);
          addrWrap = field('Delivery address', addrInput);

          const syncMode = () => {
            const linking = modeSelect.value === 'link';
            panWrap.hidden = !linking;
            addrWrap.hidden = linking;
          };
          if (pendingCard) modeSelect.value = 'link';
          syncMode();
          modeSelect.addEventListener('change', syncMode);
        }

        const pinInput = makeInput({
          type: 'password',
          inputmode: 'numeric',
          maxlength: 4,
          required: true,
          placeholder: '4-digit UNITYSUB Payment PIN',
          autocomplete: 'off',
        });

        const errEl = document.createElement('p');
        errEl.style.color = '#a64242';
        errEl.style.fontSize = '12px';
        errEl.style.margin = '8px 0 0';

        const btn = document.createElement('button');
        btn.type = 'submit';
        btn.className = 'primary';
        btn.style.marginTop = '14px';
        btn.textContent = isPhysical ? 'Submit Physical Card Request' : 'Create Virtual Card';

        form.append(field('Card network', brandSelect), field('Card programme', provSelect));
        if (isPhysical) form.append(field('Setup option', modeSelect), panWrap, addrWrap);
        form.append(field('Confirm with UNITYSUB Payment PIN', pinInput), errEl, btn);

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          if (state.busy) return;
          const pin = pinInput.value.trim();
          if (!/^\d{4}$/.test(pin)) {
            errEl.textContent = 'Enter your 4-digit UNITYSUB Payment PIN.';
            return;
          }
          const linking = isPhysical && modeSelect?.value === 'link';
          const payload = {
            action: 'create',
            type,
            brand: brandSelect.value === 'AfriGo' ? 'AfriGo' : 'Verve',
            provider: provSelect.value === 'white' ? 'white' : 'black',
            pin,
          };
          if (isPhysical) {
            if (linking) {
              const pan = panInput.value.replace(/\D/g, '');
              if (pan.length < 12) {
                errEl.textContent = 'Enter a valid physical card PAN.';
                return;
              }
              payload.number = pan;
              if (pendingCard) payload.pendingOrderId = pendingCard.id;
            } else {
              const addr = addrInput.value.trim();
              if (addr.length < 8) {
                errEl.textContent = 'Enter your full delivery address.';
                return;
              }
              payload.deliveryAddress = addr;
            }
          }

          state.busy = true;
          btn.disabled = true;
          btn.textContent = 'Processing with StroWallet…';
          errEl.textContent = '';
          try {
            const res = await callCardsApi(payload);
            if (res.card) {
              state.cards = [res.card, ...state.cards.filter((c) => c.id !== res.card.id)];
              state.selectedId[type] = res.card.id;
            }
            closeCardModal();
            toast(res.message || 'Card updated.');
            render();
          } catch (err) {
            errEl.textContent = err instanceof Error ? err.message : 'Card request failed.';
          } finally {
            state.busy = false;
            btn.disabled = false;
            btn.textContent = isPhysical ? 'Submit Physical Card Request' : 'Create Virtual Card';
          }
        });
        body.append(form);
      },
    );
  }

  window.requestUnityCard = function () {
    openIssueCardModal(state.tab);
  };

  window.viewUnityCardDetails = async function () {
    const card = activeCard(state.tab);
    if (!card || !card.cardId) {
      toast('Issue or link an active card first.');
      return;
    }
    if (state.busy) return;
    state.busy = true;
    toast('Fetching live card details from StroWallet…');
    try {
      const res = await callCardsApi({ action: 'view', id: card.id });
      const d = res.detail || {};
      if (res.card) {
        state.cards = state.cards.map((c) => (c.id === card.id ? res.card : c));
        render();
      }
      openCardModal(
        `${card.brand} ${card.type === 'physical' ? 'Physical' : 'Virtual'} Card Details`,
        'Card number and CVV are served securely by StroWallet.',
        (body) => {
          const list = document.createElement('div');
          list.style.display = 'grid';
          list.style.gap = '10px';
          const addRow = (k, v) => {
            const row = document.createElement('div');
            row.style.display = 'flex';
            row.style.justifyContent = 'space-between';
            row.style.padding = '8px 0';
            row.style.borderBottom = '1px solid #edf1ef';
            const left = document.createElement('span');
            left.style.color = '#81918d';
            left.style.fontSize = '12px';
            left.textContent = k;
            const right = document.createElement('strong');
            right.style.fontSize = '12px';
            right.textContent = v || '—';
            row.append(left, right);
            list.append(row);
          };
          addRow('Cardholder', d.customerName || card.cardholderName);
          addRow('Masked PAN', card.maskedPan);
          addRow('Brand', d.cardBrand || card.brand);
          addRow('Expiry', d.expiryMonth && d.expiryYear ? `${d.expiryMonth}/${d.expiryYear}` : '—');
          addRow('Status', String(d.status || card.status).toUpperCase());

          body.append(list);

          const safeHttpUrl = (raw) => {
            try {
              const u = new URL(String(raw || ''));
              return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
            } catch {
              return '';
            }
          };
          const cardNumberHref = safeHttpUrl(d.cardNumberUrl);
          const cvvHref = safeHttpUrl(d.cvvUrl);

          if (cardNumberHref || cvvHref) {
            const links = document.createElement('div');
            links.style.display = 'grid';
            links.style.gap = '8px';
            links.style.marginTop = '14px';
            if (cardNumberHref) {
              const a = document.createElement('a');
              a.href = cardNumberHref;
              a.target = '_blank';
              a.rel = 'noopener noreferrer';
              a.className = 'primary';
              a.style.textAlign = 'center';
              a.style.textDecoration = 'none';
              a.textContent = 'View Secure Card Number';
              links.append(a);
            }
            if (cvvHref) {
              const a = document.createElement('a');
              a.href = cvvHref;
              a.target = '_blank';
              a.rel = 'noopener noreferrer';
              a.className = 'secondary';
              a.style.textAlign = 'center';
              a.style.textDecoration = 'none';
              a.textContent = 'View Secure CVV';
              links.append(a);
            }
            body.append(links);
          }
        },
      );
    } catch (err) {
      showMsg('Card Details', err instanceof Error ? err.message : 'Unable to retrieve card details.');
    } finally {
      state.busy = false;
    }
  };

  window.toggleUnityCardFreeze = async function () {
    const card = activeCard(state.tab);
    if (!card || !card.cardId) {
      toast('Issue or link an active card first.');
      return;
    }
    if (state.busy) return;
    const isFrozen = String(card.status).toLowerCase() === 'inactive' || String(card.status).toLowerCase() === 'frozen';
    const nextActive = isFrozen;
    state.busy = true;
    try {
      const res = await callCardsApi({ action: 'toggle-status', id: card.id, active: nextActive });
      state.cards = state.cards.map((c) => (c.id === card.id ? { ...c, status: res.status } : c));
      toast(res.message || (nextActive ? 'Card unfrozen.' : 'Card frozen.'));
      render();
    } catch (err) {
      showMsg('Card Status', err instanceof Error ? err.message : 'Could not update card status.');
    } finally {
      state.busy = false;
    }
  };

  window.openUnityCardPinModal = function () {
    const card = activeCard(state.tab);
    if (!card || !card.cardId) {
      toast('Issue or link an active card first.');
      return;
    }
    openCardModal('Card PIN', `Update or reset the 4-digit PIN for your ${card.brand} card.`, (body) => {
      const form = document.createElement('form');
      const modeSelect = document.createElement('select');
      modeSelect.className = 'field';
      modeSelect.style.marginBottom = '0';
      modeSelect.innerHTML = '<option value="change">Change existing card PIN</option><option value="reset">Reset card PIN</option>';

      const oldPinInput = makeInput({ type: 'password', inputmode: 'numeric', maxlength: 4, placeholder: 'Current 4-digit card PIN' });
      const newPinInput = makeInput({ type: 'password', inputmode: 'numeric', maxlength: 4, required: true, placeholder: 'New 4-digit card PIN' });
      const cvvInput = makeInput({ type: 'password', inputmode: 'numeric', maxlength: 4, placeholder: 'Card CVV (for white scheme)' });
      const payPinInput = makeInput({ type: 'password', inputmode: 'numeric', maxlength: 4, required: true, placeholder: 'UNITYSUB 4-digit Payment PIN' });

      const oldWrap = field('Current card PIN', oldPinInput);
      const cvvWrap = field('Card CVV (required for white scheme reset)', cvvInput);
      cvvWrap.hidden = true;

      modeSelect.addEventListener('change', () => {
        const isReset = modeSelect.value === 'reset';
        oldWrap.hidden = isReset;
        cvvWrap.hidden = !(isReset && card.provider === 'white');
      });

      const errEl = document.createElement('p');
      errEl.style.color = '#a64242';
      errEl.style.fontSize = '12px';
      errEl.style.margin = '8px 0 0';

      const btn = document.createElement('button');
      btn.type = 'submit';
      btn.className = 'primary';
      btn.style.marginTop = '14px';
      btn.textContent = 'Update Card PIN';

      form.append(field('Action', modeSelect), oldWrap, field('New card PIN', newPinInput), cvvWrap, field('Confirm with UNITYSUB Payment PIN', payPinInput), errEl, btn);

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (state.busy) return;
        state.busy = true;
        btn.disabled = true;
        btn.textContent = 'Updating PIN…';
        errEl.textContent = '';
        try {
          const mode = modeSelect.value === 'reset' ? 'reset' : 'change';
          const res = await callCardsApi({
            action: 'set-pin',
            id: card.id,
            mode,
            oldPin: mode === 'change' ? oldPinInput.value.trim() : undefined,
            newPin: newPinInput.value.trim(),
            cvv: mode === 'reset' && card.provider === 'white' ? cvvInput.value.trim() : undefined,
            paymentPin: payPinInput.value.trim(),
          });
          closeCardModal();
          toast(res.message || 'Card PIN updated.');
        } catch (err) {
          errEl.textContent = err instanceof Error ? err.message : 'Could not update card PIN.';
        } finally {
          state.busy = false;
          btn.disabled = false;
          btn.textContent = 'Update Card PIN';
        }
      });
      body.append(form);
    });
  };

  window.loadUnityCardHistory = async function () {
    const card = activeCard(state.tab);
    const wrap = $('unityCardHistoryWrap');
    const list = $('unityCardHistoryList');
    if (!card || !card.cardId || !wrap || !list) {
      toast('Issue or link an active card first.');
      return;
    }
    wrap.hidden = false;
    list.replaceChildren();
    const loadingDiv = document.createElement('div');
    loadingDiv.className = 'empty';
    loadingDiv.textContent = 'Loading card transactions…';
    list.append(loadingDiv);

    try {
      const res = await callCardsApi({ action: 'history', id: card.id });
      const items = Array.isArray(res.transactions) ? res.transactions : [];
      list.replaceChildren();
      if (!items.length) {
        const empty = document.createElement('div');
        empty.className = 'empty';
        empty.textContent = 'No card transactions yet.';
        list.append(empty);
        return;
      }
      items.slice(0, 20).forEach((item) => {
        const row = document.createElement('div');
        row.className = 'tx';
        const icon = document.createElement('div');
        icon.className = 'tx-icon';
        icon.textContent = 'CR';
        const info = document.createElement('div');
        info.className = 'tx-info';
        const title = document.createElement('strong');
        title.textContent = String(item.description || item.narration || item.merchant || 'Card transaction');
        const sub = document.createElement('small');
        sub.textContent = String(item.createdAt || item.date || item.status || '');
        info.append(title, sub);
        const amt = document.createElement('div');
        amt.className = 'tx-amount';
        const rawAmt = Number(item.amount ?? item.transactionAmount ?? 0);
        amt.textContent = Number.isFinite(rawAmt) ? `₦${rawAmt.toLocaleString('en-NG')}` : '—';
        row.append(icon, info, amt);
        list.append(row);
      });
    } catch (err) {
      list.replaceChildren();
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = err instanceof Error ? err.message : 'Unable to fetch card history.';
      list.append(empty);
    }
  };

  document.addEventListener('unitysub-profile-ready', () => {
    void window.refreshUnitySubCards();
  });

  document.addEventListener('unitysub-signed-out', () => {
    state = { tab: 'virtual', enrolled: false, provider: 'black', cards: [], selectedId: { virtual: '', physical: '' }, loading: false, busy: false, loaded: false };
    render();
  });

  const cardsPage = $('cardsPage');
  if (cardsPage) {
    new MutationObserver(() => {
      if (cardsPage.classList.contains('active') && window.unitySubUser && !state.loaded && !state.loading) {
        void window.refreshUnitySubCards();
      }
    }).observe(cardsPage, { attributes: true, attributeFilter: ['class'] });
  }

  render();
})();
