(() => {
  const KEY = 'subify-nepal-request-list-v1';
  const safe = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const read = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Array.isArray(saved) ? saved.filter(item => item && typeof item.key === 'string' && Number.isInteger(Number(item.quantity)) && Number(item.quantity) > 0 && Number(item.quantity) <= 10 && (item.productId && item.planId || item.legacyId && item.plan)).slice(0, 12) : [];
    } catch { return []; }
  };
  let items = read();
  let opener = null;
  const drawerMarkup = `<div class="overlay request-overlay" hidden></div><aside class="cart-drawer request-drawer" aria-label="Order request list" aria-hidden="true" inert><div class="drawer-header"><div><p class="eyebrow">YOUR REQUEST</p><h2>Order list <span class="drawer-count">(0)</span></h2></div><button class="drawer-close" type="button" aria-label="Close order list">×</button></div><div class="cart-items request-items" aria-live="polite"></div><div class="cart-empty request-empty"><span>✳</span><p>Choose a product or plan to start.</p><button class="continue-shopping" type="button">Browse products <span>↗</span></button></div><div class="cart-summary request-summary" hidden><p class="request-summary-copy">No payment is collected here. We’ll confirm availability, the final price and any discount by message.</p><button class="button button-dark checkout-button request-continue" type="button">Continue to request form <span>↗</span></button></div></aside><div class="toast request-toast" role="status" aria-live="polite"></div>`;
  document.body.insertAdjacentHTML('beforeend', drawerMarkup);
  const $ = selector => document.querySelector(selector);
  const count = () => items.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(items)); } catch {}
    render();
  }
  function render() {
    document.querySelectorAll('.cart-count').forEach(node => { node.textContent = count(); });
    document.querySelectorAll('.drawer-count').forEach(node => { node.textContent = `(${count()})`; });
    $('.request-items').innerHTML = items.map(item => `<article class="cart-item request-cart-item" data-request-key="${safe(item.key)}"><div class="cart-thumb"><img src="https://www.google.com/s2/favicons?domain=${safe(item.domain || 'subifynepal.com')}&sz=128" alt=""></div><div><h3>${safe(item.name)}</h3><p>${safe(item.plan)}</p><div class="qty-controls"><button type="button" data-request-action="minus" aria-label="Remove one ${safe(item.name)}">−</button><span>${Number(item.quantity)}</span><button type="button" data-request-action="plus" aria-label="Add one ${safe(item.name)}">+</button><button type="button" data-request-action="remove" class="remove-item" aria-label="Remove ${safe(item.name)}">Remove</button></div></div></article>`).join('');
    $('.request-empty').hidden = items.length > 0;
    $('.request-summary').hidden = items.length === 0;
    document.querySelectorAll('.cart-trigger').forEach(node => node.setAttribute('aria-label', `Open order list, ${count()} item${count() === 1 ? '' : 's'}`));
  }
  function open() {
    opener = document.activeElement;
    $('.request-drawer').inert = false;
    $('.request-drawer').classList.add('open');
    $('.request-drawer').setAttribute('aria-hidden', 'false');
    $('.request-overlay').hidden = false;
    document.body.classList.add('no-scroll');
    requestAnimationFrame(() => { $('.request-overlay').classList.add('open'); $('.drawer-close').focus(); });
  }
  function close() {
    $('.request-drawer').inert = true;
    $('.request-drawer').classList.remove('open');
    $('.request-drawer').setAttribute('aria-hidden', 'true');
    $('.request-overlay').classList.remove('open');
    document.body.classList.remove('no-scroll');
    setTimeout(() => { $('.request-overlay').hidden = true; }, 260);
    if (opener?.isConnected) opener.focus();
  }
  function addFromButton(button) {
    const modern = button.dataset.productId && button.dataset.planId;
    const item = modern ? {
      key: `${button.dataset.productId}:${button.dataset.planId}`,
      productId: button.dataset.productId, planId: button.dataset.planId,
      name: button.dataset.productName, plan: button.dataset.planName, domain: button.dataset.domain, quantity: 1
    } : {
      key: `legacy:${button.dataset.legacyId}:${button.dataset.plan}`,
      legacyId: button.dataset.legacyId, name: button.dataset.productName,
      plan: button.dataset.plan, domain: button.dataset.domain, quantity: 1
    };
    if (!item.name || !item.plan || (!modern && !item.legacyId)) return;
    const existing = items.find(entry => entry.key === item.key);
    if (existing) existing.quantity = Math.min(10, Number(existing.quantity) + 1);
    else if (items.length < 12) items.push(item);
    else { const toast = $('.request-toast'); toast.textContent = 'The order list can hold up to 12 different products.'; toast.classList.add('show'); setTimeout(() => toast.classList.remove('show'), 2400); return; }
    save();
    const toast = $('.request-toast'); toast.textContent = `${item.plan} added to your order list`; toast.classList.add('show'); setTimeout(() => toast.classList.remove('show'), 2200);
    open();
  }
  document.addEventListener('click', event => {
    const addButton = event.target.closest('[data-add-request]');
    if (addButton) { event.preventDefault(); addFromButton(addButton); return; }
    if (event.target.closest('.cart-trigger')) { event.preventDefault(); open(); return; }
    if (event.target.closest('.drawer-close')) { close(); return; }
    if (event.target.closest('.request-overlay')) { close(); return; }
    if (event.target.closest('.continue-shopping')) { close(); location.assign('/index.html#shop'); return; }
    if (event.target.closest('.request-continue')) { location.assign('/order.html?basket=1'); return; }
    const action = event.target.closest('[data-request-action]');
    if (!action) return;
    const item = items.find(entry => entry.key === action.closest('[data-request-key]')?.dataset.requestKey);
    if (!item) return;
    if (action.dataset.requestAction === 'plus') item.quantity = Math.min(10, Number(item.quantity) + 1);
    if (action.dataset.requestAction === 'minus') item.quantity = Number(item.quantity) - 1;
    if (action.dataset.requestAction === 'remove' || item.quantity < 1) items = items.filter(entry => entry.key !== item.key);
    save();
  });
  window.addEventListener('storage', event => { if (event.key === KEY) { items = read(); render(); } });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && $('.request-drawer').classList.contains('open')) close();
    if ($('.request-drawer').classList.contains('open') && event.key === 'Tab') {
      const focusable = [...$('.request-drawer').querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),[tabindex]:not([tabindex="-1"])')].filter(node => node.getClientRects().length);
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
  });
  render();
})();
