(() => {
  fetch('/api/store-catalog', { headers: { Accept: 'application/json' } }).then(response => response.ok ? response.json() : null).then(catalog => {
    const notice = catalog?.notice;
    if (!notice?.active || !notice.text) return;
    const banner = document.createElement('div');
    banner.className = 'store-wide-notice';
    banner.setAttribute('role', 'status');
    banner.textContent = notice.text;
    document.body.insertBefore(banner, document.body.firstChild);
  }).catch(() => {});
})();
