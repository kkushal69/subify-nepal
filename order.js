(() => {
  const $ = selector => document.querySelector(selector);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const money = value => `रु ${Number(value || 0).toLocaleString('en-IN')}`;
  const params = new URLSearchParams(location.search);
  const REQUEST_BASKET_KEY = 'subify-nepal-request-list-v1';
  const legacyNames = { claude: 'Claude', chatgpt: 'ChatGPT', kimi: 'Kimi', perplexity: 'Perplexity', gamma: 'Gamma', higgsfield: 'Higgsfield', netflix: 'Netflix', prime: 'Prime Video', jiohotstar: 'JioHotstar', sonyliv: 'Sony LIV', zee5: 'ZEE5' };
  let catalog = window.subifyStoreSeed ? {
    ...window.subifyStoreSeed,
    products: window.subifyStoreSeed.products.map(product => ({ ...product, plans: product.plans.map(plan => {
      const listPriceNpr = Math.round(Number(plan.usd) * window.subifyStoreSeed.usdNpr);
      return { ...plan, listPriceNpr, priceNpr: listPriceNpr, discountPercent: 0 };
    }) }))
  } : { products: [] };
  let rowCount = 0;

  function availableProducts() {
    return catalog.products.filter(product => !product.restricted && product.plans?.length);
  }
  function planOptions(product, selected = '') {
    return (product?.plans || []).map(plan => `<option value="${escape(plan.id)}" ${plan.id === selected ? 'selected' : ''}>${escape(plan.name)} · ${money(plan.priceNpr)}</option>`).join('');
  }
  function priceNote(plan) {
    if (!plan) return 'Choose an available plan';
    const discount = Number(plan.discountPercent || 0);
    const original = discount > 0 ? ` · ${discount}% discount included` : '';
    return `${money(plan.priceNpr)} reference${original} · final price confirmed by message`;
  }
  function addCatalogRow(productId = '', planId = '', quantity = 1) {
    if ($('#order-items').children.length >= 12) return;
    const id = `order-item-${++rowCount}`;
    const options = availableProducts();
    const chosenProductId = options.some(item => item.id === productId) ? productId : '';
    const chosenProduct = options.find(item => item.id === chosenProductId);
    const selectedPlanId = chosenProduct?.plans.some(plan => plan.id === planId) ? planId : chosenProduct?.plans[0]?.id || '';
    const choices = chosenProduct ? (planOptions(chosenProduct, selectedPlanId) || '<option value="">No plans listed</option>') : '<option value="">Choose a product first</option>';
    const row = document.createElement('article');
    row.className = 'order-item-row';
    row.dataset.kind = 'catalog';
    row.id = id;
    row.innerHTML = `<div class="order-item-fields"><label for="${id}-product">Product<select id="${id}-product" data-order-product><option value="">Choose a product</option>${options.map(item => `<option value="${escape(item.id)}" ${item.id === chosenProductId ? 'selected' : ''}>${escape(item.name)}</option>`).join('')}</select></label><label for="${id}-plan">Plan or variant<select id="${id}-plan" data-order-plan>${choices}</select></label><label class="order-quantity" for="${id}-quantity">Qty<input id="${id}-quantity" data-order-quantity type="number" min="1" max="10" step="1" value="${Math.max(1, Math.min(10, Number(quantity) || 1))}"></label></div><div class="order-item-footer"><small data-order-price>${priceNote(chosenProduct?.plans.find(plan => plan.id === selectedPlanId))}</small><button class="order-remove-item" type="button" data-remove-item aria-label="Remove this product">Remove</button></div>`;
    $('#order-items').append(row);
  }
  function addLegacyRow(legacyId, plan, quantity = 1) {
    if (!legacyNames[legacyId] || !plan || plan.length > 120) return false;
    const row = document.createElement('article');
    row.className = 'order-item-row order-legacy-row';
    row.dataset.kind = 'legacy';
    row.dataset.legacyId = legacyId;
    row.dataset.plan = plan;
    const id = `order-item-${++rowCount}`;
    row.id = id;
    row.innerHTML = `<div class="order-item-fields"><div class="order-fixed-product"><small>PRODUCT</small><b>${escape(legacyNames[legacyId])}</b></div><div class="order-fixed-product"><small>PLAN</small><b>${escape(plan)}</b></div><label class="order-quantity" for="${id}-quantity">Qty<input id="${id}-quantity" data-order-quantity type="number" min="1" max="10" step="1" value="${Math.max(1, Math.min(10, Number(quantity) || 1))}"></label></div><div class="order-item-footer"><small>Reference pricing shown on the product page · final price confirmed by message</small><button class="order-remove-item" type="button" data-remove-item aria-label="Remove this product">Remove</button></div>`;
    $('#order-items').append(row);
    return true;
  }
  function setPlanOptions(row, planId = '') {
    const product = catalog.products.find(item => item.id === row.querySelector('[data-order-product]').value);
    const planSelect = row.querySelector('[data-order-plan]');
    planSelect.innerHTML = product ? (planOptions(product, planId) || '<option value="">No plans listed</option>') : '<option value="">Choose a product first</option>';
    const plan = product?.plans.find(item => item.id === planSelect.value);
    row.querySelector('[data-order-price]').textContent = priceNote(plan);
  }
  function contactLabel() {
    const method = $('#contact-method').value;
    const label = $('#contact-label');
    const field = $('#buyer-contact');
    const settings = {
      whatsapp: ['Phone number with country code', 'e.g. +977 98…', 'tel'],
      telegram: ['Telegram username or phone', 'e.g. @username', 'text'],
      instagram: ['Instagram username', 'e.g. @username', 'text'],
      email: ['Email address', 'you@example.com', 'email'],
      other: ['Username or contact detail', 'Your contact on that app', 'text']
    }[method];
    label.textContent = settings[0]; field.placeholder = settings[1]; field.type = settings[2]; field.autocomplete = settings[2] === 'email' ? 'email' : settings[2] === 'tel' ? 'tel' : 'off';
  }
  function collectItems() {
    return [...$('#order-items').children].map(row => {
      const quantity = Number(row.querySelector('[data-order-quantity]').value);
      if (row.dataset.kind === 'legacy') return { legacyId: row.dataset.legacyId, plan: row.dataset.plan, quantity };
      return { productId: row.querySelector('[data-order-product]').value, planId: row.querySelector('[data-order-plan]').value, quantity };
    });
  }
  $('#add-order-item').addEventListener('click', () => addCatalogRow());
  $('#order-items').addEventListener('change', event => {
    const row = event.target.closest('.order-item-row');
    if (!row || row.dataset.kind !== 'catalog') return;
    if (event.target.matches('[data-order-product]')) setPlanOptions(row);
    if (event.target.matches('[data-order-plan]')) setPlanOptions(row, event.target.value);
  });
  $('#order-items').addEventListener('click', event => {
    if (!event.target.closest('[data-remove-item]')) return;
    const row = event.target.closest('.order-item-row');
    if ($('#order-items').children.length > 1) row.remove();
  });
  $('#contact-method').addEventListener('change', contactLabel);
  $('#order-form').addEventListener('submit', async event => {
    event.preventDefault();
    const status = $('#order-status');
    const submit = $('.order-submit');
    const items = collectItems();
    if (items.some(item => !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 10 || (!item.legacyId && (!item.productId || !item.planId)))) {
      status.textContent = 'Choose a product and plan for each request item.'; status.dataset.state = 'error'; status.hidden = false; return;
    }
    submit.disabled = true; status.textContent = 'Sending your request…'; status.dataset.state = 'pending'; status.hidden = false;
    try {
      const response = await fetch('/api/order-inquiries', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ name: $('#buyer-name').value, contactMethod: $('#contact-method').value, contact: $('#buyer-contact').value, notes: $('#order-notes').value, items }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Your request could not be sent. Please try again.');
      status.innerHTML = `Request received. Your reference is <strong>${escape(data.reference)}</strong>. Subify Nepal will contact you on your selected app to confirm availability and the final price. No payment has been collected.`;
      status.dataset.state = 'success';
      try { localStorage.removeItem(REQUEST_BASKET_KEY); } catch {}
      submit.hidden = true;
      $('#add-order-item').disabled = true;
      $('#order-items').querySelectorAll('input,select,button').forEach(node => { node.disabled = true; });
      $('#order-form').querySelectorAll('input,select,textarea').forEach(node => { node.disabled = true; });
    } catch (error) {
      status.textContent = error.message || 'Your request could not be sent. Please try again.'; status.dataset.state = 'error'; submit.disabled = false;
    }
    status.hidden = false;
  });

  let basket = [];
  if (params.get('basket') === '1') {
    try { const saved = JSON.parse(localStorage.getItem(REQUEST_BASKET_KEY) || '[]'); if (Array.isArray(saved)) basket = saved.filter(item => item && typeof item === 'object').slice(0, 12); } catch {}
  }
  if (basket.length) {
    basket.forEach(item => {
      if (item.productId && item.planId) addCatalogRow(item.productId, item.planId, Number(item.quantity) || 1);
      else if (item.legacyId) addLegacyRow(item.legacyId, String(item.plan || ''), Number(item.quantity) || 1);
    });
    if (!$('#order-items').children.length) addCatalogRow();
  } else {
    const legacyId = params.get('legacy');
    if (!addLegacyRow(legacyId, params.get('plan') || '')) addCatalogRow(params.get('product') || '', params.get('plan') || '', Number(params.get('quantity')) || 1);
  }
  contactLabel();
  fetch('/api/store-catalog', { headers: { Accept: 'application/json' } }).then(response => response.ok ? response.json() : null).then(data => {
    if (!data?.products) return;
    catalog = data;
    document.querySelectorAll('.order-item-row[data-kind="catalog"]').forEach(row => {
      const productSelect = row.querySelector('[data-order-product]');
      const selectedProduct = productSelect.value || params.get('product') || '';
      const selectedPlan = row.querySelector('[data-order-plan]').value || params.get('plan') || '';
      productSelect.innerHTML = `<option value="">Choose a product</option>${availableProducts().map(item => `<option value="${escape(item.id)}">${escape(item.name)}</option>`).join('')}`;
      productSelect.value = selectedProduct;
      setPlanOptions(row, selectedPlan);
    });
  }).catch(() => {});
})();
