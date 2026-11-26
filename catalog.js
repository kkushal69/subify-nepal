(() => {
  const scope = document.body.dataset.catalogScope;
  const scopeCategories = scope === 'games' ? ['gaming', 'topups', 'games', 'restricted'] : scope === 'all' ? ['subscriptions', 'vpn', 'gift-cards', 'physical', 'gaming', 'topups', 'games', 'restricted'] : ['subscriptions', 'vpn', 'gift-cards', 'physical', 'restricted'];
  const categoryNames = { subscriptions: 'Subscriptions', vpn: 'VPNs', 'gift-cards': 'Gift cards', gaming: 'Memberships', topups: 'Top-ups', games: 'Steam games', physical: 'Physical products', restricted: 'Unavailable' };
  const $ = selector => document.querySelector(selector);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const money = value => `रु ${Number(value || 0).toLocaleString('en-IN')}`;
  const fallback = () => {
    const seed = window.subifyStoreSeed;
    if (!seed) return null;
    return { ...seed, products: seed.products.map(product => ({ ...product, plans: product.plans.map(plan => { const baselineNpr = Math.round(plan.usd * seed.usdNpr); return { ...plan, priceNpr: baselineNpr, listPriceNpr: baselineNpr, discountPercent: 0, baselineNpr, overridden: false }; }) })), notice: null };
  };
  let catalog = fallback();
  let activeCategory = 'all';
  let query = '';
  const filterDefs = scope === 'games' ? ['all', 'games', 'topups', 'gaming'] : scope === 'all' ? ['all', 'subscriptions', 'vpn', 'gift-cards', 'gaming', 'topups', 'games', 'physical', 'restricted'] : ['all', 'subscriptions', 'vpn', 'gift-cards', 'physical'];

  function renderFilters() {
    $('#catalog-filters').innerHTML = filterDefs.map(category => `<button class="catalog-filter ${activeCategory === category ? 'active' : ''}" type="button" data-category="${category}">${category === 'all' ? 'All products' : categoryNames[category]}</button>`).join('');
  }
  function card(product) {
    const plans = product.plans || [];
    const primary = plans[0];
    return `<article class="catalog-card ${product.restricted ? 'restricted' : ''}">
      <div class="catalog-card-head"><span class="catalog-logo"><img src="https://www.google.com/s2/favicons?domain=${escape(product.domain)}&sz=64" alt="" loading="lazy"></span><div><h2>${escape(product.name)}</h2><span class="catalog-type">${escape(product.type)}</span></div><span class="catalog-status">${product.restricted ? 'Unavailable' : 'Request by message'}</span></div>
      <p>${escape(product.description)}</p>
      ${product.restricted ? `<div class="catalog-restriction">${escape(product.description)} <a href="${escape(product.source)}" target="_blank" rel="noopener noreferrer">NRB notice ↗</a></div>` : `<div class="catalog-plans">${plans.map(plan => { const discount = Number(plan.discountPercent || 0); const discounted = discount > 0 && Number(plan.listPriceNpr) > Number(plan.priceNpr); return `<div class="catalog-plan"><div><b>${escape(plan.name)}${discounted ? `<span class="catalog-discount-badge">${discount}% OFF</span>` : ''}</b><small>${plan.estimate ? 'Indicative estimate · ' : ''}US reference: $${Number(plan.usd).toLocaleString('en-US')} / ${escape(plan.term)}</small></div><div class="catalog-plan-price">${discounted ? `<span class="catalog-price-was">${money(plan.listPriceNpr)}</span>` : ''}<span class="catalog-price-now">${money(plan.priceNpr)}</span><small> / ${escape(plan.term)}</small></div></div>`; }).join('')}</div><div class="catalog-source"><span>${plans.some(plan => plan.estimate) ? 'Some prices are estimates' : 'US reference pricing'}</span><a href="${escape(product.source)}" target="_blank" rel="noopener noreferrer">View source ↗</a></div><a class="catalog-request-link" href="${product.adminManaged ? `order.html?product=${encodeURIComponent(product.id)}` : `product-pages/${encodeURIComponent(product.id)}.html`}">Choose an option & request ↗</a>`}
    </article>`;
  }
  function render() {
    if (!catalog) return;
    const products = catalog.products.filter(product => scopeCategories.includes(product.category) && (activeCategory === 'all' || product.category === activeCategory) && `${product.name} ${product.type} ${product.description}`.toLowerCase().includes(query));
    const sort = $('#catalog-sort').value;
    if (sort === 'low') products.sort((a, b) => (a.plans?.[0]?.priceNpr ?? Infinity) - (b.plans?.[0]?.priceNpr ?? Infinity));
    if (sort === 'high') products.sort((a, b) => (b.plans?.[0]?.priceNpr ?? -Infinity) - (a.plans?.[0]?.priceNpr ?? -Infinity));
    $('#catalog-grid').innerHTML = products.length ? products.map(card).join('') : '<p class="catalog-empty">No products match that search.</p>';
    $('#catalog-rate').textContent = 'US reference prices · NPR estimates';
    if (catalog.notice?.active && catalog.notice.text) { $('#catalog-notice').textContent = catalog.notice.text; $('#catalog-notice').hidden = false; }
    else $('#catalog-notice').hidden = true;
    $('#catalog-disclosure').textContent = 'US reference prices converted to NPR are estimates. Prices can vary by account, platform, region and tax. Catalog prices and discounts are editable in the admin area. Send an order request to discuss availability and the final amount; this website does not collect payment.';
  }
  async function init() {
    if (!catalog) { $('#catalog-grid').innerHTML = '<p class="catalog-empty">Catalog data is unavailable.</p>'; return; }
    try {
      const response = await fetch('/api/store-catalog', { headers: { Accept: 'application/json' } });
      if (response.ok) catalog = await response.json();
    } catch { /* Local file preview uses the bundled reference catalog. */ }
    renderFilters(); render();
  }
  $('#catalog-filters').addEventListener('click', event => { const button = event.target.closest('[data-category]'); if (!button) return; activeCategory = button.dataset.category; renderFilters(); render(); });
  $('#catalog-search').addEventListener('input', event => { query = event.target.value.trim().toLowerCase(); render(); });
  $('#catalog-sort').addEventListener('change', render);
  init();
})();
