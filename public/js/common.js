/* Shared front-end code: header, animated banner, cart, footer, helpers. */
(function () {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const naira = n => '₦' + Number(n || 0).toLocaleString('en-NG');
  const telHref = p => 'tel:' + String(p).replace(/[^\d+]/g, '');
  const waHref = p => {
    let d = String(p).replace(/[^\d]/g, '');
    if (d.startsWith('0')) d = '234' + d.slice(1);
    return 'https://wa.me/' + d;
  };

  async function api(path, opts) {
    const o = Object.assign({ credentials: 'same-origin' }, opts || {});
    if (o.json !== undefined) {
      o.method = o.method || 'POST';
      o.headers = Object.assign({ 'Content-Type': 'application/json' }, o.headers || {});
      o.body = JSON.stringify(o.json);
      delete o.json;
    }
    let r;
    try { r = await fetch(path, o); } catch (e) {
      throw new Error('Cannot reach the server. Check your internet connection and try again.');
    }
    let data = null;
    try { data = await r.json(); } catch (e) { /* not json */ }
    if (!r.ok) {
      const err = new Error((data && data.error) || 'Something went wrong. Please try again.');
      err.status = r.status;
      throw err;
    }
    return data;
  }

  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } }
  };

  /* ---------- cart ---------- */
  const cart = {
    get() { return store.get('cp_cart', {}); },
    set(id, qty) {
      const c = cart.get();
      qty = Math.max(0, Math.min(20, qty));
      if (qty) c[id] = qty; else delete c[id];
      store.set('cp_cart', c);
      document.dispatchEvent(new CustomEvent('ak:cart'));
    },
    add(id, n) { cart.set(id, (cart.get()[id] || 0) + n); },
    clear() { store.set('cp_cart', {}); document.dispatchEvent(new CustomEvent('ak:cart')); },
    count() { return Object.values(cart.get()).reduce((a, b) => a + b, 0); }
  };

  /* ---------- time helpers (Nigeria is UTC+1 all year) ---------- */
  function lagosDate(offsetDays) {
    return new Date(Date.now() + 3600000 + (offsetDays || 0) * 86400000).toISOString().slice(0, 10);
  }
  function slotList(settings, date) {
    if (!date) return [];
    const [oh, om] = settings.hours.open.split(':').map(Number);
    const [ch, cm] = settings.hours.close.split(':').map(Number);
    const y = +date.slice(0, 4), mo = +date.slice(5, 7) - 1, d = +date.slice(8, 10);
    const out = [];
    for (let m = oh * 60 + om; m <= ch * 60 + cm; m += 15) {
      const ms = Date.UTC(y, mo, d, Math.floor(m / 60), m % 60) - 3600000;
      if (ms >= Date.now() + settings.leadMinutes * 60000) {
        out.push(String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'));
      }
    }
    return out;
  }
  function fmtTime(t) {
    if (!t) return '';
    const [h, m] = t.split(':').map(Number);
    return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
  }
  function fmtDate(d) {
    if (!d) return '';
    const [y, m, dd] = d.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, dd)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }
  function fmtStamp(ms) {
    return new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Africa/Lagos' });
  }

  function arrivalPicker(dateEl, timeEl, settings, onChange) {
    dateEl.min = lagosDate(0);
    dateEl.max = lagosDate(14);
    const saved = store.get('cp_booking', {});
    dateEl.value = saved.date && saved.date >= dateEl.min && saved.date <= dateEl.max ? saved.date : '';

    function fill() {
      const d = dateEl.value;
      if (!d) { timeEl.disabled = true; timeEl.innerHTML = '<option value="">Pick a date first</option>'; return; }
      const slots = slotList(settings, d);
      if (!slots.length) { timeEl.disabled = true; timeEl.innerHTML = '<option value="">No times left, pick another date</option>'; return; }
      timeEl.disabled = false;
      timeEl.innerHTML = '<option value="">Select time</option>' + slots.map(t => `<option value="${t}">${fmtTime(t)}</option>`).join('');
      const cur = store.get('cp_booking', {}).time;
      if (cur && slots.includes(cur)) timeEl.value = cur;
    }
    function persist() {
      store.set('cp_booking', { date: dateEl.value, time: timeEl.value });
      if (onChange) onChange({ date: dateEl.value, time: timeEl.value });
    }
    dateEl.addEventListener('change', () => { store.set('cp_booking', { date: dateEl.value, time: '' }); fill(); persist(); });
    timeEl.addEventListener('change', persist);
    fill();
    return { get: () => ({ date: dateEl.value, time: timeEl.value }) };
  }

  /* ---------- menu helpers ---------- */
  function itemState(item, time) {
    if (!item.available) return { ok: false, msg: 'Sold out' };
    if (item.availableFrom && item.availableTo && time && (time < item.availableFrom || time > item.availableTo)) {
      return { ok: false, msg: `Served ${fmtTime(item.availableFrom)} to ${fmtTime(item.availableTo)} only` };
    }
    return { ok: true };
  }

  function controlHTML(item, time) {
    const st = itemState(item, time);
    if (!st.ok) return `<span class="off-note">${esc(st.msg)}</span>`;
    const q = cart.get()[item.id] || 0;
    if (!q) return `<button class="btn btn-sm" data-act="add" data-id="${esc(item.id)}">Add</button>`;
    return `<div class="stepper"><button data-act="dec" data-id="${esc(item.id)}" aria-label="Remove one">−</button><span>${q}</span><button data-act="inc" data-id="${esc(item.id)}" aria-label="Add one">+</button></div>`;
  }

  function dishCard(item, time) {
    const st = itemState(item, time);
    return `<article class="dish ${st.ok ? '' : 'is-off'}" data-id="${esc(item.id)}">
      <div class="dish-img">${item.image ? `<img loading="lazy" src="${esc(item.image)}" alt="${esc(item.name)}">` : ''}${item.featured ? '<span class="tag">Popular</span>' : ''}</div>
      <div class="dish-body"><h3>${esc(item.name)}</h3><p>${esc(item.description)}</p>
      <div class="dish-foot"><span class="price">${naira(item.price)}</span><div class="dish-ctl">${controlHTML(item, time)}</div></div></div></article>`;
  }

  function bindDishCards(root) {
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const id = b.dataset.id;
      if (b.dataset.act === 'dec') cart.add(id, -1); else cart.add(id, 1);
    });
  }

  function refreshControls() {
    const data = CP._data;
    if (!data) return;
    const time = store.get('cp_booking', {}).time;
    $$('.dish[data-id]').forEach(el => {
      const item = data.menu.find(m => m.id === el.dataset.id);
      const ctl = $('.dish-ctl', el);
      if (item && ctl) ctl.innerHTML = controlHTML(item, time);
    });
  }

  document.addEventListener('error', e => {
    if (e.target && e.target.tagName === 'IMG') e.target.classList.add('broken');
  }, true);

  /* ---------- toast ---------- */
  let toastTimer;
  function toast(msg) {
    let t = $('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); toast('Copied'); }
    catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast('Copied'); } catch (e2) { toast('Press and hold to copy'); }
      ta.remove();
    }
  }

  /* ---------- site chrome ---------- */
  const NAV = [
    ['index.html', 'index.html', 'Home'], ['menu', 'menu.html', 'Menu'], ['order', 'order.html', 'Checkout'],
    ['track', 'track.html', 'Track Order'], ['gallery', 'gallery.html', 'Gallery'], ['about', 'about.html', 'About'], ['help', 'help.html', 'Help']
  ];

  function renderChrome(settings) {
    const page = document.body.dataset.page || '';
    const brand = esc(settings.name);
    store.set('cp_brand', settings.name);
    const phrases = settings.announcement && settings.announcement.length ? settings.announcement : [settings.name];
    let reps = phrases.slice();
    while (reps.length < 8) reps = reps.concat(phrases);
    const group = reps.map(p => `<span class="ticker-item">${esc(p)}</span>`).join('');

    const top = $('#site-top');
    if (top) {
      top.innerHTML = `
      <div class="ticker" aria-label="Announcements"><div class="ticker-track"><div class="ticker-group">${group}</div><div class="ticker-group" aria-hidden="true">${group}</div></div></div>
      <header class="site-header"><div class="container nav">
        <a class="brand" href="index.html"><span class="brand-mark">${esc(settings.name.charAt(0))}</span><span>${brand}</span></a>
        <ul class="nav-links" id="nav-links">${NAV.map(n => `<li><a href="${n[1]}" class="${n[0] === page ? 'active' : ''}">${n[2]}</a></li>`).join('')}</ul>
        <div class="nav-actions">
          <button class="cart-btn" id="cart-open" aria-label="Open your order">🛒 <span>Your order</span> <span class="cart-count" id="cart-count">0</span></button>
          <button class="menu-toggle" id="menu-toggle" aria-label="Menu" aria-expanded="false">☰</button>
        </div></div></header>`;
      $('#menu-toggle').addEventListener('click', e => {
        const open = $('#nav-links').classList.toggle('open');
        e.currentTarget.setAttribute('aria-expanded', open);
      });
    }

    const mapUrl = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(settings.mapQuery || settings.address);
    const first = (settings.contacts || [])[0];
    const foot = $('#site-footer');
    if (foot) {
      foot.innerHTML = `<footer class="site-footer"><div class="container">
        <div class="foot-grid">
          <div><a class="brand" href="index.html"><span class="brand-mark">${esc(settings.name.charAt(0))}</span><span>${brand}</span></a>
            <p>${esc(settings.tagline)}</p></div>
          <div><h4>Visit us</h4><p>${esc(settings.address)}<br>${esc(settings.landmark)}</p><a href="${mapUrl}" target="_blank" rel="noopener">Open in Google Maps ↗</a></div>
          <div><h4>Opening hours</h4><p>Every day<br>${fmtTime(settings.hours.open)} to ${fmtTime(settings.hours.close)}</p>${first ? `<a href="${telHref(first.phone)}">${esc(first.phone)}</a>` : ''}</div>
          <div><h4>Quick links</h4><ul><li><a href="menu.html">Menu and pre-order</a></li><li><a href="track.html">Track your order</a></li><li><a href="gallery.html">Gallery</a></li><li><a href="help.html">Help and contacts</a></li></ul></div>
        </div>
        <div class="foot-bottom"><span>© ${new Date().getFullYear()} ${brand}. All rights reserved.</span><span>Akure, Nigeria</span></div>
      </div></footer>`;
    }

    document.title = document.title.replace('{brand}', settings.name);
    $$('[data-brand]').forEach(el => { el.textContent = settings.name; });

    // cart drawer
    const wrap = document.createElement('div');
    wrap.innerHTML = `<div class="overlay" id="overlay"></div>
      <aside class="drawer" id="drawer" aria-label="Your order" aria-hidden="true">
        <div class="drawer-head"><h2>Your order</h2><button class="icon-btn" id="drawer-close" aria-label="Close">✕</button></div>
        <div class="drawer-body" id="drawer-body"></div>
        <div class="drawer-foot" id="drawer-foot"></div>
      </aside>`;
    document.body.appendChild(wrap);
    const open = () => { $('#drawer').classList.add('open'); $('#overlay').classList.add('open'); $('#drawer').setAttribute('aria-hidden', 'false'); renderDrawer(); };
    const close = () => { $('#drawer').classList.remove('open'); $('#overlay').classList.remove('open'); $('#drawer').setAttribute('aria-hidden', 'true'); };
    $('#cart-open').addEventListener('click', open);
    $('#drawer-close').addEventListener('click', close);
    $('#overlay').addEventListener('click', close);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    $('#drawer-body').addEventListener('click', e => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      if (b.dataset.act === 'dec') cart.add(b.dataset.id, -1);
      if (b.dataset.act === 'inc') cart.add(b.dataset.id, 1);
      if (b.dataset.act === 'rm') cart.set(b.dataset.id, 0);
    });
    CP.openCart = open;
    if (window.CP_DEMO && !document.querySelector('.demo-badge')) {
      const badge = document.createElement('div');
      badge.className = 'demo-badge no-print';
      badge.innerHTML = '<span><b>Preview mode</b>: no backend is running, so orders are saved in this browser only.</span><button type="button" aria-label="Dismiss">✕</button>';
      badge.querySelector('button').addEventListener('click', () => badge.remove());
      document.body.appendChild(badge);
    }
    updateCount();
  }

  function updateCount() {
    const el = $('#cart-count');
    if (el) el.textContent = cart.count();
  }

  function renderDrawer() {
    const body = $('#drawer-body'), foot = $('#drawer-foot');
    if (!body || !CP._data) return;
    const c = cart.get();
    const time = store.get('cp_booking', {}).time;
    const lines = Object.keys(c).map(id => ({ item: CP._data.menu.find(m => m.id === id), qty: c[id] })).filter(l => l.item);
    if (!lines.length) {
      body.innerHTML = '<div class="empty"><p>Your order is empty.</p><a class="btn btn-soft" href="menu.html">Browse the menu</a></div>';
      foot.innerHTML = '';
      return;
    }
    let total = 0, issues = 0;
    body.innerHTML = lines.map(({ item, qty }) => {
      const st = itemState(item, time);
      if (!st.ok) issues++;
      total += item.price * qty;
      return `<div class="line">${item.image ? `<img src="${esc(item.image)}" alt="">` : '<div style="width:54px"></div>'}
        <div class="line-info"><b>${esc(item.name)}</b><small>${naira(item.price)} each</small>${st.ok ? '' : `<div class="line-warn">${esc(st.msg)}</div>`}</div>
        <div class="stepper"><button data-act="dec" data-id="${esc(item.id)}" aria-label="Remove one">−</button><span>${qty}</span><button data-act="inc" data-id="${esc(item.id)}" aria-label="Add one">+</button></div></div>`;
    }).join('');
    foot.innerHTML = `<div class="total-row"><span>Total</span><span>${naira(total)}</span></div>
      ${issues ? '<div class="alert alert-warn">Some items are not available at your arrival time. Remove them to continue.</div>' : ''}
      <a class="btn btn-block" href="order.html">Continue to checkout</a>`;
  }

  document.addEventListener('ak:cart', () => { updateCount(); refreshControls(); if ($('#drawer.open')) renderDrawer(); });

  /* ---------- data ---------- */
  let loading;
  function load() {
    if (!loading) {
      loading = api('api/public').then(d => {
        CP._data = d;
        renderChrome(d.settings);
        return d;
      });
    }
    return loading;
  }

  const CP = {
    $, $$, esc, naira, api, store, cart, toast, copyText, telHref, waHref,
    lagosDate, slotList, fmtTime, fmtDate, fmtStamp, arrivalPicker,
    itemState, dishCard, bindDishCards, refreshControls, load, _data: null
  };
  window.CP = CP;
})();
