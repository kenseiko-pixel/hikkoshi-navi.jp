const form = document.querySelector('#consultation-form');
const trackingKeys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
  'gad_source', 'gad_campaignid', 'gclid', 'gbraid', 'wbraid', 'yclid', 'msclkid'];
const query = new URLSearchParams(location.search);
const tracking = {};
const trackingStorageKey = 'au-denki:attribution';
const completionKeyPrefix = 'au-denki:completion:';
const completionLifetime = 5 * 60 * 1000;

function openCompletionPage(url, event) {
  try {
    sessionStorage.setItem(completionKeyPrefix + event, String(Date.now()));
  } catch {
    // Storage restrictions must not interrupt a completed request.
  }
  location.assign(url);
}

const completedEvent = document.body.dataset.completionEvent;
if (completedEvent) {
  const key = completionKeyPrefix + completedEvent;
  try {
    const completedAt = Number(sessionStorage.getItem(key));
    if (completedAt > 0) {
      sessionStorage.removeItem(key);
      const elapsed = Date.now() - completedAt;
      if (elapsed >= 0 && elapsed <= completionLifetime) {
        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push({ event: completedEvent, lp_name: 'au-denki-moving-entry' });
      }
    }
  } catch {
    // The confirmation page remains available without tracking storage.
  }
}
try {
  Object.assign(tracking, JSON.parse(sessionStorage.getItem(trackingStorageKey) || '{}'));
} catch {
  // Continue with the current page's parameters if storage is unavailable.
}
for (const key of trackingKeys) {
  if (query.has(key)) tracking[key] = query.get(key).slice(0, 500);
}
try {
  sessionStorage.setItem(trackingStorageKey, JSON.stringify(tracking));
} catch {
  // Tracking storage is optional for a consultation.
}

function validatePhone(phone) {
  const digits = phone.value.replace(/[ ()-]/g, '');
  phone.setCustomValidity(digits === '' || /^0[0-9]{9,10}$/.test(digits)
    ? '' : '電話番号を半角数字で入力してください。');
}

async function sendRequest(target) {
  const payload = new FormData(target);
  for (const key of trackingKeys) {
    if (typeof tracking[key] === 'string') payload.set(key, tracking[key]);
  }
  const response = await fetch(target.action, { method: 'POST', body: payload, headers: { Accept: 'application/json' } });
  const data = await response.json();
  return response.ok && data.ok === true
    ? '' : data.message || '送信できませんでした。時間をおいて再度お試しください。';
}

const areaForm = document.querySelector('#area-form');
if (areaForm) {
  const { postal, address, name, tel } = areaForm.elements;
  const addressStep = document.querySelector('#area-address-step');
  const contactStep = document.querySelector('#area-contact-step');
  const addressIndicator = document.querySelector('[data-area-step="1"]');
  const contactIndicator = document.querySelector('[data-area-step="2"]');
  const postalStatus = document.querySelector('#area-postal-status');
  const back = document.querySelector('#area-back');
  const submit = document.querySelector('#area-submit');
  const error = document.querySelector('#area-error');
  let lookupRevision = 0;
  let suggestedAddress = '';

  function showContactStep(showContact) {
    addressStep.hidden = showContact;
    contactStep.hidden = !showContact;
    (showContact ? addressIndicator : contactIndicator).removeAttribute('aria-current');
    (showContact ? contactIndicator : addressIndicator).setAttribute('aria-current', 'step');
    submit.disabled = !showContact;
    error.textContent = '';
    (showContact ? name : postal).focus();
  }

  function addressIsValid() {
    address.setCustomValidity(address.value.trim() ? '' : '利用予定住所を入力してください。');
    return postal.checkValidity() && address.checkValidity();
  }

  function advance() {
    if (addressIsValid()) showContactStep(true);
    else if (postal.reportValidity()) address.reportValidity();
  }

  address.addEventListener('input', () => {
    lookupRevision++;
    postalStatus.textContent = '';
    address.setCustomValidity('');
  });
  postal.addEventListener('input', async () => {
    const revision = ++lookupRevision;
    const code = postal.value.normalize('NFKC').replace(/[^0-9]/g, '').slice(0, 7);
    postal.value = code.length > 3 ? code.slice(0, 3) + '-' + code.slice(3) : code;
    if (suggestedAddress && address.value === suggestedAddress) address.value = '';
    suggestedAddress = '';
    postalStatus.textContent = '';
    if (code.length !== 7 || address.value.trim()) return;
    postalStatus.textContent = '住所を検索しています…';
    try {
      const response = await fetch('https://zipcloud.ibsnet.co.jp/api/search?zipcode=' + code);
      if (!response.ok) throw new Error('Postal lookup failed');
      const data = await response.json();
      if (revision !== lookupRevision) return;
      if (!data.results?.length) throw new Error('Postal address missing');
      const result = data.results[0];
      suggestedAddress = result.address1 + result.address2 + result.address3;
      address.value = suggestedAddress;
      address.setCustomValidity('');
      postalStatus.textContent = '住所を自動入力しました。番地・建物名を追記してください。';
    } catch {
      if (revision === lookupRevision) postalStatus.textContent = '住所を手入力してください。';
    }
  });

  document.querySelector('#area-next').addEventListener('click', advance);
  addressStep.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing && event.target.tagName === 'INPUT') {
      event.preventDefault();
      advance();
    }
  });
  back.addEventListener('click', () => showContactStep(false));
  tel.addEventListener('input', () => tel.setCustomValidity(''));
  areaForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (contactStep.hidden || submit.disabled) return;
    if (!addressIsValid()) {
      showContactStep(false);
      if (postal.reportValidity()) address.reportValidity();
      return;
    }
    name.setCustomValidity(name.value.trim() ? '' : 'お名前を入力してください。');
    validatePhone(tel);
    if (!areaForm.reportValidity()) return;
    error.textContent = '';
    submit.disabled = back.disabled = true;
    const label = submit.textContent;
    submit.textContent = '送信中…';
    let sent = false;
    try {
      const message = await sendRequest(areaForm);
      if (message) {
        error.textContent = message;
      } else {
        openCompletionPage('area-thanks.html', 'au_denki_area_check_complete');
        sent = true;
      }
    } catch {
      error.textContent = '送信を確認できませんでした。時間をおいて再度お試しください。';
    } finally {
      if (!sent) {
        submit.disabled = back.disabled = false;
        submit.textContent = label;
      }
    }
  });
}

if (form) {
  const inputPanel = document.querySelector('#input-panel');
  const reviewPanel = document.querySelector('#review-panel');
  const reviewTitle = document.querySelector('#review-title');
  const nextButton = document.querySelector('#review-next');
  const backButton = document.querySelector('#review-back');
  const submitButton = document.querySelector('#submit-request');
  const error = document.querySelector('#form-error');
  const procedure = form.elements.procedure;
  const phone = form.elements.tel;
  const requestedProcedure = query.get('procedure');
  const progressInput = document.querySelector('#progress-input');
  const progressReview = document.querySelector('#progress-review');

  if (Array.from(procedure.options).some(option => option.value === requestedProcedure)) {
    procedure.value = requestedProcedure;
  }
  form.elements.internet.checked = query.get('internet') === '1';

  function showReview() {
    error.textContent = '';
    validatePhone(phone);
    if (!form.reportValidity()) return;

    for (const cell of reviewPanel.querySelectorAll('[data-review]')) {
      const name = cell.dataset.review;
      let value = form.elements[name].value;
      if (name === 'procedure') value = procedure.selectedOptions[0].textContent;
      if (name === 'internet') value = form.elements.internet.checked ? '希望する' : '希望しない';
      cell.textContent = value || '未指定';
    }
    inputPanel.hidden = true;
    reviewPanel.hidden = false;
    progressInput.removeAttribute('aria-current');
    progressReview.setAttribute('aria-current', 'step');
    submitButton.disabled = false;
    reviewTitle.focus();
  }

  phone.addEventListener('input', () => phone.setCustomValidity(''));
  nextButton.addEventListener('click', showReview);
  backButton.addEventListener('click', () => {
    reviewPanel.hidden = true;
    inputPanel.hidden = false;
    progressReview.removeAttribute('aria-current');
    progressInput.setAttribute('aria-current', 'step');
    submitButton.disabled = true;
    error.textContent = '';
    nextButton.focus();
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (reviewPanel.hidden) {
      showReview();
      return;
    }
    if (submitButton.disabled) return;
    error.textContent = '';
    submitButton.disabled = backButton.disabled = true;
    submitButton.textContent = '送信中…';
    try {
      const message = await sendRequest(form);
      if (message) {
        error.textContent = message;
        return;
      }
      openCompletionPage('../thanks.html', 'au_denki_application_complete');
    } catch {
      error.textContent = '送信を確認できませんでした。入力内容をご確認のうえ、再度お試しください。';
    } finally {
      submitButton.disabled = backButton.disabled = false;
      submitButton.textContent = '相談を送信する';
    }
  });
}

const callback = document.querySelector('#callback');
const dialog = document.querySelector('#callback-dialog');
const callbackForm = document.querySelector('#callback-form');

if (callback && dialog && callbackForm) {
  const callbackPhone = callbackForm.elements.tel;
  const callbackSubmit = callbackForm.querySelector('button[type="submit"]');
  const callbackError = document.querySelector('#callback-error');

  if (typeof dialog.showModal === 'function') {
    dialog.append(callback);
    for (const trigger of document.querySelectorAll('[data-callback]')) {
      trigger.setAttribute('aria-haspopup', 'dialog');
      trigger.setAttribute('aria-controls', dialog.id);
      trigger.addEventListener('click', event => {
        event.preventDefault();
        if (!dialog.open) dialog.showModal();
      });
    }
    document.querySelector('#callback-close').addEventListener('click', () => dialog.close());
    if (location.hash === '#callback') dialog.showModal();
  }

  callbackPhone.addEventListener('input', () => callbackPhone.setCustomValidity(''));
  callbackForm.addEventListener('submit', async event => {
    event.preventDefault();
    validatePhone(callbackPhone);
    if (callbackSubmit.disabled || !callbackForm.reportValidity()) return;
    callbackError.textContent = '';
    callbackSubmit.disabled = true;
    try {
      const message = await sendRequest(callbackForm);
      if (message) callbackError.textContent = message;
      else openCompletionPage('callback-thanks.html', 'au_denki_callback_complete');
    } catch {
      callbackError.textContent = '送信を確認できませんでした。時間をおいて再度お試しください。';
    } finally {
      callbackSubmit.disabled = false;
    }
  });
}

const sticky = document.querySelector('#sticky-cta');
if (sticky && areaForm) {
  const viewport = window.visualViewport;
  const viewportAnchor = document.createElement('div');
  viewportAnchor.className = 'sticky-viewport-anchor';
  viewportAnchor.setAttribute('aria-hidden', 'true');
  document.body.append(viewportAnchor);
  const pageActions = ['#final-cta', '.footer'].map(selector => document.querySelector(selector)).filter(Boolean);
  let frame = 0;
  let settleUntil = 0;
  let previousInset = -1;

  function updateSticky() {
    const visibleTop = viewport?.offsetTop ?? 0;
    const visibleBottom = visibleTop + (viewport?.height ?? window.innerHeight);
    const pageActionVisible = pageActions.some(section => {
      const bounds = section.getBoundingClientRect();
      return bounds.top < visibleBottom && bounds.bottom > visibleTop;
    });
    const overForm = areaForm.getBoundingClientRect().bottom <= visibleTop;
    const editing = document.activeElement?.matches('input, select, textarea') ?? false;
    const inset = viewport?.scale === 1
      ? Math.ceil(Math.max(0, viewportAnchor.getBoundingClientRect().bottom - visibleBottom)) : 0;
    sticky.hidden = !overForm || editing || Boolean(dialog?.open) || pageActionVisible;
    if (inset !== previousInset) {
      sticky.style.setProperty('--sticky-viewport-inset', inset + 'px');
      previousInset = inset;
    }
  }

  function tick(timestamp) {
    frame = 0;
    updateSticky();
    if (timestamp < settleUntil) frame = window.requestAnimationFrame(tick);
  }

  function scheduleUpdate() {
    // The visible viewport can keep moving briefly after mobile browser bars change.
    settleUntil = performance.now() + 300;
    if (!frame) frame = window.requestAnimationFrame(tick);
  }

  for (const event of ['scroll', 'resize', 'pageshow', 'orientationchange']) {
    window.addEventListener(event, scheduleUpdate, { passive: true });
  }
  viewport?.addEventListener('resize', scheduleUpdate, { passive: true });
  viewport?.addEventListener('scroll', scheduleUpdate, { passive: true });
  document.addEventListener('focusin', scheduleUpdate);
  document.addEventListener('focusout', scheduleUpdate);
  dialog?.addEventListener('close', scheduleUpdate);
  for (const trigger of document.querySelectorAll('[data-callback]')) {
    trigger.addEventListener('click', scheduleUpdate);
  }
  updateSticky();
}
