(() => {
  const $ = selector => document.querySelector(selector);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const npr = value => `NPR ${Number(value || 0).toLocaleString('en-IN')}`;
  const login = $('#admin-login');
  const dashboard = $('#admin-dashboard');
  const loginMessage = $('#login-message');
  async function request(path, options = {}) {
    const response = await fetch(path, { credentials: 'same-origin', ...options, headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Could not complete that request.');
    return data;
  }
  function setSignedIn(value) { login.hidden = value; dashboard.hidden = !value; }
  function updateCalculatedPrice(row) {
    const regular = Number(row.querySelector('[data-price-id]').value);
    const discount = Number(row.querySelector('[data-discount-id]').value);
    const output = row.querySelector('[data-final-price]');
    output.textContent = Number.isFinite(regular) && regular >= 1 && Number.isInteger(discount) && discount >= 0 && discount <= 99
      ? npr(Math.max(1, Math.round(regular * (100 - discount) / 100)))
      : 'Enter a price and 0–99%';
  }
  function filterPrices() {
    const query = ($('#price-search').value || '').trim().toLocaleLowerCase();
    const rows = [...$('#price-rows').querySelectorAll('tr[data-search]')];
    let visible = 0;
    rows.forEach(row => {
      const matches = !query || row.dataset.search.includes(query);
      row.hidden = !matches;
      if (matches) visible++;
    });
    $('#price-no-results').hidden = visible > 0;
    $('#price-count').textContent = query ? `${visible} of ${rows.length} prices` : `${rows.length} prices`;
  }
  function contactTarget(method, contact) {
    const value = String(contact || '').trim();
    if (method === 'whatsapp') {
      const digits = value.replace(/\D/g, '');
      return digits.length >= 8 && digits.length <= 15 ? `https://wa.me/${digits}` : '';
    }
    if (method === 'telegram') {
      const handle = value.replace(/^@/, '');
      return /^[A-Za-z0-9_]{5,32}$/.test(handle) ? `https://t.me/${handle}` : '';
    }
    if (method === 'instagram') {
      const handle = value.replace(/^@/, '');
      return /^[A-Za-z0-9._]{1,30}$/.test(handle) ? `https://instagram.com/${handle}` : '';
    }
    if (method === 'email' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return `mailto:${encodeURIComponent(value).replace(/%40/gi, '@')}`;
    return '';
  }
  function renderInquiries(inquiries = []) {
    $('#inquiry-list').innerHTML = inquiries.length ? inquiries.map(inquiry => {
      const method = ({ whatsapp: 'WhatsApp', telegram: 'Telegram', instagram: 'Instagram', email: 'Email', other: 'Other app' })[inquiry.contactMethod] || 'Message';
      const target = contactTarget(inquiry.contactMethod, inquiry.contact);
      const items = (inquiry.items || []).map(item => `${esc(item.product)} · ${esc(item.plan)} ×${Number(item.quantity || 1)}${item.referencePriceNpr ? ` · ref ${npr(item.referencePriceNpr)}${Number(item.discountPercent || 0) ? ` (${Number(item.discountPercent)}% off)` : ''}` : ''}`).join('<br>');
      const date = new Date(inquiry.createdAt);
      const dateLabel = Number.isNaN(date.getTime()) ? '' : date.toLocaleString();
      return `<article class="admin-inquiry"><div class="admin-inquiry-top"><div><b>${esc(inquiry.name)}</b><small>${esc(inquiry.id)} · ${esc(dateLabel)}</small></div><label><span class="visually-hidden">Request status</span><select class="admin-inquiry-status" data-inquiry-id="${esc(inquiry.id)}" data-last-status="${esc(inquiry.status || 'New')}"><option ${inquiry.status === 'New' ? 'selected' : ''}>New</option><option ${inquiry.status === 'Contacted' ? 'selected' : ''}>Contacted</option><option ${inquiry.status === 'Closed' ? 'selected' : ''}>Closed</option></select></label></div><span class="admin-inquiry-meta">${esc(method)} · ${esc(inquiry.contact)}</span><span class="admin-inquiry-items">${items || 'No items listed'}</span>${inquiry.notes ? `<span class="admin-inquiry-notes">Notes: ${esc(inquiry.notes)}</span>` : ''}<span class="admin-inquiry-feedback" data-inquiry-feedback="${esc(inquiry.id)}" role="status"></span>${target ? `<a class="admin-inquiry-contact" href="${esc(target)}" target="_blank" rel="noopener noreferrer">Open ${esc(method)} ↗</a>` : '<span class="admin-inquiry-meta">Copy the contact above to start a conversation.</span>'}</article>`;
    }).join('') : '<p class="admin-lede">No buyer requests yet. New requests will appear here.</p>';
  }
  function render(data) {
    const products = data.products || [];
    $('#admin-product-list').innerHTML = products.length ? products.map(product => `<article class="admin-product-row"><div><b>${esc(product.name)}</b><small>${esc(product.category)} · ${esc(product.type)} · ${(product.plans || []).length} plan(s)</small></div><button class="admin-button secondary" type="button" data-delete-product="${esc(product.id)}">Delete</button></article>`).join('') : '<p class="admin-lede">No products in the catalog.</p>';
    const rows = products.flatMap(product => (product.plans || []).map(plan => {
      const regularPrice = Number(plan.listPriceNpr ?? plan.priceNpr);
      const discountPercent = Number(plan.discountPercent || 0);
      return `<tr data-search="${esc(`${product.name} ${product.type} ${plan.name} ${plan.term}`).toLocaleLowerCase()}">
        <td><b>${esc(product.name)}</b><small>${esc(product.type)}</small></td>
        <td>${esc(plan.name)}<small>${esc(plan.term)}</small></td>
        <td>$${Number(plan.usd).toLocaleString('en-US')}<small>${plan.estimate ? 'estimate' : 'US reference'}</small></td>
        <td><input class="admin-price-input" type="number" min="1" max="10000000" step="1" inputmode="numeric" aria-label="Regular NPR price for ${esc(product.name)} ${esc(plan.name)}" data-price-id="${esc(plan.id)}" value="${regularPrice}"></td>
        <td><div class="admin-discount-control"><input class="admin-discount-input" type="number" min="0" max="99" step="1" inputmode="numeric" aria-label="Discount percentage for ${esc(product.name)} ${esc(plan.name)}" data-discount-id="${esc(plan.id)}" value="${discountPercent}"><span>%</span></div></td>
        <td><strong class="admin-calculated-price" data-final-price>${npr(plan.priceNpr)}</strong><small>Auto-calculated</small></td>
      </tr>`;
    })).join('');
    $('#price-rows').innerHTML = `${rows || '<tr><td colspan="6">No editable catalog prices found.</td></tr>'}<tr class="admin-no-results" id="price-no-results" hidden><td colspan="6">No matching products or plans.</td></tr>`;
    $('#price-rows').querySelectorAll('tr[data-search]').forEach(updateCalculatedPrice);
    filterPrices();
    const sales = data.sales || { totalNpr: 0, todayNpr: 0, paidCount: 0, orders: [] };
    $('#sales-total').textContent = npr(sales.totalNpr);
    $('#today-total').textContent = npr(sales.todayNpr);
    $('#orders-count').textContent = Number(sales.paidCount || 0).toLocaleString('en-IN');
    $('#sales-list').innerHTML = sales.orders?.length ? sales.orders.map(order => `<article class="admin-sale"><div><b>${esc(order.id)}</b><small>${esc(order.provider)} · ${new Date(order.verifiedAt || order.createdAt).toLocaleString()} · ${esc(order.items || '')}</small></div><strong>${npr(order.amountNpr)}</strong></article>`).join('') : '<p class="admin-lede">No provider-verified paid orders have been recorded yet.</p>';
    renderInquiries(data.inquiries || []);
    $('#notice-text').value = data.notice?.text || '';
    $('#notice-active').checked = Boolean(data.notice?.active);
    $('#notice-count').textContent = `${$('#notice-text').value.length} / 280`;
  }
  $('#price-search').addEventListener('input', filterPrices);
  $('#price-rows').addEventListener('input', event => {
    if (event.target.matches('[data-price-id], [data-discount-id]')) updateCalculatedPrice(event.target.closest('tr'));
  });
  $('#inquiry-list').addEventListener('change', async event => {
    const select = event.target.closest('[data-inquiry-id]');
    if (!select) return;
    const message = document.querySelector(`[data-inquiry-feedback="${CSS.escape(select.dataset.inquiryId)}"]`);
    const nextStatus = select.value;
    select.disabled = true;
    try {
      await request(`/api/admin/inquiries/${encodeURIComponent(select.dataset.inquiryId)}`, { method: 'PUT', body: JSON.stringify({ status: nextStatus }) });
      select.dataset.lastStatus = nextStatus;
      message.textContent = 'Status saved.';
    } catch (error) { select.value = select.dataset.lastStatus || 'New'; message.textContent = error.message; }
    select.disabled = false;
  });
  async function loadDashboard() {
    const data = await request('/api/admin/dashboard');
    setSignedIn(true);
    render(data);
  }
  $('#login-form').addEventListener('submit', async event => {
    event.preventDefault(); loginMessage.textContent = 'Signing in…';
    try { await request('/api/admin/login', { method: 'POST', body: JSON.stringify({ password: $('#admin-password').value }) }); $('#admin-password').value = ''; await loadDashboard(); }
    catch (error) { loginMessage.textContent = error.message; }
  });
  $('#product-form').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const message = $('#product-message');
    const values = Object.fromEntries(new FormData(form));
    values.usd = Number(values.usd);
    message.textContent = 'Adding product…';
    try {
      await request('/api/admin/products', { method: 'POST', body: JSON.stringify(values) });
      form.reset();
      message.textContent = 'Product added to the live catalog.';
      await loadDashboard();
    } catch (error) { message.textContent = error.message; }
  });
  $('#admin-product-list').addEventListener('click', async event => {
    const button = event.target.closest('[data-delete-product]');
    if (!button) return;
    if (!window.confirm(`Delete ${button.closest('.admin-product-row').querySelector('b').textContent} from the live catalog?`)) return;
    button.disabled = true;
    try { await request(`/api/admin/products/${encodeURIComponent(button.dataset.deleteProduct)}`, { method: 'DELETE' }); await loadDashboard(); }
    catch (error) { button.disabled = false; $('#product-message').textContent = error.message; }
  });
  $('#logout-button').addEventListener('click', async () => { try { await request('/api/admin/logout', { method: 'POST', body: '{}' }); } catch {} setSignedIn(false); });
  $('#notice-text').addEventListener('input', () => $('#notice-count').textContent = `${$('#notice-text').value.length} / 280`);
  $('#save-settings').addEventListener('click', async () => {
    const message = $('#save-message'); message.textContent = 'Saving…';
    const priceOverrides = Object.fromEntries([...document.querySelectorAll('[data-price-id]')].map(input => [input.dataset.priceId, Number(input.value)]));
    const discountPercentages = Object.fromEntries([...document.querySelectorAll('[data-discount-id]')].map(input => [input.dataset.discountId, Number(input.value)]));
    try { await request('/api/admin/dashboard', { method: 'PUT', body: JSON.stringify({ priceOverrides, discountPercentages, notice: { text: $('#notice-text').value, active: $('#notice-active').checked } }) }); message.textContent = 'Saved. Updated NPR prices and discounts are live.'; await loadDashboard(); }
    catch (error) { message.textContent = error.message; }
  });
  $('#reset-prices').addEventListener('click', async () => {
    const message = $('#save-message'); message.textContent = 'Resetting prices and discounts…';
    try { await request('/api/admin/dashboard', { method: 'PUT', body: JSON.stringify({ resetPriceOverrides: true }) }); message.textContent = 'Prices and discounts reset to converted US references.'; await loadDashboard(); }
    catch (error) { message.textContent = error.message; }
  });
  request('/api/admin/session').then(data => { if (data.authenticated) loadDashboard().catch(error => { loginMessage.textContent = error.message; }); else if (!data.configured) loginMessage.textContent = 'Set ADMIN_PASSWORD in the server environment before signing in.'; }).catch(() => { loginMessage.textContent = 'Open the site through the Subify order request server to use the admin panel.'; });
})();
