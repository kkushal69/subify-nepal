const legacyServices = [
  { id: 'claude', name: 'Claude', type: 'AI plans · From रु 3,044 / month', category: 'AI', price: 3044, tag: 'AI PLANS', domain: 'claude.ai', href: 'claude.html' },
  { id: 'chatgpt', name: 'ChatGPT', type: 'AI plans · From रु 1,218 / month', category: 'AI', price: 1218, tag: 'AI PLANS', domain: 'chatgpt.com', href: 'chatgpt.html' },
  { id: 'kimi', name: 'Kimi', type: 'AI plans · From रु 2,892 / month', category: 'AI', price: 2892, tag: 'AI PLANS', domain: 'kimi.com', href: 'kimi.html' },
  { id: 'perplexity', name: 'Perplexity', type: 'AI plans · From रु 3,044 / month', category: 'AI', price: 3044, tag: 'AI PLANS', domain: 'perplexity.ai', href: 'perplexity.html' },
  { id: 'gamma', name: 'Gamma', type: 'AI plans · From रु 1,370 / month', category: 'AI', price: 1370, tag: 'AI PLANS', domain: 'gamma.app', href: 'gamma.html' },
  { id: 'higgsfield', name: 'Higgsfield', type: 'AI plans · From रु 2,892 / month', category: 'AI', price: 2892, tag: 'AI PLANS', domain: 'higgsfield.ai', href: 'higgsfield.html' },
  { id: 'netflix', name: 'Netflix', type: 'Streaming · Plans inside', category: 'OTT', price: 238, tag: 'OTT PLANS', domain: 'netflix.com', href: 'netflix.html' },
  { id: 'prime', name: 'Prime Video', type: 'Streaming · Plans inside', category: 'OTT', price: 478, tag: 'OTT PLANS', domain: 'primevideo.com', href: 'prime-video.html' },
  { id: 'jiohotstar', name: 'JioHotstar', type: 'Streaming · Plans inside', category: 'OTT', price: 126, tag: 'OTT PLANS', domain: 'jiohotstar.com', href: 'jiohotstar.html' },
  { id: 'sonyliv', name: 'Sony LIV', type: 'Streaming · Plans inside', category: 'OTT', price: 638, tag: 'OTT PLANS', domain: 'sonyliv.com', href: 'sonyliv.html' },
  { id: 'zee5', name: 'ZEE5', type: 'Streaming · Plans inside', category: 'OTT', price: 94, tag: 'OTT PLANS', domain: 'zee5.com', href: 'zee5.html' }
];
const categoryFor = product => product.category === 'vpn' ? 'VPN' : product.category === 'gift-cards' ? 'Gift cards' : product.category === 'topups' ? 'Top-ups' : product.category === 'gaming' ? 'Memberships' : product.category === 'games' ? 'Games' : product.category === 'restricted' ? 'Unavailable' : product.category === 'physical' ? 'Physical' : (/\bAI\b/i.test(`${product.name} ${product.type}`) ? 'AI' : product.id === 'capcut-pro' ? 'Creator tools' : 'OTT');
const catalogProducts = (window.subifyStoreSeed?.products || []).map(product => {
  const first = product.plans?.find(plan => Number.isFinite(Number(plan.usd)));
  const price = first ? Math.round(Number(first.usd) * window.subifyStoreSeed.usdNpr) : Infinity;
  const category = categoryFor(product);
  const term = first?.term === 'month' ? '/ month' : first?.term === 'year' ? '/ year' : 'one-time';
  return { id: product.id, name: product.name, type: first ? `From रु ${price.toLocaleString('en-IN')} ${term} · ${product.plans.length} options` : product.restricted ? 'Unavailable in Nepal' : 'Options · price on request', category, price, tag: product.restricted ? 'UNAVAILABLE' : category.toUpperCase(), domain: product.domain, searchText: (product.plans || []).map(plan => plan.name).join(' '), href: `product-pages/${product.id}.html`, restricted: Boolean(product.restricted) };
});
const services = [...legacyServices, ...catalogProducts];
const filterLabels = { All: 'All products', AI: 'AI subscriptions', OTT: 'OTT & streaming', VPN: 'VPNs', 'Gift cards': 'Gift cards', 'Top-ups': 'Coins & top-ups', Memberships: 'Memberships', Games: 'Steam games', 'Creator tools': 'Creator tools', Physical: 'Physical products', Unavailable: 'Unavailable' };
let activeFilter = 'All';
let searchTerm = '';
const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const safeText = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const money = value => `रु ${Number(value || 0).toLocaleString('en-IN')}`;

function renderFilters() {
  const categories = ['All', ...new Set(services.map(product => product.category))];
  $('#product-filters').innerHTML = categories.map(category => `<button class="filter-chip ${activeFilter === category ? 'active' : ''}" type="button" data-filter="${safeText(category)}">${filterLabels[category] || safeText(category)}${category === 'All' ? ` <span>${services.length}</span>` : ''}</button>`).join('');
}
function render() {
  let list = services.filter(product => (activeFilter === 'All' || product.category === activeFilter) && `${product.name} ${product.type} ${product.searchText || ''}`.toLowerCase().includes(searchTerm.toLowerCase()));
  const sort = $('#sort-select').value;
  if (sort === 'low') list.sort((a, b) => a.price - b.price);
  if (sort === 'high') list.sort((a, b) => b.price - a.price);
  $('#products').innerHTML = list.map(product => `<a class="product-card service-card ${product.restricted ? 'is-restricted' : ''}" href="${safeText(product.href)}"><div class="product-image brand-product brand-${safeText(product.id)}" style="--product-hue:${(product.id.split('').reduce((sum, char) => sum + char.charCodeAt(0), 0) * 17) % 360}"><span class="product-tag">${safeText(product.tag)}</span><div class="product-brand-lockup"><span class="product-logo-tile"><img src="https://www.google.com/s2/favicons?domain=${safeText(product.domain)}&sz=128" alt="${safeText(product.name)} logo" loading="lazy" onerror="this.hidden=true;this.parentElement.classList.add('logo-fallback')"></span><span>${safeText(product.name)}</span></div><span class="quick-add">${product.restricted ? 'Unavailable' : 'See plans & options'} <span>↗</span></span></div><div class="product-meta"><div><p class="product-name">${safeText(product.name)}</p><span class="product-type">${safeText(product.type)}</span></div></div></a>`).join('');
  $('.empty-state').hidden = list.length > 0;
  $('#products').hidden = list.length === 0;
  const footer = $('.collection-footer span');
  if (footer) footer.textContent = `${services.length} PRODUCTS · PLANS & VARIANTS INSIDE EACH PAGE`;
}
function renderSuggestions(query) {
  const box = $('.search-suggestions');
  const input = $('#product-search');
  const term = query.trim().toLowerCase();
  if (!term) { box.hidden = true; input.setAttribute('aria-expanded', 'false'); return; }
  const matches = services.filter(product => `${product.name} ${product.type} ${product.searchText || ''}`.toLowerCase().includes(term)).slice(0, 5);
  const hasVisibleResults = $$('.product-card').length > 0;
  box.innerHTML = matches.length ? matches.map(product => `<a role="option" href="${safeText(product.href)}"><span>${safeText(product.name)}</span><small>${product.restricted ? 'Unavailable' : 'View plans & options'}</small><b>↗</b></a>`).join('') : hasVisibleResults ? '<p role="status">Matching products are shown below</p>' : '<p role="status">No matching products</p>';
  box.hidden = false;
  input.setAttribute('aria-expanded', 'true');
}
async function loadCatalogPrices() {
  try {
    const response = await fetch('/api/store-catalog', { headers: { Accept: 'application/json' } });
    if (!response.ok) return;
    const data = await response.json();
    for (const product of data.products || []) {
      const service = services.find(item => item.id === product.id);
      const plan = product.plans?.[0];
      if (!service || !plan) continue;
      const discount = Number(plan.discountPercent || 0);
      service.price = Number(plan.priceNpr);
      service.type = `From ${money(plan.priceNpr)}${discount > 0 ? ` · ${discount}% off` : ''} ${plan.term === 'month' ? '/ month' : plan.term === 'year' ? '/ year' : 'one-time'} · ${product.plans.length} options`;
    }
    render();
  } catch {}
}
function observeMotion() {
  if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const observer = new IntersectionObserver(entries => entries.forEach(entry => { if (entry.isIntersecting) { entry.target.classList.add('is-in-view'); observer.unobserve(entry.target); } }), { threshold: .12, rootMargin: '0px 0px -35px 0px' });
  document.querySelectorAll('.section-heading,.story-section,.newsletter').forEach(node => { node.classList.add('motion-ready'); observer.observe(node); });
}

$('#product-filters').addEventListener('click', event => {
  const button = event.target.closest('[data-filter]');
  if (!button) return;
  activeFilter = button.dataset.filter;
  renderFilters(); render();
});
$('#sort-select').addEventListener('change', render);
$('#product-search').addEventListener('input', event => { searchTerm = event.target.value; render(); renderSuggestions(searchTerm); });
$('#product-search').addEventListener('keydown', event => {
  if (event.key === 'Enter') { $('#shop').scrollIntoView({ behavior: 'smooth' }); $('.search-suggestions').hidden = true; $('#product-search').setAttribute('aria-expanded', 'false'); }
  if (event.key === 'Escape') { $('#product-search').value = ''; searchTerm = ''; render(); renderSuggestions(''); }
});
document.addEventListener('click', event => {
  if (!event.target.closest('.header-search-wrap')) { $('.search-suggestions').hidden = true; $('#product-search').setAttribute('aria-expanded', 'false'); }
  if (!event.target.closest('.main-nav,.menu-toggle')) { $('.main-nav').classList.remove('mobile-open'); $('.menu-toggle').setAttribute('aria-expanded', 'false'); $('.menu-toggle').setAttribute('aria-label', 'Open menu'); }
});
$('.menu-toggle').addEventListener('click', () => { const open = $('.main-nav').classList.toggle('mobile-open'); $('.menu-toggle').setAttribute('aria-expanded', String(open)); $('.menu-toggle').setAttribute('aria-label', open ? 'Close menu' : 'Open menu'); });
$$('.main-nav a').forEach(link => link.addEventListener('click', () => { $('.main-nav').classList.remove('mobile-open'); $('.menu-toggle').setAttribute('aria-expanded', 'false'); $('.menu-toggle').setAttribute('aria-label', 'Open menu'); }));
document.addEventListener('keydown', event => { if ((event.key === '/' || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k')) && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { event.preventDefault(); $('#product-search').focus(); } });
$('#newsletter-form').addEventListener('submit', event => { event.preventDefault(); $('.newsletter-message').textContent = 'Thanks for joining us. You’re on the list!'; event.target.reset(); });
renderFilters(); render(); observeMotion(); loadCatalogPrices();
