/*
 * PREVIEW MODE
 * When the Node + MySQL backend is not reachable (for example you opened the pages with VS Code
 * Live Server), this file answers the site's /api/... calls from your browser's own storage, so
 * the whole flow still works: menu, pre-order, receipt upload, admin confirmation, codes.
 *
 * Preview data lives in THIS browser only and is NOT secure. For the real thing, run `npm start`
 * (see README). When the real backend answers, this file does nothing.
 */
(function () {
  'use strict';
  if (window.__cpMock) return;
  window.__cpMock = true;

  const realFetch = window.fetch.bind(window);
  const KEY = 'cp_demo_db_v1';
  const DEMO_PASSWORD = 'admin1234';
  const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const PAID = ['confirmed', 'preparing', 'ready', 'completed'];
  const UNPAID = ['awaiting_payment', 'receipt_submitted'];
  const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

  /* ---------- are we talking to a real backend? ---------- */
  let modePromise;
  function detect() {
    if (!modePromise) {
      modePromise = (async () => {
        try {
          const r = await realFetch('api/public', { cache: 'no-store' });
          if (r.ok && (r.headers.get('content-type') || '').includes('json')) return 'real';
        } catch (e) { /* no backend */ }
        window.CP_DEMO = true;
        return 'demo';
      })();
    }
    return modePromise;
  }

  window.fetch = async function (input, init) {
    let u;
    try { u = new URL(typeof input === 'string' ? input : input.url, location.href); } catch (e) { return realFetch(input, init); }
    const i = u.pathname.indexOf('/api/');
    if (i < 0 || u.protocol !== location.protocol) return realFetch(input, init);
    if ((await detect()) === 'real') return realFetch(input, init);
    try {
      return await handle(u.pathname.slice(i), u.searchParams, init || {});
    } catch (e) {
      if (e && e.quota) return json({ error: 'The preview storage in this browser is full. Remove some photos or clear the preview data (see README).' }, 507);
      console.error(e);
      return json({ error: 'Something went wrong in preview mode.' }, 500);
    }
  };

  /* ---------- storage (falls back to memory if the browser blocks it) ---------- */
  let mem = null;
  function readRaw() { try { return localStorage.getItem(KEY); } catch (e) { return mem; } }
  function writeRaw(s) {
    try { localStorage.setItem(KEY, s); } catch (e) {
      if (e && /quota/i.test(e.name + e.message)) { const q = new Error('quota'); q.quota = true; throw q; }
      mem = s;
    }
  }
  function randHex(n) { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(b => b.toString(16).padStart(2, '0')).join(''); }
  function load() {
    let d = null;
    try { d = JSON.parse(readRaw()); } catch (e) { /* fresh */ }
    if (!d) {
      d = JSON.parse(JSON.stringify(window.CP_SEED || { settings: {}, categories: [], menu: [], gallery: [] }));
      d.orders = []; d.files = {}; d.secret = randHex(32);
      save(d);
    }
    return d;
  }
  function save(d) { writeRaw(JSON.stringify(d)); }
  window.CP_resetPreview = () => { try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } mem = null; location.reload(); };

  /* ---------- helpers ---------- */
  const json = (data, status) => new Response(JSON.stringify(data), { status: status || 200, headers: { 'Content-Type': 'application/json' } });
  const bad = (msg, code) => json({ error: msg }, code || 400);
  const clean = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  function rnd(len) { const a = new Uint8Array(len); crypto.getRandomValues(a); return [...a].map(b => ALPHA[b % 32]).join(''); }
  function normPhone(p) {
    const d = String(p || '').replace(/[^\d]/g, '');
    if (d.startsWith('234') && d.length === 13) return d;
    if (d.startsWith('0') && d.length === 11) return '234' + d.slice(1);
    if (d.length === 10) return '234' + d;
    return null;
  }
  const samePhone = (a, b) => !!a && !!b && String(a).slice(-10) === String(b).slice(-10);
  function arrivalEpoch(date, time) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date), t = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
    if (!m || !t) return null;
    const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +t[1], +t[2]);
    if (new Date(ms).getUTCMonth() !== +m[2] - 1) return null;
    return ms - 3600000;
  }
  const isAdmin = () => { try { return sessionStorage.getItem('cp_demo_admin') === '1'; } catch (e) { return !!window.__cpAdmin; } };
  function setAdmin(on) { try { on ? sessionStorage.setItem('cp_demo_admin', '1') : sessionStorage.removeItem('cp_demo_admin'); } catch (e) { window.__cpAdmin = on; } }

  const enc = s => new TextEncoder().encode(s);
  async function makeCode(o, secret) {
    const msg = `${o.reference}|${o.total}|${o.createdAt}|${o.phone}`;
    let bytes;
    if (window.crypto && crypto.subtle) {
      const key = await crypto.subtle.importKey('raw', enc(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      bytes = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc(msg)));
    } else { // very old browsers: weaker fallback, preview only
      const s = secret + msg; let h = 2166136261; bytes = [];
      for (let k = 0; k < 8; k++) { for (let c = 0; c < s.length; c++) h = Math.imul(h ^ s.charCodeAt(c) ^ k, 16777619); bytes.push((h >>> 0) & 255); }
    }
    let out = '';
    for (let i = 0; i < 8; i++) out += ALPHA[bytes[i] % 32];
    return `CP-${out.slice(0, 4)}-${out.slice(4)}`;
  }

  function publicSettings(s) {
    return { name: s.name, tagline: s.tagline, address: s.address, landmark: s.landmark, mapQuery: s.mapQuery, hours: s.hours, leadMinutes: s.leadMinutes, announcement: s.announcement, contacts: s.contacts };
  }
  function orderView(o, d) {
    const paid = PAID.includes(o.status);
    const v = {
      reference: o.reference, status: o.status, name: o.name, orderType: o.orderType, arrivalDate: o.arrivalDate, arrivalTime: o.arrivalTime,
      reserveTable: o.reserveTable, partySize: o.partySize, note: o.note, items: o.items, total: o.total, createdAt: o.createdAt,
      rejectReason: o.rejectReason || '', receiptCount: o.receipts.length, confirmationCode: paid ? o.confirmationCode : null,
      confirmedAt: paid ? o.confirmedAt : null, restaurant: { name: d.settings.name, address: d.settings.address, landmark: d.settings.landmark }
    };
    if (UNPAID.includes(o.status)) v.bank = d.settings.bank;
    return v;
  }
  const findOrder = (d, ref) => d.orders.find(o => o.reference === String(ref || '').toUpperCase().trim());
  const hist = (o, status, note) => o.history.push({ status, at: Date.now(), note: note || '' });

  /* ---------- files: downscale photos so they fit in browser storage ---------- */
  function readAsDataUrl(file) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Could not read that file.')); r.readAsDataURL(file); });
  }
  async function shrinkImage(file, maxDim, quality) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('That image could not be read.')); i.src = url; });
      const k = Math.min(1, maxDim / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', quality);
    } finally { URL.revokeObjectURL(url); }
  }
  function dataUrlToBlobUrl(dataUrl) {
    const [head, b64] = dataUrl.split(',');
    const mime = /data:([^;]+)/.exec(head)[1];
    const bin = atob(b64); const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return URL.createObjectURL(new Blob([arr], { type: mime }));
  }
  const IMG_OK = ['image/jpeg', 'image/png', 'image/webp'];

  /* ---------- menu validation ---------- */
  function parseDish(b) {
    const name = clean(b.name, 80); if (!name) return { error: 'Dish name is required.' };
    const price = Number(b.price);
    if (!Number.isInteger(price) || price < 0 || price > 1000000) return { error: 'Price must be a whole number in naira.' };
    const category = clean(b.category, 40); if (!category) return { error: 'Choose or type a category.' };
    const image = String(b.image || '').trim();
    if (image && !/^(https?:\/\/|data:image\/)/i.test(image)) return { error: 'Image must be an uploaded file or an http(s) link.' };
    const from = String(b.availableFrom || ''), to = String(b.availableTo || '');
    if ((from || to) && !(HHMM.test(from) && HHMM.test(to) && from < to)) return { error: 'Serving window needs a valid start time before the end time, or leave both empty.' };
    return { value: { name, description: clean(b.description, 220), price, category, image, available: b.available !== false, featured: !!b.featured, availableFrom: from, availableTo: to } };
  }
  const ensureCat = (d, c) => { if (!d.categories.includes(c)) d.categories.push(c); };

  /* ---------- the routes ---------- */
  async function handle(route, q, init) {
    const method = (init.method || 'GET').toUpperCase();
    let body = init.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
    const form = body instanceof FormData ? body : null;
    body = form ? {} : (body || {});
    const d = load();
    let m;

    if (route === '/api/public' && method === 'GET') {
      return json({ settings: publicSettings(d.settings), categories: d.categories, menu: d.menu, gallery: d.gallery });
    }

    /* ----- customers ----- */
    if (route === '/api/orders' && method === 'POST') {
      const s = d.settings, b = body;
      const name = clean(b.name, 80); if (name.length < 2) return bad('Please enter your full name.');
      const phone = normPhone(b.phone); if (!phone) return bad('Enter a valid Nigerian phone number, for example 08012345678.');
      const email = clean(b.email, 120);
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad('That email address does not look right.');
      const orderType = b.orderType === 'pickup' ? 'pickup' : 'dine_in';
      const date = String(b.arrivalDate || ''), time = String(b.arrivalTime || '');
      const ms = arrivalEpoch(date, time); if (ms == null) return bad('Choose a valid arrival date and time.');
      if (time < s.hours.open || time > s.hours.close) return bad(`We are open from ${s.hours.open} to ${s.hours.close}. Choose a time inside opening hours.`);
      const now = Date.now();
      if (ms < now + s.leadMinutes * 60000) return bad(`Choose an arrival time at least ${s.leadMinutes} minutes from now.`);
      if (ms > now + 14 * 86400000) return bad('You can pre-order up to 14 days ahead.');
      if (!Array.isArray(b.items) || !b.items.length) return bad('Your order is empty.');
      const merged = new Map();
      for (const l of b.items) {
        const qty = Number(l && l.qty);
        if (!l || typeof l.id !== 'string' || !Number.isInteger(qty) || qty < 1 || qty > 20) return bad('One of the items in your order is invalid.');
        merged.set(l.id, (merged.get(l.id) || 0) + qty);
      }
      const items = []; let total = 0;
      for (const [id, qty] of merged) {
        const it = d.menu.find(x => x.id === id);
        if (!it) return bad('An item in your cart is no longer on the menu. Please refresh and try again.');
        if (!it.available) return bad(`${it.name} is sold out right now. Remove it and try again.`);
        if (it.availableFrom && it.availableTo && (time < it.availableFrom || time > it.availableTo)) return bad(`${it.name} is only served between ${it.availableFrom} and ${it.availableTo}. Remove it or pick another arrival time.`);
        if (qty > 20) return bad('Maximum of 20 per item.');
        items.push({ id: it.id, name: it.name, price: it.price, qty }); total += it.price * qty;
      }
      const reserveTable = !!b.reserveTable && orderType === 'dine_in';
      let partySize = 0;
      if (reserveTable) { partySize = Number(b.partySize); if (!Number.isInteger(partySize) || partySize < 1 || partySize > 30) return bad('Party size must be between 1 and 30.'); }
      let reference; do { reference = 'CP-' + rnd(6); } while (d.orders.some(o => o.reference === reference));
      const o = {
        reference, name, phone, email, orderType, arrivalDate: date, arrivalTime: time, arrivalAt: ms, reserveTable, partySize, note: clean(b.note, 300), items, total,
        status: 'awaiting_payment', receipts: [], rejectReason: '', confirmationCode: null, confirmedAt: null, history: [], createdAt: now
      };
      hist(o, 'awaiting_payment', 'Order placed');
      d.orders.push(o); save(d);
      return json({ order: orderView(o, d) });
    }

    if ((m = /^\/api\/orders\/([^/]+)$/.exec(route)) && method === 'GET') {
      const o = findOrder(d, decodeURIComponent(m[1]));
      if (!o || !samePhone(o.phone, normPhone(q.get('phone')))) return bad('No order found with those details.', 404);
      return json({ order: orderView(o, d) });
    }

    if ((m = /^\/api\/orders\/([^/]+)\/receipt$/.exec(route)) && method === 'POST') {
      const o = findOrder(d, decodeURIComponent(m[1]));
      if (!o || !form || !samePhone(o.phone, normPhone(form.get('phone')))) return bad('No order found with those details.', 404);
      if (!UNPAID.includes(o.status)) return bad('This order no longer needs a receipt.');
      const f = form.get('receipt');
      if (!f || !f.size) return bad('Choose your payment receipt first (photo, screenshot or PDF).');
      if (o.receipts.length >= 5) return bad('You have reached the receipt limit for this order. Please call us.');
      if (f.size > 5 * 1024 * 1024) return bad('That file is too big. The limit is 5 MB.');
      let dataUrl, mime;
      if (f.type === 'application/pdf') {
        if (f.size > 700 * 1024) return bad('In preview mode PDF receipts must be under 700 KB. Upload a screenshot or photo instead.');
        dataUrl = await readAsDataUrl(f); mime = 'application/pdf';
      } else if (IMG_OK.includes(f.type)) { dataUrl = await shrinkImage(f, 1000, 0.72); mime = 'image/jpeg'; }
      else return bad('Only JPG, PNG, WebP or PDF files are accepted.');
      const id = 'r_' + randHex(6);
      d.files[id] = dataUrl;
      o.receipts.push({ id, mime, uploadedAt: Date.now(), payerName: clean(form.get('payerName'), 80), bankUsed: clean(form.get('bankUsed'), 60) });
      o.status = 'receipt_submitted'; o.rejectReason = ''; hist(o, 'receipt_submitted', 'Receipt uploaded');
      save(d);
      return json({ order: orderView(o, d) });
    }

    /* ----- admin ----- */
    if (route === '/api/admin/login' && method === 'POST') {
      if (body.password !== DEMO_PASSWORD) return bad('Wrong password.', 401);
      setAdmin(true); return json({ ok: true, defaultPassword: false });
    }
    if (route === '/api/admin/logout' && method === 'POST') { setAdmin(false); return json({ ok: true }); }
    if (route.startsWith('/api/admin/') && !isAdmin()) return bad('Please sign in.', 401);
    if (route === '/api/admin/me') return json({ ok: true, defaultPassword: false });

    if (route === '/api/admin/orders' && method === 'GET') {
      return json({
        orders: d.orders.slice(-500).reverse().map(o => ({
          reference: o.reference, name: o.name, phone: o.phone, total: o.total, status: o.status, arrivalDate: o.arrivalDate, arrivalTime: o.arrivalTime,
          arrivalAt: o.arrivalAt, createdAt: o.createdAt, receiptCount: o.receipts.length, itemCount: o.items.reduce((n, i) => n + i.qty, 0), orderType: o.orderType
        }))
      });
    }
    if ((m = /^\/api\/admin\/orders\/([^/]+)$/.exec(route)) && method === 'GET') {
      const o = findOrder(d, decodeURIComponent(m[1])); if (!o) return bad('Order not found.', 404);
      return json({ order: { ...o, receipts: o.receipts.map(r => ({ ...r, url: dataUrlToBlobUrl(d.files[r.id]) })) } });
    }
    if ((m = /^\/api\/admin\/orders\/([^/]+)\/action$/.exec(route)) && method === 'POST') {
      const o = findOrder(d, decodeURIComponent(m[1])); if (!o) return bad('Order not found.', 404);
      const action = String(body.action || ''), reason = clean(body.reason, 200), unpaid = UNPAID.includes(o.status);
      if (action === 'confirm') {
        if (!unpaid) return bad('This order is already confirmed.');
        o.status = 'confirmed'; o.confirmedAt = Date.now(); o.rejectReason = ''; o.confirmationCode = await makeCode(o, d.secret); hist(o, 'confirmed', 'Payment confirmed');
      } else if (action === 'reject') {
        if (!unpaid) return bad('Only unpaid orders can have a receipt rejected.');
        if (!reason) return bad('Give the customer a reason, for example "Amount received is less than the total".');
        o.status = 'awaiting_payment'; o.rejectReason = reason; hist(o, 'awaiting_payment', 'Receipt rejected: ' + reason);
      } else if (['preparing', 'ready', 'completed'].includes(action)) {
        if (!PAID.includes(o.status)) return bad('Confirm payment first.');
        o.status = action; hist(o, action, '');
      } else if (action === 'cancel') {
        if (o.status === 'completed' || o.status === 'cancelled') return bad('This order cannot be cancelled.');
        o.status = 'cancelled'; hist(o, 'cancelled', reason);
      } else return bad('Unknown action.');
      save(d); return json({ ok: true, status: o.status });
    }
    if (route === '/api/admin/verify' && method === 'GET') {
      const code = String(q.get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const f = code.startsWith('CP') && code.length === 10 ? `CP-${code.slice(2, 6)}-${code.slice(6)}` : null;
      const o = f && d.orders.find(x => x.confirmationCode === f);
      if (!o) return json({ valid: false });
      return json({
        valid: (await makeCode(o, d.secret)) === f, status: o.status,
        order: { reference: o.reference, name: o.name, phone: o.phone, total: o.total, items: o.items, arrivalDate: o.arrivalDate, arrivalTime: o.arrivalTime, orderType: o.orderType, partySize: o.partySize }
      });
    }

    if (route === '/api/admin/menu' && method === 'POST') {
      const r = parseDish(body); if (r.error) return bad(r.error);
      const item = { id: 'm_' + randHex(5), ...r.value }; d.menu.push(item); ensureCat(d, item.category); save(d);
      return json({ item, categories: d.categories });
    }
    if ((m = /^\/api\/admin\/menu\/([^/]+)$/.exec(route))) {
      const id = decodeURIComponent(m[1]); const i = d.menu.findIndex(x => x.id === id);
      if (i < 0) return bad('Dish not found.', 404);
      if (method === 'DELETE') { d.menu.splice(i, 1); save(d); return json({ ok: true }); }
      if (method === 'PUT') {
        const r = parseDish(body); if (r.error) return bad(r.error);
        d.menu[i] = { id, ...r.value }; ensureCat(d, r.value.category); save(d);
        return json({ item: d.menu[i], categories: d.categories });
      }
    }
    if (route === '/api/admin/upload' && method === 'POST') {
      const f = form && form.get('image');
      if (!f || !f.size) return bad('Choose an image first.');
      if (!IMG_OK.includes(f.type)) return bad('Only JPG, PNG or WebP images are accepted.');
      return json({ url: await shrinkImage(f, 900, 0.78) });
    }
    if (route === '/api/admin/gallery' && method === 'PUT') {
      const g = body.gallery;
      if (!Array.isArray(g) || g.length > 40 || g.some(u => typeof u !== 'string' || !/^(https?:\/\/|data:image\/)/i.test(u))) return bad('Gallery must be a list of up to 40 image links.');
      d.gallery = g; save(d); return json({ gallery: g });
    }
    if (route === '/api/admin/settings' && method === 'GET') return json({ settings: d.settings });
    if (route === '/api/admin/settings' && method === 'PUT') {
      const b = body, s = d.settings, next = { ...s };
      for (const [k, max] of [['name', 60], ['tagline', 160], ['address', 200], ['landmark', 120], ['mapQuery', 200]]) {
        if (b[k] !== undefined) {
          const v = clean(b[k], max);
          if (!v && (k === 'name' || k === 'address')) return bad(`${k === 'name' ? 'Restaurant name' : 'Address'} cannot be empty.`);
          next[k] = v;
        }
      }
      if (b.hours) {
        if (!HHMM.test(b.hours.open) || !HHMM.test(b.hours.close) || b.hours.open >= b.hours.close) return bad('Opening hours are not valid.');
        next.hours = { open: b.hours.open, close: b.hours.close };
      }
      if (b.leadMinutes !== undefined) {
        const n = Number(b.leadMinutes);
        if (!Number.isInteger(n) || n < 0 || n > 720) return bad('Minimum preparation time must be between 0 and 720 minutes.');
        next.leadMinutes = n;
      }
      if (b.bank) {
        next.bank = { bankName: clean(b.bank.bankName, 60), accountNumber: clean(b.bank.accountNumber, 20), accountName: clean(b.bank.accountName, 80) };
        if (!next.bank.bankName || !next.bank.accountNumber || !next.bank.accountName) return bad('Fill in all three bank fields.');
      }
      if (Array.isArray(b.announcement)) {
        next.announcement = b.announcement.map(x => clean(x, 140)).filter(Boolean).slice(0, 10);
        if (!next.announcement.length) next.announcement = [next.name];
      }
      if (Array.isArray(b.contacts)) {
        next.contacts = b.contacts.slice(0, 10).map(c => ({ role: clean(c.role, 50), name: clean(c.name, 60), phone: clean(c.phone, 25), whatsapp: !!c.whatsapp })).filter(c => c.role && c.phone);
      }
      d.settings = next; save(d); return json({ settings: next });
    }

    return bad('Not found.', 404);
  }
})();
