(() => {
  const root = document.querySelector('#product-detail');
  const productId = document.body.dataset.productId;
  const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const money = value => `रु ${Number(value || 0).toLocaleString('en-IN')}`;
  let catalog = window.subifyStoreSeed ? {
    ...window.subifyStoreSeed,
    products: window.subifyStoreSeed.products.map(product => ({
      ...product,
      plans: product.plans.map(plan => { const listPriceNpr = Math.round(Number(plan.usd) * window.subifyStoreSeed.usdNpr); return { ...plan, priceNpr: listPriceNpr, listPriceNpr, discountPercent: 0 }; })
    }))
  } : null;

  function render() {
    const product = catalog?.products.find(item => item.id === productId);
    if (!product) {
      root.innerHTML = '<section class="catalog-hero"><h1>Product not found</h1><p>Return to the full catalog and choose a product.</p><a class="detail-back" href="../index.html#shop">Back to all products ↗</a></section>';
      return;
    }
    const plans = product.plans || [];
    const top = plans[0];
    const rateDate = catalog.rateDate ? new Date(`${catalog.rateDate}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
    const restricted = Boolean(product.restricted);
    const requestHref = `../order.html?product=${encodeURIComponent(product.id)}`;
    const category = product.category === 'topups' ? 'GAME & CREATOR TOP-UPS' : product.category === 'games' ? 'STEAM GAMES' : product.category === 'gaming' ? 'GAMING MEMBERSHIP' : product.category === 'physical' ? 'PHYSICAL PRODUCT' : product.category.toUpperCase().replace('-', ' ');
    root.innerHTML = `
      <section class="detail-hero">
        <div class="detail-mark"><img src="https://www.google.com/s2/favicons?domain=${escape(product.domain)}&sz=128" alt="${escape(product.name)} logo" onerror="this.hidden=true"></div>
        <p class="eyebrow">${escape(category)}</p>
        <h1>${escape(product.name)}</h1>
        <p class="detail-description">${escape(product.description)}</p>
        <div class="catalog-meta">${top ? `${plans.length} available options · USD reference converted to NPR at ${catalog.usdNpr.toFixed(2)} · ${rateDate}` : 'Unavailable'}</div>
        <div class="detail-actions"><a class="button button-dark" href="#options">See plans & options <span>↓</span></a>${!restricted && plans.length ? `<a class="detail-request-link" href="${requestHref}">Send an order request ↗</a>` : ''}<a class="detail-back" href="../index.html#shop">← All products</a></div>
      </section>
      <section class="detail-content" id="options">
        <div class="detail-section-heading"><div><p class="eyebrow">${restricted ? 'SERVICE STATUS' : 'CHOOSE AN OPTION'}</p><h2>${restricted ? 'Not available for sale' : plans.length ? 'Plans & variants' : 'Price on request'}</h2></div><span class="detail-count">${plans.length} ${plans.length === 1 ? 'option' : 'options'}</span></div>
        ${restricted ? `<div class="detail-restricted"><b>Unavailable in Nepal</b><p>${escape(product.description)}</p><a href="${escape(product.source)}" target="_blank" rel="noopener noreferrer">Read the Nepal Rastra Bank notice ↗</a></div>` : plans.length ? `<div class="detail-plan-grid">${plans.map(plan => { const discount = Number(plan.discountPercent || 0); const discounted = discount > 0 && Number(plan.listPriceNpr) > Number(plan.priceNpr); return `<article class="detail-plan"><span class="detail-plan-label">${escape(plan.term)}${discounted ? ` · ${discount}% OFF` : ''}</span><h3>${escape(plan.name)}</h3><div class="detail-price">${discounted ? `<span class="detail-price-old">${money(plan.listPriceNpr)}</span>` : ''}<span class="detail-price-current">${money(plan.priceNpr)}</span><small>${plan.term === 'month' ? '/ month' : plan.term === 'year' ? '/ year' : 'one-time'}</small></div><p>${plan.estimate ? 'Indicative estimate' : 'US reference price'}: $${Number(plan.usd).toLocaleString('en-US')} · ${plan.term}${plan.estimate ? '<br>Confirm availability and the final price with us.' : ''}</p><button class="detail-plan-request" type="button" data-add-request data-product-id="${escape(product.id)}" data-plan-id="${escape(plan.id)}" data-product-name="${escape(product.name)}" data-plan-name="${escape(plan.name)}" data-domain="${escape(product.domain)}">Add to order list ↗</button></article>`; }).join('')}</div>` : '<div class="detail-restricted"><b>Supplier pricing is not set up yet.</b><p>Contact Subify Nepal to ask about availability.</p></div>'}
        <aside class="detail-disclosure">${restricted ? 'This listing is shown for catalog transparency and cannot be purchased through Subify Nepal.' : 'This page shows published or indicative reference prices converted to NPR. Send an order request to discuss availability, a final price or discount, and delivery. No payment is taken on this website.'}</aside>
        ${product.source ? `<a class="detail-source" href="${escape(product.source)}" target="_blank" rel="noopener noreferrer">Check provider or price reference ↗</a>` : ''}
      </section>`;
  }

  async function init() {
    try {
      const response = await fetch('/api/store-catalog', { headers: { Accept: 'application/json' } });
      if (response.ok) catalog = await response.json();
    } catch { /* Local file preview uses the bundled catalog. */ }
    render();
  }
  init();
})();
