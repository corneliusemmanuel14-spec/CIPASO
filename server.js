'use strict';

const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const path = require('path');
const { pool, tx, init, defaultSettings } = require('./db');

const PORT = Number(process.env.PORT) || 3000;
// Set PREVIEW_MODE=true on Render to serve the website without connecting to MySQL.
// The browser-side mock API then supplies demo data from localStorage.
const PREVIEW_MODE = String(process.env.PREVIEW_MODE || '').toLowerCase() === 'true';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin1234';
const USING_DEFAULT_PASSWORD = !process.env.ADMIN_PASSWORD;
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 chars, no I or O
const LAGOS_OFFSET = 3600000; // Nigeria is UTC+1 all year
const PAID = ['confirmed', 'preparing', 'ready', 'completed'];
const UNPAID = ['awaiting_payment', 'receipt_submitted'];
let SECRET = '';

/* ------------------------------------------------------------------- helpers */
const bad = (res, msg, code) => res.status(code || 400).json({ error: msg });
const cleanText = (v, max) =>
  String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

function randomString(len) {
  let s = '';
  for (let i = 0; i < len; i++) s += ALPHA[crypto.randomInt(ALPHA.length)];
  return s;
}

function normPhone(p) {
  const d = String(p || '').replace(/[^\d]/g, '');
  if (d.startsWith('234') && d.length === 13) return d;
  if (d.startsWith('0') && d.length === 11) return '234' + d.slice(1);
  if (d.length === 10) return '234' + d;
  return null;
}
const samePhone = (a, b) => !!a && !!b && String(a).slice(-10) === String(b).slice(-10);

function arrivalEpoch(date, time) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!m || !t) return null;
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +t[1], +t[2]);
  if (new Date(ms).getUTCMonth() !== +m[2] - 1) return null; // e.g. 31 Feb
  return ms - LAGOS_OFFSET;
}

function limiter(max, windowMs) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  }, windowMs).unref();
  return (req, res, next) => {
    const now = Date.now();
    let v = hits.get(req.ip);
    if (!v || v.reset < now) { v = { n: 0, reset: now + windowMs }; hits.set(req.ip, v); }
    if (++v.n > max) return bad(res, 'Too many attempts. Please wait a few minutes and try again.', 429);
    next();
  };
}

function sniff(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: 'png', mime: 'image/png' };
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return { ext: 'pdf', mime: 'application/pdf' };
  return null;
}

// Unforgeable confirmation code: an HMAC of the order made with a secret that only lives on the server.
function makeCode(o) {
  const h = crypto.createHmac('sha256', SECRET).update(`${o.reference}|${o.total}|${o.createdAt}|${o.phone}`).digest();
  let out = '';
  for (let i = 0; i < 8; i++) out += ALPHA[h[i] % 32];
  return `CP-${out.slice(0, 4)}-${out.slice(4)}`;
}

/* ---------------------------------------------------------------- data access */
async function getSettings() {
  const d = defaultSettings();
  const [rows] = await pool.query("SELECT v FROM settings WHERE k = 'main'");
  const s = rows.length ? JSON.parse(rows[0].v) : {};
  return { ...d, ...s, hours: { ...d.hours, ...(s.hours || {}) }, bank: { ...d.bank, ...(s.bank || {}) } };
}
async function putSettings(s) {
  await pool.query("INSERT INTO settings (k, v) VALUES ('main', ?) ON DUPLICATE KEY UPDATE v = VALUES(v)", [JSON.stringify(s)]);
}

const dish = r => ({
  id: r.id, name: r.name, description: r.description, price: r.price, category: r.category, image: r.image,
  available: !!r.available, featured: !!r.featured, availableFrom: r.available_from, availableTo: r.available_to
});
async function getMenu(conn) {
  const [rows] = await (conn || pool).query('SELECT * FROM menu_items ORDER BY position, name');
  return rows.map(dish);
}
async function getCategories(conn) {
  const [rows] = await (conn || pool).query('SELECT name FROM categories ORDER BY position, name');
  return rows.map(r => r.name);
}
async function getGallery() {
  const [rows] = await pool.query('SELECT url FROM gallery ORDER BY position, id');
  return rows.map(r => r.url);
}
async function ensureCategory(conn, name) {
  const [[m]] = await conn.query('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM categories');
  await conn.query('INSERT IGNORE INTO categories (name, position) VALUES (?, ?)', [name, m.p]);
}

async function loadOrder(ref, conn, lock) {
  const c = conn || pool;
  const [rows] = await c.query('SELECT * FROM orders WHERE reference = ?' + (lock ? ' FOR UPDATE' : ''), [String(ref || '').toUpperCase().trim()]);
  if (!rows.length) return null;
  const r = rows[0];
  const [items] = await c.query('SELECT item_id, name, price, qty FROM order_items WHERE reference = ? ORDER BY id', [r.reference]);
  const [receipts] = await c.query('SELECT id, mime, payer_name, bank_used, uploaded_at FROM receipts WHERE reference = ? ORDER BY id', [r.reference]);
  const [history] = await c.query('SELECT status, note, at FROM order_history WHERE reference = ? ORDER BY id', [r.reference]);
  return {
    reference: r.reference, name: r.name, phone: r.phone, email: r.email, orderType: r.order_type,
    arrivalDate: r.arrival_date, arrivalTime: r.arrival_time, arrivalAt: r.arrival_at,
    reserveTable: !!r.reserve_table, partySize: r.party_size, note: r.note, total: r.total, status: r.status,
    rejectReason: r.reject_reason, confirmationCode: r.confirmation_code, confirmedAt: r.confirmed_at, createdAt: r.created_at,
    items: items.map(i => ({ id: i.item_id, name: i.name, price: i.price, qty: i.qty })),
    receipts: receipts.map(x => ({ id: x.id, mime: x.mime, payerName: x.payer_name, bankUsed: x.bank_used, uploadedAt: x.uploaded_at })),
    history: history.map(h => ({ status: h.status, note: h.note, at: h.at }))
  };
}

const addHistory = (conn, ref, status, note) =>
  conn.query('INSERT INTO order_history (reference, status, note, at) VALUES (?,?,?,?)', [ref, status, String(note || '').slice(0, 250), Date.now()]);

function orderView(o, settings) {
  const paid = PAID.includes(o.status);
  const v = {
    reference: o.reference, status: o.status, name: o.name, orderType: o.orderType,
    arrivalDate: o.arrivalDate, arrivalTime: o.arrivalTime, reserveTable: o.reserveTable,
    partySize: o.partySize, note: o.note, items: o.items, total: o.total, createdAt: o.createdAt,
    rejectReason: o.rejectReason || '', receiptCount: o.receipts.length,
    confirmationCode: paid ? o.confirmationCode : null, confirmedAt: paid ? o.confirmedAt : null,
    restaurant: { name: settings.name, address: settings.address, landmark: settings.landmark }
  };
  if (UNPAID.includes(o.status)) v.bank = settings.bank;
  return v;
}

function publicSettings(s) {
  return {
    name: s.name, tagline: s.tagline, address: s.address, landmark: s.landmark, mapQuery: s.mapQuery,
    hours: s.hours, leadMinutes: s.leadMinutes, announcement: s.announcement, contacts: s.contacts
  };
}

/* ------------------------------------------------------------------ the app */
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});
app.use(express.json({ limit: '200kb' }));

// In preview mode, deliberately make API requests unavailable so public/js/mock-api.js
// switches the browser to its built-in demo implementation instead of using MySQL.
if (PREVIEW_MODE) {
  app.use('/api', (req, res) => res.status(503).json({ error: 'Database features are disabled in preview mode.' }));
}

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });

/* --------------------------------------------------------------- public API */
app.get('/api/public', async (req, res) => {
  const [settings, categories, menu, gallery] = await Promise.all([getSettings(), getCategories(), getMenu(), getGallery()]);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ settings: publicSettings(settings), categories, menu, gallery });
});

app.post('/api/orders', limiter(15, 10 * 60 * 1000), async (req, res) => {
  const b = req.body || {};
  const s = await getSettings();

  const name = cleanText(b.name, 80);
  if (name.length < 2) return bad(res, 'Please enter your full name.');
  const phone = normPhone(b.phone);
  if (!phone) return bad(res, 'Enter a valid Nigerian phone number, for example 08012345678.');
  const email = cleanText(b.email, 120);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad(res, 'That email address does not look right.');
  const orderType = b.orderType === 'pickup' ? 'pickup' : 'dine_in';

  const date = String(b.arrivalDate || '');
  const time = String(b.arrivalTime || '');
  const ms = arrivalEpoch(date, time);
  if (ms == null) return bad(res, 'Choose a valid arrival date and time.');
  if (time < s.hours.open || time > s.hours.close) {
    return bad(res, `We are open from ${s.hours.open} to ${s.hours.close}. Choose a time inside opening hours.`);
  }
  const now = Date.now();
  if (ms < now + s.leadMinutes * 60000) return bad(res, `Choose an arrival time at least ${s.leadMinutes} minutes from now.`);
  if (ms > now + 14 * 86400000) return bad(res, 'You can pre-order up to 14 days ahead.');

  if (!Array.isArray(b.items) || !b.items.length) return bad(res, 'Your order is empty.');
  if (b.items.length > 30) return bad(res, 'Too many different items in one order.');
  const merged = new Map();
  for (const line of b.items) {
    const qty = Number(line && line.qty);
    if (!line || typeof line.id !== 'string' || !Number.isInteger(qty) || qty < 1 || qty > 20) {
      return bad(res, 'One of the items in your order is invalid.');
    }
    merged.set(line.id, (merged.get(line.id) || 0) + qty);
  }
  const [dbRows] = await pool.query('SELECT * FROM menu_items WHERE id IN (?)', [[...merged.keys()]]);
  const byId = new Map(dbRows.map(r => [r.id, dish(r)]));
  const items = [];
  let total = 0;
  for (const [id, qty] of merged) {
    const m = byId.get(id);
    if (!m) return bad(res, 'An item in your cart is no longer on the menu. Please refresh and try again.');
    if (!m.available) return bad(res, `${m.name} is sold out right now. Remove it and try again.`);
    if (m.availableFrom && m.availableTo && (time < m.availableFrom || time > m.availableTo)) {
      return bad(res, `${m.name} is only served between ${m.availableFrom} and ${m.availableTo}. Remove it or pick another arrival time.`);
    }
    if (qty > 20) return bad(res, 'Maximum of 20 per item.');
    items.push({ id: m.id, name: m.name, price: m.price, qty });
    total += m.price * qty;
  }
  if (total <= 0) return bad(res, 'Your order total is zero.');

  const reserveTable = !!b.reserveTable && orderType === 'dine_in';
  let partySize = 0;
  if (reserveTable) {
    partySize = Number(b.partySize);
    if (!Number.isInteger(partySize) || partySize < 1 || partySize > 30) return bad(res, 'Party size must be between 1 and 30.');
  }

  const reference = await tx(async c => {
    let ref;
    for (let attempt = 0; ; attempt++) {
      ref = 'CP-' + randomString(6);
      try {
        await c.query(
          `INSERT INTO orders (reference, name, phone, email, order_type, arrival_date, arrival_time, arrival_at, reserve_table, party_size, note, total, status, created_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [ref, name, phone, email, orderType, date, time, ms, reserveTable ? 1 : 0, partySize, cleanText(b.note, 300), total, 'awaiting_payment', now]);
        break;
      } catch (e) {
        if (e.code !== 'CP_DUP_ENTRY' || attempt > 5) throw e;
      }
    }
    for (const i of items) await c.query('INSERT INTO order_items (reference, item_id, name, price, qty) VALUES (?,?,?,?,?)', [ref, i.id, i.name, i.price, i.qty]);
    await addHistory(c, ref, 'awaiting_payment', 'Order placed');
    return ref;
  });
  res.json({ order: orderView(await loadOrder(reference), s) });
});

app.get('/api/orders/:ref', limiter(60, 10 * 60 * 1000), async (req, res) => {
  const o = await loadOrder(req.params.ref);
  if (!o || !samePhone(o.phone, normPhone(req.query.phone))) return bad(res, 'No order found with those details.', 404);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ order: orderView(o, await getSettings()) });
});

app.post('/api/orders/:ref/receipt', limiter(20, 10 * 60 * 1000), upload.single('receipt'), async (req, res) => {
  const o = await loadOrder(req.params.ref);
  if (!o || !samePhone(o.phone, normPhone(req.body && req.body.phone))) return bad(res, 'No order found with those details.', 404);
  if (!UNPAID.includes(o.status)) return bad(res, 'This order no longer needs a receipt.');
  if (!req.file) return bad(res, 'Choose your payment receipt first (photo, screenshot or PDF).');
  if (o.receipts.length >= 5) return bad(res, 'You have reached the receipt limit for this order. Please call us.');
  const kind = sniff(req.file.buffer);
  if (!kind) return bad(res, 'Only JPG, PNG, WebP or PDF files are accepted.');

  const done = await tx(async c => {
    const cur = await loadOrder(o.reference, c, true);
    if (!UNPAID.includes(cur.status)) return false;
    await c.query('INSERT INTO receipts (reference, mime, data, payer_name, bank_used, uploaded_at) VALUES (?,?,?,?,?,?)',
      [cur.reference, kind.mime, req.file.buffer, cleanText(req.body.payerName, 80), cleanText(req.body.bankUsed, 60), Date.now()]);
    await c.query("UPDATE orders SET status = 'receipt_submitted', reject_reason = '' WHERE reference = ?", [cur.reference]);
    await addHistory(c, cur.reference, 'receipt_submitted', 'Receipt uploaded');
    return true;
  });
  if (!done) return bad(res, 'This order no longer needs a receipt.');
  res.json({ order: orderView(await loadOrder(o.reference), await getSettings()) });
});

/* ---------------------------------------------------------------- admin auth */
const sessions = new Map();

function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) { try { out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); } catch { /* ignore */ } }
  });
  return out;
}

function requireAdmin(req, res, next) {
  const t = parseCookies(req).cp_admin;
  const exp = t && sessions.get(t);
  if (!exp || exp < Date.now()) {
    if (t) sessions.delete(t);
    return bad(res, 'Please sign in.', 401);
  }
  next();
}

const sha = s => crypto.createHash('sha256').update(String(s)).digest();

app.post('/api/admin/login', limiter(8, 10 * 60 * 1000), (req, res) => {
  const ok = crypto.timingSafeEqual(sha((req.body && req.body.password) || ''), sha(ADMIN_PASSWORD));
  if (!ok) return bad(res, 'Wrong password.', 401);
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, Date.now() + 12 * 3600 * 1000);
  res.setHeader('Set-Cookie', `cp_admin=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${req.secure ? '; Secure' : ''}`);
  res.json({ ok: true, defaultPassword: USING_DEFAULT_PASSWORD });
});

app.post('/api/admin/logout', (req, res) => {
  const t = parseCookies(req).cp_admin;
  if (t) sessions.delete(t);
  res.setHeader('Set-Cookie', 'cp_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
  res.json({ ok: true });
});

app.get('/api/admin/me', requireAdmin, (req, res) => res.json({ ok: true, defaultPassword: USING_DEFAULT_PASSWORD }));

/* --------------------------------------------------------------- admin orders */
app.get('/api/admin/orders', requireAdmin, async (req, res) => {
  const [rows] = await pool.query(
    `SELECT o.*,
       (SELECT COUNT(*) FROM receipts r WHERE r.reference = o.reference) AS receipt_count,
       (SELECT COALESCE(SUM(qty), 0) FROM order_items i WHERE i.reference = o.reference) AS item_count
     FROM orders o ORDER BY o.created_at DESC LIMIT 500`);
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    orders: rows.map(o => ({
      reference: o.reference, name: o.name, phone: o.phone, total: o.total, status: o.status,
      arrivalDate: o.arrival_date, arrivalTime: o.arrival_time, arrivalAt: o.arrival_at, createdAt: o.created_at,
      receiptCount: Number(o.receipt_count), itemCount: Number(o.item_count), orderType: o.order_type
    }))
  });
});

app.get('/api/admin/orders/:ref', requireAdmin, async (req, res) => {
  const o = await loadOrder(req.params.ref);
  if (!o) return bad(res, 'Order not found.', 404);
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    order: { ...o, receipts: o.receipts.map(r => ({ ...r, url: `/api/admin/orders/${o.reference}/receipt/${r.id}` })) }
  });
});

app.get('/api/admin/orders/:ref/receipt/:id', requireAdmin, async (req, res) => {
  const [rows] = await pool.query('SELECT mime, data FROM receipts WHERE id = ? AND reference = ?', [Number(req.params.id) || 0, String(req.params.ref).toUpperCase()]);
  if (!rows.length) return bad(res, 'Receipt not found.', 404);
  res.setHeader('Content-Type', rows[0].mime);
  res.setHeader('Content-Disposition', 'inline');
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(rows[0].data);
});

app.post('/api/admin/orders/:ref/action', requireAdmin, async (req, res) => {
  const action = String((req.body && req.body.action) || '');
  const reason = cleanText(req.body && req.body.reason, 200);

  const result = await tx(async c => {
    const o = await loadOrder(req.params.ref, c, true);
    if (!o) return { error: 'Order not found.', code: 404 };
    const unpaid = UNPAID.includes(o.status);

    if (action === 'confirm') {
      if (!unpaid) return { error: 'This order is already confirmed.' };
      const code = makeCode(o);
      await c.query("UPDATE orders SET status = 'confirmed', confirmation_code = ?, confirmed_at = ?, reject_reason = '' WHERE reference = ?", [code, Date.now(), o.reference]);
      await addHistory(c, o.reference, 'confirmed', 'Payment confirmed');
      return { status: 'confirmed' };
    }
    if (action === 'reject') {
      if (!unpaid) return { error: 'Only unpaid orders can have a receipt rejected.' };
      if (!reason) return { error: 'Give the customer a reason, for example "Amount received is less than the total".' };
      await c.query("UPDATE orders SET status = 'awaiting_payment', reject_reason = ? WHERE reference = ?", [reason, o.reference]);
      await addHistory(c, o.reference, 'awaiting_payment', 'Receipt rejected: ' + reason);
      return { status: 'awaiting_payment' };
    }
    if (['preparing', 'ready', 'completed'].includes(action)) {
      if (!PAID.includes(o.status)) return { error: 'Confirm payment first.' };
      await c.query('UPDATE orders SET status = ? WHERE reference = ?', [action, o.reference]);
      await addHistory(c, o.reference, action, '');
      return { status: action };
    }
    if (action === 'cancel') {
      if (o.status === 'completed' || o.status === 'cancelled') return { error: 'This order cannot be cancelled.' };
      await c.query("UPDATE orders SET status = 'cancelled' WHERE reference = ?", [o.reference]);
      await addHistory(c, o.reference, 'cancelled', reason);
      return { status: 'cancelled' };
    }
    return { error: 'Unknown action.' };
  });
  if (result.error) return bad(res, result.error, result.code);
  res.json({ ok: true, status: result.status });
});

app.get('/api/admin/verify', requireAdmin, async (req, res) => {
  const code = String(req.query.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const formatted = code.startsWith('CP') && code.length === 10 ? `CP-${code.slice(2, 6)}-${code.slice(6)}` : null;
  if (!formatted) return res.json({ valid: false });
  const [rows] = await pool.query('SELECT reference FROM orders WHERE confirmation_code = ?', [formatted]);
  const o = rows.length && await loadOrder(rows[0].reference);
  if (!o) return res.json({ valid: false });
  const genuine = crypto.timingSafeEqual(Buffer.from(makeCode(o)), Buffer.from(formatted));
  res.json({
    valid: genuine, status: o.status,
    order: { reference: o.reference, name: o.name, phone: o.phone, total: o.total, items: o.items, arrivalDate: o.arrivalDate, arrivalTime: o.arrivalTime, orderType: o.orderType, partySize: o.partySize }
  });
});

/* ----------------------------------------------------------------- admin menu */
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

function parseDish(b) {
  const name = cleanText(b.name, 80);
  if (!name) return { error: 'Dish name is required.' };
  const price = Number(b.price);
  if (!Number.isInteger(price) || price < 0 || price > 1000000) return { error: 'Price must be a whole number in naira.' };
  const category = cleanText(b.category, 40);
  if (!category) return { error: 'Choose or type a category.' };
  const image = String(b.image || '').trim();
  if (image && !/^(https?:\/\/|\/uploads\/)/i.test(image)) return { error: 'Image must be an uploaded file or an http(s) link.' };
  const from = String(b.availableFrom || ''), to = String(b.availableTo || '');
  if ((from || to) && !(HHMM.test(from) && HHMM.test(to) && from < to)) return { error: 'Serving window needs a valid start time before the end time, or leave both empty.' };
  return {
    value: {
      name, description: cleanText(b.description, 220), price, category, image: image.slice(0, 500),
      available: b.available !== false, featured: !!b.featured, availableFrom: from, availableTo: to
    }
  };
}

app.post('/api/admin/menu', requireAdmin, async (req, res) => {
  const r = parseDish(req.body || {});
  if (r.error) return bad(res, r.error);
  const v = r.value;
  const id = 'm_' + crypto.randomBytes(5).toString('hex');
  const categories = await tx(async c => {
    const [[m]] = await c.query('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM menu_items');
    await c.query(
      'INSERT INTO menu_items (id, name, description, price, category, image, available, featured, available_from, available_to, position) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      [id, v.name, v.description, v.price, v.category, v.image, v.available ? 1 : 0, v.featured ? 1 : 0, v.availableFrom, v.availableTo, m.p]);
    await ensureCategory(c, v.category);
    return getCategories(c);
  });
  res.json({ item: { id, ...v }, categories });
});

app.put('/api/admin/menu/:id', requireAdmin, async (req, res) => {
  const r = parseDish(req.body || {});
  if (r.error) return bad(res, r.error);
  const v = r.value;
  const out = await tx(async c => {
    const [u] = await c.query(
      'UPDATE menu_items SET name=?, description=?, price=?, category=?, image=?, available=?, featured=?, available_from=?, available_to=? WHERE id=?',
      [v.name, v.description, v.price, v.category, v.image, v.available ? 1 : 0, v.featured ? 1 : 0, v.availableFrom, v.availableTo, req.params.id]);
    if (!u.affectedRows) {
      const [ex] = await c.query('SELECT 1 FROM menu_items WHERE id = ?', [req.params.id]);
      if (!ex.length) return null;
    }
    await ensureCategory(c, v.category);
    return getCategories(c);
  });
  if (!out) return bad(res, 'Dish not found.', 404);
  res.json({ item: { id: req.params.id, ...v }, categories: out });
});

app.delete('/api/admin/menu/:id', requireAdmin, async (req, res) => {
  const [d] = await pool.query('DELETE FROM menu_items WHERE id = ?', [req.params.id]);
  if (!d.affectedRows) return bad(res, 'Dish not found.', 404);
  res.json({ ok: true });
});

app.post('/api/admin/upload', requireAdmin, upload.single('image'), async (req, res) => {
  if (!req.file) return bad(res, 'Choose an image first.');
  const kind = sniff(req.file.buffer);
  if (!kind || kind.ext === 'pdf') return bad(res, 'Only JPG, PNG or WebP images are accepted.');
  const id = crypto.randomBytes(12).toString('hex');
  await pool.query('INSERT INTO uploads (id, mime, data, created_at) VALUES (?,?,?,?)', [id, kind.mime, req.file.buffer, Date.now()]);
  res.json({ url: `/uploads/${id}.${kind.ext}` });
});

app.get('/uploads/:file', async (req, res) => {
  const id = String(req.params.file).split('.')[0];
  if (!/^[a-f0-9]{24}$/.test(id)) return res.status(404).end();
  const [rows] = await pool.query('SELECT mime, data FROM uploads WHERE id = ?', [id]);
  if (!rows.length) return res.status(404).end();
  res.setHeader('Content-Type', rows[0].mime);
  res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
  res.send(rows[0].data);
});

app.put('/api/admin/gallery', requireAdmin, async (req, res) => {
  const g = req.body && req.body.gallery;
  if (!Array.isArray(g) || g.length > 40 || g.some(u => typeof u !== 'string' || u.length > 500 || !/^(https?:\/\/|\/uploads\/)/i.test(u))) {
    return bad(res, 'Gallery must be a list of up to 40 image links.');
  }
  await tx(async c => {
    await c.query('DELETE FROM gallery');
    for (let i = 0; i < g.length; i++) await c.query('INSERT INTO gallery (url, position) VALUES (?, ?)', [g[i], i]);
  });
  res.json({ gallery: await getGallery() });
});

app.get('/api/admin/settings', requireAdmin, async (req, res) => {
  res.json({ settings: await getSettings() });
});

app.put('/api/admin/settings', requireAdmin, async (req, res) => {
  const b = req.body || {};
  const s = await getSettings();
  const next = { ...s };
  for (const [k, max] of [['name', 60], ['tagline', 160], ['address', 200], ['landmark', 120], ['mapQuery', 200]]) {
    if (b[k] !== undefined) {
      const v = cleanText(b[k], max);
      if (!v && (k === 'name' || k === 'address')) return bad(res, `${k === 'name' ? 'Restaurant name' : 'Address'} cannot be empty.`);
      next[k] = v;
    }
  }
  if (b.hours) {
    if (!HHMM.test(b.hours.open) || !HHMM.test(b.hours.close) || b.hours.open >= b.hours.close) return bad(res, 'Opening hours are not valid.');
    next.hours = { open: b.hours.open, close: b.hours.close };
  }
  if (b.leadMinutes !== undefined) {
    const n = Number(b.leadMinutes);
    if (!Number.isInteger(n) || n < 0 || n > 720) return bad(res, 'Minimum preparation time must be between 0 and 720 minutes.');
    next.leadMinutes = n;
  }
  if (b.bank) {
    next.bank = {
      bankName: cleanText(b.bank.bankName, 60),
      accountNumber: cleanText(b.bank.accountNumber, 20),
      accountName: cleanText(b.bank.accountName, 80)
    };
    if (!next.bank.bankName || !next.bank.accountNumber || !next.bank.accountName) return bad(res, 'Fill in all three bank fields.');
  }
  if (Array.isArray(b.announcement)) {
    next.announcement = b.announcement.map(x => cleanText(x, 140)).filter(Boolean).slice(0, 10);
    if (!next.announcement.length) next.announcement = [next.name];
  }
  if (Array.isArray(b.contacts)) {
    next.contacts = b.contacts.slice(0, 10).map(c => ({
      role: cleanText(c.role, 50), name: cleanText(c.name, 60), phone: cleanText(c.phone, 25), whatsapp: !!c.whatsapp
    })).filter(c => c.role && c.phone);
  }
  await putSettings(next);
  res.json({ settings: next });
});

/* ------------------------------------------------------------------- statics */
app.get('/healthz', async (req, res) => {
  try { await pool.query('SELECT 1'); res.type('text').send('ok'); } catch (e) { res.status(503).type('text').send('database down'); }
});
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'], maxAge: '1h' }));
app.use('/api', (req, res) => bad(res, 'Not found.', 404));
app.use((req, res) => res.status(404).sendFile(path.join(__dirname, 'public', '404.html')));

app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (err instanceof multer.MulterError) {
    return bad(res, err.code === 'LIMIT_FILE_SIZE' ? 'That file is too big. The limit is 5 MB.' : 'Upload failed. Please try again.');
  }
  if (err && err.type === 'entity.parse.failed') return bad(res, 'Bad request.');
  console.error(err);
  bad(res, 'Something went wrong on our side. Please try again.', 500);
});

function startServer() {
  app.listen(PORT, () => {
    console.log(`\n  CIPASO is running on http://localhost:${PORT}`);
    console.log(`  Admin dashboard:          http://localhost:${PORT}/admin`);
    if (PREVIEW_MODE) {
      console.log('  PREVIEW MODE is enabled: MySQL is not used; demo data is stored in each visitor browser.');
    } else if (USING_DEFAULT_PASSWORD) {
      console.log('\n  WARNING: ADMIN_PASSWORD is not set, so the admin password is "admin1234".');
      console.log('  Set a strong one in your .env file before going live.\n');
    }
  });
}

if (PREVIEW_MODE) {
  // Do not initialize the database for a client-facing visual/demo deployment.
  startServer();
} else {
  init().then(({ secret }) => {
    SECRET = secret;
    startServer();
  }).catch(e => { console.error('Startup failed:', e); process.exit(1); });
}
