import { createServer } from 'node:http';
import { createHmac, createSign, timingSafeEqual, randomBytes } from 'node:crypto';
import { readFile, mkdir, rename, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
// Support both the recommended outputs/data layout and older flat uploads.
const OUTPUTS = existsSync(path.join(ROOT, 'outputs')) ? path.join(ROOT, 'outputs') : ROOT;
const DATA_DIR = existsSync(path.join(ROOT, 'data')) ? path.join(ROOT, 'data') : ROOT;
const ORDERS_FILE = path.join(DATA_DIR, 'orders.json');
const INQUIRIES_FILE = path.join(DATA_DIR, 'order-inquiries.json');
const STORE_CATALOG_FILE = existsSync(path.join(DATA_DIR, 'store-catalog.json'))
  ? path.join(DATA_DIR, 'store-catalog.json')
  : path.join(ROOT, 'store-catalog.json');
const STORE_SETTINGS_FILE = path.join(DATA_DIR, 'store-settings.json');
let REMOTE_STORE_ENABLED = false;
const REMOTE_KEYS = {
  settings: 'subify-nepal:store-settings',
  catalog: 'subify-nepal:store-catalog',
  orders: 'subify-nepal:orders',
  inquiryIds: 'subify-nepal:order-inquiry-ids',
  inquiryPrefix: 'subify-nepal:order-inquiry:'
};

async function remoteCommand(...command) {
  if (!REMOTE_STORE_ENABLED) throw new Error('Persistent store is not configured.');
  const response = await fetch(REDIS_REST_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${REDIS_REST_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(command)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.error) throw new Error('Persistent store request failed.');
  return result.result;
}

async function readRemoteJson(key, fallback) {
  const value = await remoteCommand('GET', key);
  if (typeof value !== 'string') return fallback;
  try { return JSON.parse(value); } catch { return fallback; }
}

async function readRemoteInquiries(limit = 150) {
  const ids = await remoteCommand('LRANGE', REMOTE_KEYS.inquiryIds, 0, Math.max(0, limit - 1));
  if (!Array.isArray(ids) || !ids.length) return [];
  const response = await fetch(`${REDIS_REST_URL.replace(/\/$/, '')}/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${REDIS_REST_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(ids.map(id => ['GET', `${REMOTE_KEYS.inquiryPrefix}${id}`]))
  });
  const results = await response.json().catch(() => []);
  if (!response.ok || !Array.isArray(results) || results.some(item => item.error)) throw new Error('Persistent store request failed.');
  return results.map(item => {
    try { return JSON.parse(item.result); } catch { return null; }
  }).filter(Boolean);
}

function normalizeStoreSettings(settings) {
  return {
    priceOverrides: settings?.priceOverrides || {},
    discountPercentages: settings?.discountPercentages || {},
    notice: { text: '', active: false, ...(settings?.notice || {}) }
  };
}
function normalizeOrders(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

async function loadDotEnv() {
  const envPath = path.join(ROOT, '.env');
  if (!existsSync(envPath)) return;
  const source = await readFile(envPath, 'utf8');
  for (const line of source.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || match[1] in process.env) continue;
    let value = match[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    process.env[match[1]] = value.replaceAll('\\n', '\n');
  }
}

await loadDotEnv();
const REDIS_REST_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const REDIS_REST_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
REMOTE_STORE_ENABLED = Boolean(REDIS_REST_URL && REDIS_REST_TOKEN);
const PORT = Number(process.env.PORT || 4173);
const MODE = process.env.PAYMENT_MODE === 'live' ? 'live' : 'sandbox';
if (process.env.VERCEL && !REMOTE_STORE_ENABLED) {
  throw new Error('Connect an Upstash Redis store to preserve order requests and admin settings on Vercel.');
}
// Vercel's deployment filesystem is read-only. The Redis store is used there;
// create the local data directory only when running outside Vercel.
if (!process.env.VERCEL) await mkdir(DATA_DIR, { recursive: true });

let storeCatalog = JSON.parse(await readFile(STORE_CATALOG_FILE, 'utf8'));
if (REMOTE_STORE_ENABLED) storeCatalog = await readRemoteJson(REMOTE_KEYS.catalog, storeCatalog);
let storeSettings = { priceOverrides: {}, discountPercentages: {}, notice: { text: '', active: false } };
try {
  const savedSettings = JSON.parse(await readFile(STORE_SETTINGS_FILE, 'utf8'));
  if (savedSettings && typeof savedSettings === 'object') storeSettings = { ...storeSettings, ...savedSettings, priceOverrides: savedSettings.priceOverrides || {}, discountPercentages: savedSettings.discountPercentages || {}, notice: { ...storeSettings.notice, ...(savedSettings.notice || {}) } };
} catch {}
if (REMOTE_STORE_ENABLED) storeSettings = normalizeStoreSettings(await readRemoteJson(REMOTE_KEYS.settings, storeSettings));
const adminLoginAttempts = new Map();
const inquiryAttempts = new Map();
let settingsWriteQueue = Promise.resolve();
function persistStoreSettings() {
  settingsWriteQueue = settingsWriteQueue.then(async () => {
    if (REMOTE_STORE_ENABLED) {
      await remoteCommand('SET', REMOTE_KEYS.settings, JSON.stringify(storeSettings));
      return;
    }
    const temp = `${STORE_SETTINGS_FILE}.${process.pid}.tmp`;
    await writeFile(temp, JSON.stringify(storeSettings, null, 2), { mode: 0o600 });
    await rename(temp, STORE_SETTINGS_FILE);
  });
  return settingsWriteQueue;
}
let catalogWriteQueue = Promise.resolve();
function persistStoreCatalog() {
  catalogWriteQueue = catalogWriteQueue.then(async () => {
    if (REMOTE_STORE_ENABLED) {
      await remoteCommand('SET', REMOTE_KEYS.catalog, JSON.stringify(storeCatalog));
      return;
    }
    const temp = `${STORE_CATALOG_FILE}.${process.pid}.tmp`;
    await writeFile(temp, JSON.stringify(storeCatalog, null, 2), { mode: 0o600 });
    await rename(temp, STORE_CATALOG_FILE);
  });
  return catalogWriteQueue;
}
function catalogWithPrices(admin = false) {
  return {
    currency: storeCatalog.currency,
    usdNpr: storeCatalog.usdNpr,
    rateDate: storeCatalog.rateDate,
    rateSource: storeCatalog.rateSource,
    products: storeCatalog.products.map(product => ({
      ...product,
      plans: product.plans.map(plan => {
        const baselineNpr = Math.round(plan.usd * storeCatalog.usdNpr);
        const overridden = Number.isSafeInteger(storeSettings.priceOverrides[plan.id]);
        const listPriceNpr = overridden ? storeSettings.priceOverrides[plan.id] : baselineNpr;
        const storedDiscount = storeSettings.discountPercentages[plan.id];
        const discountPercent = Number.isInteger(storedDiscount) && storedDiscount >= 0 && storedDiscount <= 99 ? storedDiscount : 0;
        const priceNpr = Math.max(1, Math.round(listPriceNpr * (100 - discountPercent) / 100));
        return { ...plan, baselineNpr, listPriceNpr, discountPercent, priceNpr, overridden };
      })
    })),
    ...(admin ? { notice: storeSettings.notice } : { notice: storeSettings.notice.active ? storeSettings.notice : null })
  };
}

function adminCookieToken(req) {
  const cookie = String(req.headers.cookie || '').split(';').map(part => part.trim()).find(part => part.startsWith('subify_admin='));
  return cookie ? cookie.slice('subify_admin='.length) : '';
}
function adminSessionValid(req) {
  const token = adminCookieToken(req);
  const [expiresText, nonce, signature] = token.split('.');
  const expires = Number(expiresText);
  if (!Number.isSafeInteger(expires) || expires < Date.now() || !nonce || !signature || !process.env.ADMIN_PASSWORD) return false;
  const payload = `${expiresText}.${nonce}`;
  const expected = createHmac('sha256', process.env.ADMIN_SESSION_SECRET || process.env.ADMIN_PASSWORD).update(payload).digest('base64url');
  return safeEqual(signature, expected);
}
function adminConfigured() { return Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.length >= 12); }
function requestHasSameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}
function paidSalesSummary() {
  const paidOrders = Object.values(orders).filter(order => order.status === 'PAID').sort((a, b) => String(b.verifiedAt || b.createdAt).localeCompare(String(a.verifiedAt || a.createdAt)));
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const todayNpr = paidOrders.filter(order => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(order.verifiedAt || order.createdAt)) === today).reduce((sum, order) => sum + Number(order.amountNpr || 0), 0);
  return {
    paidCount: paidOrders.length,
    totalNpr: paidOrders.reduce((sum, order) => sum + Number(order.amountNpr || 0), 0),
    todayNpr,
    orders: paidOrders.slice(0, 100).map(order => ({
      id: order.id,
      provider: order.provider,
      amountNpr: Number(order.amountNpr || 0),
      createdAt: order.createdAt,
      verifiedAt: order.verifiedAt || null,
      items: (order.items || []).map(item => `${item.service} ${item.plan} ×${item.quantity}`).join(', ')
    }))
  };
}
function adminDashboard() {
  return { ...catalogWithPrices(true), sales: paidSalesSummary(), inquiries: orderInquiries.slice(0, 150) };
}

function readCatalog() {
  const source = requireSource();
  const start = source.indexOf('const catalog=');
  const marker = source.indexOf('\n};\nconst rupees=', start);
  if (start < 0 || marker < 0) throw new Error('Could not read the subscription catalog.');
  const declaration = source.slice(start + 'const catalog='.length, marker + 2);
  return runInNewContext(`(${declaration})`, Object.create(null));
}

let catalogSource = '';
function requireSource() { return catalogSource; }
catalogSource = await readFile(path.join(OUTPUTS, 'service-page.js'), 'utf8');
const catalog = readCatalog();

let orders = {};
try { orders = JSON.parse(await readFile(ORDERS_FILE, 'utf8')); } catch {}
let orderInquiries = [];
try {
  const savedInquiries = JSON.parse(await readFile(INQUIRIES_FILE, 'utf8'));
  if (Array.isArray(savedInquiries)) orderInquiries = savedInquiries;
} catch {}
if (REMOTE_STORE_ENABLED) {
  orders = normalizeOrders(await readRemoteJson(REMOTE_KEYS.orders, orders));
  orderInquiries = await readRemoteInquiries();
}
let writeQueue = Promise.resolve();
function persistOrders() {
  writeQueue = writeQueue.then(async () => {
    if (REMOTE_STORE_ENABLED) {
      await remoteCommand('SET', REMOTE_KEYS.orders, JSON.stringify(orders));
      return;
    }
    const temp = `${ORDERS_FILE}.${process.pid}.tmp`;
    await writeFile(temp, JSON.stringify(orders, null, 2), { mode: 0o600 });
    await rename(temp, ORDERS_FILE);
  });
  return writeQueue;
}
let inquiryWriteQueue = Promise.resolve();
function persistOrderInquiries() {
  inquiryWriteQueue = inquiryWriteQueue.then(async () => {
    if (REMOTE_STORE_ENABLED) throw new Error('Use remote inquiry operations for hosted requests.');
    const temp = `${INQUIRIES_FILE}.${process.pid}.tmp`;
    await writeFile(temp, JSON.stringify(orderInquiries, null, 2), { mode: 0o600 });
    await rename(temp, INQUIRIES_FILE);
  });
  return inquiryWriteQueue;
}

async function addRemoteInquiry(inquiry) {
  const script = `
    redis.call('SET', KEYS[2], ARGV[1])
    redis.call('LPUSH', KEYS[1], ARGV[2])
    return 1
  `;
  await remoteCommand('EVAL', script, 2, REMOTE_KEYS.inquiryIds, `${REMOTE_KEYS.inquiryPrefix}${inquiry.id}`, JSON.stringify(inquiry), inquiry.id);
}

async function updateRemoteInquiry(id, status, updatedAt) {
  const script = `
    local raw = redis.call('GET', KEYS[1])
    if not raw then return 0 end
    local inquiry = cjson.decode(raw)
    if inquiry.id ~= ARGV[1] then return 0 end
    inquiry.status = ARGV[2]
    inquiry.updatedAt = ARGV[3]
    redis.call('SET', KEYS[1], cjson.encode(inquiry))
    return 1
  `;
  return Number(await remoteCommand('EVAL', script, 1, `${REMOTE_KEYS.inquiryPrefix}${id}`, id, status, updatedAt)) === 1;
}

async function refreshRemoteState() {
  if (!REMOTE_STORE_ENABLED) return;
  storeCatalog = await readRemoteJson(REMOTE_KEYS.catalog, storeCatalog);
  storeSettings = normalizeStoreSettings(await readRemoteJson(REMOTE_KEYS.settings, storeSettings));
  orders = normalizeOrders(await readRemoteJson(REMOTE_KEYS.orders, orders));
  orderInquiries = await readRemoteInquiries();
}
async function refreshRemoteSettings() {
  if (REMOTE_STORE_ENABLED) storeSettings = normalizeStoreSettings(await readRemoteJson(REMOTE_KEYS.settings, storeSettings));
}
async function refreshRemoteOrders() {
  if (REMOTE_STORE_ENABLED) orders = normalizeOrders(await readRemoteJson(REMOTE_KEYS.orders, orders));
}

const LEGACY_ORDER_PRODUCTS = {
  claude: 'Claude', chatgpt: 'ChatGPT', kimi: 'Kimi', perplexity: 'Perplexity', gamma: 'Gamma',
  higgsfield: 'Higgsfield', netflix: 'Netflix', prime: 'Prime Video', jiohotstar: 'JioHotstar',
  sonyliv: 'Sony LIV', zee5: 'ZEE5'
};
function requestIp(req) {
  return String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim();
}
function validateInquiryItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const quantity = Number(raw.quantity);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) return null;
  if (typeof raw.productId === 'string') {
    const product = storeCatalog.products.find(item => item.id === raw.productId && !item.restricted);
    const plan = product?.plans.find(item => item.id === raw.planId);
    if (!product || !plan) return null;
    const price = catalogWithPrices(false).products.find(item => item.id === product.id)?.plans.find(item => item.id === plan.id);
    return {
      productId: product.id, product: product.name, planId: plan.id, plan: plan.name, quantity,
      referencePriceNpr: Number(price?.priceNpr || 0), listPriceNpr: Number(price?.listPriceNpr || 0), discountPercent: Number(price?.discountPercent || 0)
    };
  }
  if (typeof raw.legacyId === 'string' && LEGACY_ORDER_PRODUCTS[raw.legacyId] && typeof raw.plan === 'string') {
    const plan = raw.plan.trim();
    if (!plan || plan.length > 120) return null;
    return { legacyId: raw.legacyId, product: LEGACY_ORDER_PRODUCTS[raw.legacyId], plan, quantity, referencePriceNpr: null, listPriceNpr: null, discountPercent: null };
  }
  return null;
}
async function handleOrderInquiry(req, res) {
  if (!requestHasSameOrigin(req)) return json(res, 403, { error: 'Please submit the request from this site.' });
  await refreshRemoteSettings();
  const ip = requestIp(req);
  const now = Date.now();
  const recent = (inquiryAttempts.get(ip) || []).filter(time => now - time < 60 * 60_000);
  if (recent.length >= 8) return json(res, 429, { error: 'Too many requests. Please try again later.' });
  let body;
  try { body = await readBody(req); } catch { return json(res, 400, { error: 'The request details could not be read.' }); }
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const contact = typeof body.contact === 'string' ? body.contact.trim() : '';
  const method = typeof body.contactMethod === 'string' ? body.contactMethod : '';
  const allowedMethods = new Set(['whatsapp', 'telegram', 'instagram', 'email', 'other']);
  const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
  if (name.length < 2 || name.length > 120) return json(res, 400, { error: 'Enter your name (2–120 characters).' });
  if (!allowedMethods.has(method)) return json(res, 400, { error: 'Choose a contact method.' });
  if (contact.length < 3 || contact.length > 180 || (method === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact))) return json(res, 400, { error: 'Enter a valid contact detail for your chosen app.' });
  if (notes.length > 1000) return json(res, 400, { error: 'Order notes must be 1,000 characters or fewer.' });
  if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 12) return json(res, 400, { error: 'Choose between 1 and 12 products or plans.' });
  const items = body.items.map(validateInquiryItem);
  if (items.some(item => !item)) return json(res, 400, { error: 'One of the selected products or plans is unavailable. Refresh the page and choose it again.' });
  const inquiry = {
    id: `SN-${Date.now().toString(36).toUpperCase()}-${randomBytes(3).toString('hex').toUpperCase()}`,
    createdAt: new Date().toISOString(), status: 'New', name, contactMethod: method, contact, notes, items
  };
  try {
    if (REMOTE_STORE_ENABLED) {
      await addRemoteInquiry(inquiry);
      orderInquiries = await readRemoteInquiries();
    } else {
      orderInquiries.unshift(inquiry);
      await persistOrderInquiries();
    }
  }
  catch {
    orderInquiries = orderInquiries.filter(item => item.id !== inquiry.id);
    return json(res, 500, { error: 'We could not save your request. Please try again shortly.' });
  }
  inquiryAttempts.set(ip, [...recent, now]);
  return json(res, 201, { received: true, reference: inquiry.id });
}
async function handleInquiryStatusUpdate(req, res, id) {
  if (!requestHasSameOrigin(req)) return json(res, 403, { error: 'Changes must be submitted from this site.' });
  if (!adminSessionValid(req)) return json(res, 401, { error: 'Please sign in again to continue.' });
  let body;
  try { body = await readBody(req); } catch { return json(res, 400, { error: 'Invalid request update.' }); }
  if (!['New', 'Contacted', 'Closed'].includes(body.status)) return json(res, 400, { error: 'Choose New, Contacted or Closed.' });
  if (REMOTE_STORE_ENABLED) {
    const updatedAt = new Date().toISOString();
    try {
      if (!await updateRemoteInquiry(id, body.status, updatedAt)) return json(res, 404, { error: 'Order request not found.' });
      orderInquiries = await readRemoteInquiries();
      return json(res, 200, { saved: true });
    } catch {
      return json(res, 500, { error: 'Could not save this request update.' });
    }
  }
  const inquiry = orderInquiries.find(item => item.id === id);
  if (!inquiry) return json(res, 404, { error: 'Order request not found.' });
  const previous = inquiry.status;
  const previousUpdatedAt = inquiry.updatedAt;
  inquiry.status = body.status;
  inquiry.updatedAt = new Date().toISOString();
  try { await persistOrderInquiries(); }
  catch {
    inquiry.status = previous;
    if (previousUpdatedAt) inquiry.updatedAt = previousUpdatedAt;
    else delete inquiry.updatedAt;
    return json(res, 500, { error: 'Could not save this request update.' });
  }
  return json(res, 200, { saved: true });
}

const json = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};
const redirect = (res, orderId) => {
  const target = new URL('/', process.env.APP_BASE_URL || `http://localhost:${PORT}`);
  target.searchParams.set('payment', 'return');
  target.searchParams.set('order', orderId);
  res.writeHead(303, { Location: target.toString(), 'Cache-Control': 'no-store' });
  res.end();
};
const safeEqual = (left, right) => {
  const a = Buffer.from(String(left || ''));
  const b = Buffer.from(String(right || ''));
  return a.length === b.length && timingSafeEqual(a, b);
};
const hmac = (message, secret) => createHmac('sha256', secret).update(message).digest('base64');
const signRsa = (message, privateKey) => {
  const signer = createSign('RSA-SHA256');
  signer.update(message, 'utf8');
  signer.end();
  return signer.sign(privateKey, 'base64');
};

async function readBody(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 16_000) throw new Error('Request is too large.');
  }
  return body ? JSON.parse(body) : {};
}

async function handleAdminLogin(req, res) {
  if (!requestHasSameOrigin(req)) return json(res, 403, { error: 'Sign-in must come from this site.' });
  if (!adminConfigured()) return json(res, 503, { error: 'Admin access is not configured. Set a private ADMIN_PASSWORD of at least 12 characters on the server.' });
  const now = Date.now();
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim();
  const recent = (adminLoginAttempts.get(ip) || []).filter(time => now - time < 15 * 60_000);
  if (recent.length >= 8) return json(res, 429, { error: 'Too many sign-in attempts. Wait 15 minutes and try again.' });
  recent.push(now);
  adminLoginAttempts.set(ip, recent);
  let body;
  try { body = await readBody(req); } catch { return json(res, 400, { error: 'Invalid sign-in request.' }); }
  if (!safeEqual(body.password, process.env.ADMIN_PASSWORD)) return json(res, 401, { error: 'That admin password did not match.' });
  const expires = String(Date.now() + 8 * 60 * 60_000);
  const nonce = randomBytes(24).toString('base64url');
  const payload = `${expires}.${nonce}`;
  const signature = createHmac('sha256', process.env.ADMIN_SESSION_SECRET || process.env.ADMIN_PASSWORD).update(payload).digest('base64url');
  const token = `${payload}.${signature}`;
  adminLoginAttempts.delete(ip);
  const secure = process.env.NODE_ENV === 'production' || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `subify_admin=${encodeURIComponent(token)}; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=28800${secure}`);
  return json(res, 200, { authenticated: true });
}

async function handleAdminSettingsSave(req, res) {
  if (!requestHasSameOrigin(req)) return json(res, 403, { error: 'Changes must be submitted from this site.' });
  if (!adminSessionValid(req)) return json(res, 401, { error: 'Please sign in again to continue.' });
  await refreshRemoteSettings();
  let body;
  try { body = await readBody(req); } catch { return json(res, 400, { error: 'Invalid dashboard update.' }); }
  if (body.resetPriceOverrides === true) {
    storeSettings.priceOverrides = {};
    storeSettings.discountPercentages = {};
  }
  else if (body.priceOverrides !== undefined) {
    if (!body.priceOverrides || typeof body.priceOverrides !== 'object' || Array.isArray(body.priceOverrides)) return json(res, 400, { error: 'Price updates must be an object.' });
    const knownPlans = new Set(storeCatalog.products.flatMap(product => product.plans.map(plan => plan.id)));
    const overrides = {};
    for (const [id, raw] of Object.entries(body.priceOverrides)) {
      const amount = Number(raw);
      if (!knownPlans.has(id) || !Number.isSafeInteger(amount) || amount < 1 || amount > 10_000_000) return json(res, 400, { error: `The NPR price for ${id} is invalid.` });
      overrides[id] = amount;
    }
    storeSettings.priceOverrides = overrides;
  }
  if (body.discountPercentages !== undefined) {
    if (!body.discountPercentages || typeof body.discountPercentages !== 'object' || Array.isArray(body.discountPercentages)) return json(res, 400, { error: 'Discount percentages must be an object.' });
    const knownPlans = new Set(storeCatalog.products.flatMap(product => product.plans.map(plan => plan.id)));
    const discounts = {};
    for (const [id, raw] of Object.entries(body.discountPercentages)) {
      const amount = Number(raw);
      if (!knownPlans.has(id) || !Number.isInteger(amount) || amount < 0 || amount > 99) return json(res, 400, { error: `The discount for ${id} must be a whole percentage from 0 to 99.` });
      if (amount > 0) discounts[id] = amount;
    }
    storeSettings.discountPercentages = discounts;
  }
  if (body.notice !== undefined) {
    if (!body.notice || typeof body.notice !== 'object' || typeof body.notice.text !== 'string' || typeof body.notice.active !== 'boolean') return json(res, 400, { error: 'Notice details are invalid.' });
    const text = body.notice.text.trim();
    if (text.length > 280 || (body.notice.active && !text)) return json(res, 400, { error: 'Enter a notice of 1–280 characters before publishing it.' });
    storeSettings.notice = { text, active: body.notice.active, updatedAt: new Date().toISOString() };
  }
  await persistStoreSettings();
  return json(res, 200, { saved: true });
}

function productSlug(value) {
  return String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
}
async function handleAdminProductCreate(req, res) {
  if (!requestHasSameOrigin(req)) return json(res, 403, { error: 'Changes must be submitted from this site.' });
  if (!adminSessionValid(req)) return json(res, 401, { error: 'Please sign in again to continue.' });
  await refreshRemoteCatalog();
  let body;
  try { body = await readBody(req); } catch { return json(res, 400, { error: 'Invalid product details.' }); }
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const type = typeof body.type === 'string' ? body.type.trim() : '';
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  const domain = typeof body.domain === 'string' ? body.domain.trim().toLowerCase() : '';
  const category = typeof body.category === 'string' ? body.category : '';
  const planName = typeof body.planName === 'string' ? body.planName.trim() : '';
  const term = typeof body.term === 'string' ? body.term : '';
  const usd = Number(body.usd);
  const categories = new Set(['subscriptions', 'vpn', 'gift-cards', 'physical', 'gaming', 'topups', 'games']);
  if (name.length < 2 || name.length > 100 || type.length < 2 || type.length > 80 || description.length < 5 || description.length > 500) return json(res, 400, { error: 'Enter a product name, type, and description within the listed limits.' });
  if (!categories.has(category)) return json(res, 400, { error: 'Choose a valid product category.' });
  if (!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(domain)) return json(res, 400, { error: 'Enter a valid provider domain, such as spotify.com.' });
  if (planName.length < 1 || planName.length > 100 || !['month', 'year', 'one-time'].includes(term) || !Number.isFinite(usd) || usd <= 0 || usd > 100000) return json(res, 400, { error: 'Enter a plan name, term, and valid USD reference price.' });
  const source = typeof body.source === 'string' ? body.source.trim() : '';
  if (source && (source.length > 500 || !/^https:\/\//i.test(source))) return json(res, 400, { error: 'Price source must be an HTTPS URL.' });
  const id = productSlug(name);
  const planId = productSlug(`${id}-${planName}`);
  if (!id || storeCatalog.products.some(product => product.id === id) || storeCatalog.products.some(product => product.plans.some(plan => plan.id === planId))) return json(res, 409, { error: 'A product with that name already exists. Use a distinct name.' });
  const product = { id, name, category, type, domain, description, source, adminManaged: true, plans: [{ id: planId, name: planName, usd: Math.round(usd * 100) / 100, term, estimate: true }] };
  storeCatalog.products.push(product);
  try { await persistStoreCatalog(); }
  catch {
    storeCatalog.products = storeCatalog.products.filter(item => item.id !== id);
    return json(res, 500, { error: 'Could not save the product. Please try again.' });
  }
  return json(res, 201, { saved: true, product });
}
async function handleAdminProductDelete(req, res, id) {
  if (!requestHasSameOrigin(req)) return json(res, 403, { error: 'Changes must be submitted from this site.' });
  if (!adminSessionValid(req)) return json(res, 401, { error: 'Please sign in again to continue.' });
  await refreshRemoteCatalog();
  await refreshRemoteSettings();
  const index = storeCatalog.products.findIndex(product => product.id === id);
  if (index < 0) return json(res, 404, { error: 'Product not found.' });
  const [removed] = storeCatalog.products.splice(index, 1);
  const planIds = new Set(removed.plans.map(plan => plan.id));
  for (const planId of planIds) { delete storeSettings.priceOverrides[planId]; delete storeSettings.discountPercentages[planId]; }
  try { await Promise.all([persistStoreCatalog(), persistStoreSettings()]); }
  catch {
    storeCatalog.products.splice(index, 0, removed);
    return json(res, 500, { error: 'Could not delete the product. Please try again.' });
  }
  return json(res, 200, { deleted: true });
}
async function refreshRemoteCatalog() {
  if (REMOTE_STORE_ENABLED) storeCatalog = await readRemoteJson(REMOTE_KEYS.catalog, storeCatalog);
}

function createOrderItems(lines) {
  if (!Array.isArray(lines) || lines.length < 1 || lines.length > 12) throw new Error('Choose between 1 and 12 plans.');
  const normalized = [];
  for (const line of lines) {
    const serviceId = String(line?.id || '');
    const planName = String(line?.plan || '');
    const quantity = Math.floor(Number(line?.qty));
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) throw new Error('Plan quantity must be between 1 and 10.');
    const service = catalog[serviceId];
    const plan = service?.groups.flatMap(group => group.plans).find(item => item[0] === planName);
    if (!service || !plan) throw new Error('A selected plan is no longer available. Refresh the page and try again.');
    const npr = service.currency === 'USD' ? Math.round(plan[1] * (service.rate || 152.19)) : Math.round(plan[1] * 1.6);
    normalized.push({ id: serviceId, service: service.name, plan: planName, quantity, unitAmountNpr: npr });
  }
  const totalNpr = normalized.reduce((total, item) => total + item.quantity * item.unitAmountNpr, 0);
  if (!Number.isSafeInteger(totalNpr) || totalNpr < 10 || totalNpr > 10_000_000) throw new Error('The order total is outside the supported payment range.');
  return { items: normalized, totalNpr };
}

const orderId = () => `SN${Date.now().toString(36).toUpperCase()}${randomBytes(3).toString('hex').toUpperCase()}`;
const baseUrl = () => (process.env.APP_BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const callbackUrl = provider => `${baseUrl()}/payment/return/${provider}`;

function providerConfigError(provider) {
  if (provider === 'esewa' && (!process.env.ESEWA_PRODUCT_CODE || !process.env.ESEWA_SECRET_KEY)) return 'eSewa merchant product code and secret key are not configured on the server yet.';
  if (provider === 'khalti' && !process.env.KHALTI_SECRET_KEY) return 'Khalti merchant secret key is not configured on the server yet.';
  if (provider === 'connectips') {
    const missing = ['CONNECTIPS_MERCHANT_ID','CONNECTIPS_APP_ID','CONNECTIPS_APP_NAME','CONNECTIPS_APP_PASSWORD','CONNECTIPS_PRIVATE_KEY_PATH','CONNECTIPS_GATEWAY_URL','CONNECTIPS_VALIDATION_URL'].filter(key => !process.env[key]);
    if (missing.length) return 'connectIPS merchant enrollment details are not configured on the server yet.';
  }
  return '';
}

function esewaFields(order) {
  const amount = String(order.amountNpr);
  const fields = {
    amount,
    tax_amount: '0',
    total_amount: amount,
    transaction_uuid: order.id,
    product_code: process.env.ESEWA_PRODUCT_CODE,
    product_service_charge: '0',
    product_delivery_charge: '0',
    success_url: callbackUrl('esewa'),
    failure_url: callbackUrl('esewa'),
    signed_field_names: 'total_amount,transaction_uuid,product_code'
  };
  const message = `total_amount=${fields.total_amount},transaction_uuid=${fields.transaction_uuid},product_code=${fields.product_code}`;
  fields.signature = hmac(message, process.env.ESEWA_SECRET_KEY);
  return fields;
}

async function khaltiInitiate(order) {
  const apiBase = MODE === 'live' ? 'https://khalti.com/api/v2' : 'https://dev.khalti.com/api/v2';
  const response = await fetch(`${apiBase}/epayment/initiate/`, {
    method: 'POST',
    headers: { Authorization: `Key ${process.env.KHALTI_SECRET_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      return_url: callbackUrl('khalti'),
      website_url: baseUrl(),
      amount: order.amountNpr * 100,
      purchase_order_id: order.id,
      purchase_order_name: order.items.map(item => `${item.service} ${item.plan}`).join(', ').slice(0, 100)
    })
  });
  const result = await response.json();
  if (!response.ok || !result.pidx || !result.payment_url) throw new Error('Khalti could not create the payment session. Check merchant credentials and try again.');
  order.providerReference = result.pidx;
  await persistOrders();
  return { paymentUrl: result.payment_url };
}

async function connectIpsFields(order) {
  const date = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kathmandu', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date()).replaceAll('/', '-');
  const merchantId = process.env.CONNECTIPS_MERCHANT_ID;
  const appId = process.env.CONNECTIPS_APP_ID;
  const appName = process.env.CONNECTIPS_APP_NAME;
  const amountPaisa = order.amountNpr * 100;
  const remarks = `Subify ${order.id}`.slice(0, 50);
  const particulars = order.items.map(item => `${item.service} ${item.plan}`).join(', ').slice(0, 100);
  const message = `MERCHANTID=${merchantId},APPID=${appId},APPNAME=${appName},TXNID=${order.id},TXNDATE=${date},TXNCRNCY=NPR,TXNAMT=${amountPaisa},REFERENCEID=${order.id},REMARKS=${remarks},PARTICULARS=${particulars},TOKEN=TOKEN`;
  const privateKey = await readFile(process.env.CONNECTIPS_PRIVATE_KEY_PATH, 'utf8');
  const token = signRsa(message, privateKey);
  order.providerReference = order.id;
  await persistOrders();
  return {
    checkoutUrl: process.env.CONNECTIPS_GATEWAY_URL,
    fields: [
      ['MERCHANTID', merchantId], ['APPID', appId], ['APPNAME', appName], ['TXNID', order.id],
      ['TXNDATE', date], ['TXNCRNCY', 'NPR'], ['TXNAMT', String(amountPaisa)], ['REFERENCEID', order.id],
      ['REMARKS', remarks], ['PARTICULARS', particulars], ['TOKEN', token]
    ]
  };
}

async function verifyEsewa(order, callbackData = null) {
  const productCode = process.env.ESEWA_PRODUCT_CODE;
  if (callbackData) {
    const signedNames = String(callbackData.signed_field_names || '').split(',').filter(Boolean);
    const signedMessage = signedNames.map(name => `${name}=${callbackData[name] ?? ''}`).join(',');
    if (!signedNames.length || !safeEqual(hmac(signedMessage, process.env.ESEWA_SECRET_KEY), callbackData.signature)) return 'PENDING';
    if (callbackData.transaction_uuid !== order.id || Number(callbackData.total_amount) !== order.amountNpr || callbackData.product_code !== productCode) return 'PENDING';
  }
  const statusBase = MODE === 'live' ? 'https://epay.esewa.com.np/api/epay/transaction/status/' : 'https://rc.esewa.com.np/api/epay/transaction/status/';
  const query = new URLSearchParams({ product_code: productCode, total_amount: String(order.amountNpr), transaction_uuid: order.id });
  const response = await fetch(`${statusBase}?${query}`);
  if (!response.ok) return 'PENDING';
  const result = await response.json();
  if (result.transaction_uuid !== order.id || result.product_code !== productCode || Number(result.total_amount) !== order.amountNpr) return 'PENDING';
  if (result.status === 'COMPLETE') {
    order.providerTransaction = String(result.ref_id || callbackData?.transaction_code || '');
    return 'PAID';
  }
  if (['FULL_REFUND', 'CANCELED', 'NOT_FOUND'].includes(result.status)) return 'FAILED';
  return 'PENDING';
}

async function verifyKhalti(order, pidx = '') {
  if (!order.providerReference || (pidx && pidx !== order.providerReference)) return 'PENDING';
  const apiBase = MODE === 'live' ? 'https://khalti.com/api/v2' : 'https://dev.khalti.com/api/v2';
  const response = await fetch(`${apiBase}/epayment/lookup/`, {
    method: 'POST',
    headers: { Authorization: `Key ${process.env.KHALTI_SECRET_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ pidx: order.providerReference })
  });
  if (!response.ok) return 'PENDING';
  const result = await response.json();
  if (Number(result.total_amount) !== order.amountNpr * 100) return 'PENDING';
  if (result.status === 'Completed' && result.refunded !== true) {
    order.providerTransaction = String(result.transaction_id || '');
    return 'PAID';
  }
  if (['Expired', 'User canceled', 'Failed', 'Refunded'].includes(result.status)) return 'FAILED';
  return 'PENDING';
}

async function connectIpsToken(order) {
  const privateKey = await readFile(process.env.CONNECTIPS_PRIVATE_KEY_PATH, 'utf8');
  const message = `MERCHANTID=${process.env.CONNECTIPS_MERCHANT_ID},APPID=${process.env.CONNECTIPS_APP_ID},REFERENCEID=${order.id},TXNAMT=${order.amountNpr * 100}`;
  return signRsa(message, privateKey);
}

async function verifyConnectIps(order) {
  const payload = {
    merchantId: Number(process.env.CONNECTIPS_MERCHANT_ID),
    appId: process.env.CONNECTIPS_APP_ID,
    referenceId: order.id,
    txnAmt: order.amountNpr * 100,
    token: await connectIpsToken(order)
  };
  const authorization = Buffer.from(`${process.env.CONNECTIPS_APP_ID}:${process.env.CONNECTIPS_APP_PASSWORD}`).toString('base64');
  const response = await fetch(process.env.CONNECTIPS_VALIDATION_URL, {
    method: 'POST',
    headers: { Authorization: `Basic ${authorization}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (!response.ok) return 'PENDING';
  const result = await response.json();
  if (String(result.merchantId) !== String(payload.merchantId) || result.appId !== payload.appId || result.referenceId !== order.id || Number(result.txnAmt) !== payload.txnAmt) return 'PENDING';
  if (result.status === 'SUCCESS') {
    order.providerTransaction = String(result.txnId || result.refId || '');
    return 'PAID';
  }
  if (result.status === 'FAILED') return 'FAILED';
  return 'PENDING';
}

async function verifyOrder(order, extras = {}) {
  if (order.status === 'PAID' || order.status === 'FAILED') return order.status;
  if (Date.now() - Number(order.lastCheckedAt || 0) < 2500) return order.status;
  order.lastCheckedAt = Date.now();
  let status = 'PENDING';
  try {
    if (order.provider === 'esewa') status = await verifyEsewa(order, extras.esewaData || null);
    if (order.provider === 'khalti') status = await verifyKhalti(order, extras.pidx || '');
    if (order.provider === 'connectips') status = await verifyConnectIps(order);
  } catch { status = 'PENDING'; }
  if (status === 'PAID' || status === 'FAILED') {
    order.status = status;
    order.verifiedAt = new Date().toISOString();
  }
  await persistOrders();
  return order.status;
}

function publicOrder(order) {
  return { id: order.id, provider: order.provider, amount: `NPR ${order.amountNpr.toLocaleString('en-IN')}`, status: order.status, createdAt: order.createdAt, verifiedAt: order.verifiedAt || null };
}

async function handlePaymentCreate(req, res, provider) {
  const configError = providerConfigError(provider);
  if (configError) return json(res, 503, { error: configError });
  let body;
  try { body = await readBody(req); } catch { return json(res, 400, { error: 'Invalid checkout request.' }); }
  let normalized;
  try { normalized = createOrderItems(body.items); } catch (error) { return json(res, 400, { error: error.message }); }
  const id = orderId();
  const order = { id, provider, items: normalized.items, amountNpr: normalized.totalNpr, currency: 'NPR', status: 'PENDING', createdAt: new Date().toISOString() };
  orders[id] = order;
  await persistOrders();
  try {
    if (provider === 'esewa') return json(res, 200, { orderId: id, checkoutUrl: MODE === 'live' ? 'https://epay.esewa.com.np/api/epay/main/v2/form' : 'https://rc-epay.esewa.com.np/api/epay/main/v2/form', fields: Object.entries(esewaFields(order)) });
    if (provider === 'khalti') return json(res, 200, { orderId: id, ...(await khaltiInitiate(order)) });
    if (provider === 'connectips') return json(res, 200, { orderId: id, ...(await connectIpsFields(order)) });
  } catch (error) {
    order.status = 'FAILED';
    order.failureReason = error.message;
    await persistOrders();
    return json(res, 502, { error: 'Could not start the payment session. Check the merchant setup and try again.' });
  }
  return json(res, 404, { error: 'Payment method not found.' });
}

async function handleProviderReturn(req, res, provider, url) {
  let id = '';
  let extras = {};
  if (provider === 'esewa') {
    const data = url.searchParams.get('data');
    if (data) {
      try {
        const decoded = JSON.parse(Buffer.from(data, 'base64').toString('utf8'));
        id = String(decoded.transaction_uuid || '');
        extras.esewaData = decoded;
      } catch {}
    }
    if (!id) id = String(url.searchParams.get('transaction_uuid') || '');
  } else if (provider === 'khalti') {
    id = String(url.searchParams.get('purchase_order_id') || '');
    extras.pidx = String(url.searchParams.get('pidx') || '');
  } else if (provider === 'connectips') {
    id = String(url.searchParams.get('TXNID') || url.searchParams.get('txnid') || '');
  }
  const order = orders[id];
  if (order && order.provider === provider) await verifyOrder(order, extras);
  return redirect(res, order?.id || id || 'unknown');
}

const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml' };

const server = createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(url.pathname);
  try {
    if (pathname === '/api/store-catalog' && req.method === 'GET') {
      await refreshRemoteCatalog();
      await refreshRemoteSettings();
      return json(res, 200, catalogWithPrices(false));
    }
    if (pathname === '/api/order-inquiries' && req.method === 'POST') return await handleOrderInquiry(req, res);
    const inquiryRoute = pathname.match(/^\/api\/admin\/inquiries\/([A-Z0-9-]+)$/i);
    if (inquiryRoute && req.method === 'PUT') return await handleInquiryStatusUpdate(req, res, inquiryRoute[1]);

    if (pathname === '/api/admin/session' && req.method === 'GET') return json(res, 200, { configured: adminConfigured(), authenticated: adminSessionValid(req) });
    if (pathname === '/api/admin/login' && req.method === 'POST') return await handleAdminLogin(req, res);
    if (pathname === '/api/admin/products' && req.method === 'POST') return await handleAdminProductCreate(req, res);
    const productAdminRoute = pathname.match(/^\/api\/admin\/products\/([a-z0-9-]+)$/);
    if (productAdminRoute && req.method === 'DELETE') return await handleAdminProductDelete(req, res, productAdminRoute[1]);
    if (pathname === '/api/admin/logout' && req.method === 'POST') {
      if (!requestHasSameOrigin(req)) return json(res, 403, { error: 'Sign-out must come from this site.' });
      res.setHeader('Set-Cookie', 'subify_admin=; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=0');
      return json(res, 200, { authenticated: false });
    }
    if (pathname === '/api/admin/dashboard' && req.method === 'GET') {
      if (!adminSessionValid(req)) return json(res, 401, { error: 'Please sign in to view the store dashboard.' });
      await refreshRemoteState();
      return json(res, 200, adminDashboard());
    }
    if (pathname === '/api/admin/dashboard' && req.method === 'PUT') return await handleAdminSettingsSave(req, res);

    const paymentRoute = pathname.match(/^\/api\/payments\/(esewa|khalti|connectips)$/);
    if (req.method === 'POST' && paymentRoute) return json(res, 410, { error: 'Website payments are turned off. Please send an order request and agree the price with Subify Nepal by message.' });

    const orderRoute = pathname.match(/^\/api\/orders\/([A-Z0-9]+)$/i);
    if (req.method === 'GET' && orderRoute) {
      await refreshRemoteOrders();
      const order = orders[orderRoute[1]];
      if (!order) return json(res, 404, { error: 'Order not found.' });
      await verifyOrder(order);
      return json(res, 200, publicOrder(order));
    }

    const returnRoute = pathname.match(/^\/payment\/return\/(esewa|khalti|connectips)$/);
    if (req.method === 'GET' && returnRoute) {
      await refreshRemoteOrders();
      return await handleProviderReturn(req, res, returnRoute[1], url);
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed.' });
    const relative = pathname === '/' ? 'index.html' : pathname === '/admin' ? 'admin.html' : pathname.replace(/^\/+/, '');
    if (relative.startsWith('.') || ['store-settings.json', 'orders.json', 'order-inquiries.json'].includes(relative)) return json(res, 404, { error: 'Not found.' });
    const filePath = path.resolve(OUTPUTS, relative);
    if (!filePath.startsWith(`${OUTPUTS}${path.sep}`)) return json(res, 404, { error: 'Not found.' });
    let content;
    try { content = await readFile(filePath); } catch { return json(res, 404, { error: 'Page not found.' }); }
    res.writeHead(200, { 'Content-Type': mime[path.extname(filePath)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', ...(path.basename(filePath) === 'admin.html' ? { 'Cache-Control': 'no-store' } : {}) });
    if (req.method === 'HEAD') return res.end();
    res.end(content);
  } catch {
    if (!res.headersSent) json(res, 500, { error: 'The store server hit an unexpected error.' });
    else res.end();
  }
});

server.listen(PORT, process.env.VERCEL ? '0.0.0.0' : '127.0.0.1', () => console.log(`Subify Nepal order request site running at http://localhost:${PORT}`));
