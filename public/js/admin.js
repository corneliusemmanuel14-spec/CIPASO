(function () {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const naira = n => '₦' + Number(n || 0).toLocaleString('en-NG');
  const app = $('#app');

  async function api(path, opts) {
    const o = Object.assign({ credentials: 'same-origin' }, opts || {});
    if (o.json !== undefined) {
      o.method = o.method || 'POST';
      o.headers = { 'Content-Type': 'application/json' };
      o.body = JSON.stringify(o.json);
      delete o.json;
    }
    let r;
    try { r = await fetch(path, o); } catch (e) { throw new Error('Cannot reach the server.'); }
    let data = null;
    try { data = await r.json(); } catch (e) { /* ignore */ }
    if (!r.ok) {
      if (r.status === 401 && path !== 'api/admin/login') { showLogin(); throw new Error('Please sign in again.'); }
      throw new Error((data && data.error) || 'Something went wrong.');
    }
    return data;
  }

  function toast(msg) {
    let t = $('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600);
  }

  const fmtTime = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`; };
  const fmtDate = d => { const [y, m, dd] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1, dd)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }); };
  const fmtStamp = ms => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Africa/Lagos' });
  const LABEL = { awaiting_payment: 'Awaiting payment', receipt_submitted: 'Receipt to check', confirmed: 'Confirmed', preparing: 'Preparing', ready: 'Ready', completed: 'Completed', cancelled: 'Cancelled' };

  const state = { tab: 'orders', orders: [], filter: 'review', q: '', pub: null, settings: null, defaultPw: false, timer: null };

  /* ------------------------------------------------------------------ login */
  function showLogin(msg) {
    clearInterval(state.timer);
    app.innerHTML = `<div class="a-login"><form class="card form" id="lf">
      <h2>Staff sign in</h2><p class="muted">CIPASO dashboard</p>
      ${window.CP_DEMO ? '<div class="alert alert-info">Preview mode. The password is <b>admin1234</b>.</div>' : ''}
      ${msg ? `<div class="alert alert-error">${esc(msg)}</div>` : ''}
      <label for="pw">Password</label>
      <input class="field" id="pw" type="password" autocomplete="current-password" autofocus style="margin-bottom:1rem">
      <button class="btn btn-block" type="submit">Sign in</button></form></div>`;
    $('#lf').addEventListener('submit', async e => {
      e.preventDefault();
      try {
        const r = await api('api/admin/login', { json: { password: $('#pw').value } });
        state.defaultPw = r.defaultPassword;
        start();
      } catch (err) { showLogin(err.message); }
    });
  }

  /* -------------------------------------------------------------- app shell */
  function shell() {
    const review = state.orders.filter(o => o.status === 'receipt_submitted').length;
    app.innerHTML = `
      <div class="a-bar"><div class="container inner">
        <b style="font-family:var(--serif);font-size:1.2rem">CIPASO · Staff</b>
        <nav class="a-tabs">
          <button class="a-tab" data-tab="orders">Orders${review ? `<span class="a-badge">${review}</span>` : ''}</button>
          <button class="a-tab" data-tab="menu">Menu</button>
          <button class="a-tab" data-tab="photos">Photos</button>
          <button class="a-tab" data-tab="settings">Settings</button>
        </nav>
        <a href="index.html" target="_blank" class="btn btn-sm btn-ghost">View site</a>
        <button class="btn btn-sm btn-ghost" id="logout">Sign out</button>
      </div></div>
      <div class="container a-main">
        ${window.CP_DEMO ? '<div class="alert alert-info"><b>Preview mode:</b> everything here is saved in this browser only. Run the Node backend (see README) for real orders.</div>' : ''}
        ${state.defaultPw ? '<div class="alert alert-warn"><b>Security warning:</b> the server is still using the default admin password. Set the ADMIN_PASSWORD environment variable before you go live.</div>' : ''}
        <div id="view"></div>
      </div>`;
    $$('.a-tab').forEach(b => {
      b.classList.toggle('active', b.dataset.tab === state.tab);
      b.addEventListener('click', () => { state.tab = b.dataset.tab; closePanel(); render(); });
    });
    $('#logout').addEventListener('click', async () => { await api('api/admin/logout', { method: 'POST' }); showLogin(); });
  }

  function render() {
    shell();
    if (state.tab === 'orders') viewOrders();
    if (state.tab === 'menu') viewMenu();
    if (state.tab === 'photos') viewPhotos();
    if (state.tab === 'settings') viewSettings();
  }

  async function start() {
    try {
      await api('api/admin/me');
      await refreshOrders(true);
      render();
      clearInterval(state.timer);
      state.timer = setInterval(async () => {
        if (state.tab === 'orders' && !$('.panel') && !document.hidden) { await refreshOrders(); render(); }
      }, 30000);
    } catch (e) { /* login screen already shown */ }
  }

  async function refreshOrders() {
    const r = await api('api/admin/orders');
    state.orders = r.orders;
  }
  async function loadPublic() {
    state.pub = await api('api/public');
    const s = await api('api/admin/settings');
    state.settings = s.settings;
  }

  /* ----------------------------------------------------------------- orders */
  const FILTERS = [
    ['review', 'Receipts to check', o => o.status === 'receipt_submitted'],
    ['unpaid', 'Awaiting payment', o => o.status === 'awaiting_payment'],
    ['active', 'Paid and active', o => ['confirmed', 'preparing', 'ready'].includes(o.status)],
    ['done', 'Completed', o => o.status === 'completed'],
    ['cancelled', 'Cancelled', o => o.status === 'cancelled'],
    ['all', 'All', () => true]
  ];

  function viewOrders() {
    const f = FILTERS.find(x => x[0] === state.filter) || FILTERS[0];
    const q = state.q.trim().toLowerCase();
    const list = state.orders.filter(f[2]).filter(o => !q || o.reference.toLowerCase().includes(q) || o.name.toLowerCase().includes(q) || o.phone.includes(q.replace(/\D/g, '') || '@@'));
    list.sort((a, b) => a.arrivalAt - b.arrivalAt);
    $('#view').innerHTML = `
      <div class="a-row">
        ${FILTERS.map(x => `<button class="chip ${x[0] === state.filter ? 'active' : ''}" data-f="${x[0]}">${x[1]} (${state.orders.filter(x[2]).length})</button>`).join('')}
      </div>
      <div class="a-row">
        <input class="field grow" id="oq" placeholder="Search by reference, name or phone" value="${esc(state.q)}">
        <input class="field" id="vcode" placeholder="Check a customer's code" style="max-width:240px" autocapitalize="characters">
        <button class="btn btn-sm" id="vgo">Verify code</button>
        <button class="btn btn-sm btn-ghost" id="orefresh">Refresh</button>
      </div>
      <div id="vres"></div>
      <div class="table-wrap"><table class="t"><thead><tr><th>Reference</th><th>Customer</th><th>Arrival</th><th>Total</th><th>Status</th><th>Receipts</th></tr></thead>
      <tbody>${list.map(o => `<tr class="click" data-ref="${esc(o.reference)}">
        <td><b>${esc(o.reference)}</b><br><small class="muted">${fmtStamp(o.createdAt)}</small></td>
        <td>${esc(o.name)}<br><small class="muted">${esc(o.phone)}</small></td>
        <td>${esc(fmtDate(o.arrivalDate))}<br><small class="muted">${esc(fmtTime(o.arrivalTime))}</small></td>
        <td><b>${naira(o.total)}</b><br><small class="muted">${o.itemCount} item${o.itemCount === 1 ? '' : 's'}</small></td>
        <td><span class="status-pill st-${o.status}">${esc(LABEL[o.status])}</span></td>
        <td>${o.receiptCount || '–'}</td></tr>`).join('') || '<tr><td colspan="6" class="muted" style="text-align:center;padding:2rem">No orders here.</td></tr>'}</tbody></table></div>`;

    $$('[data-f]').forEach(b => b.addEventListener('click', () => { state.filter = b.dataset.f; viewOrders(); }));
    $('#oq').addEventListener('input', e => { state.q = e.target.value; const pos = e.target.selectionStart; viewOrders(); const el = $('#oq'); el.focus(); el.setSelectionRange(pos, pos); });
    $('#orefresh').addEventListener('click', async () => { await refreshOrders(); render(); toast('Refreshed'); });
    $$('tr[data-ref]').forEach(tr => tr.addEventListener('click', () => openOrder(tr.dataset.ref)));
    $('#vgo').addEventListener('click', verifyCode);
    $('#vcode').addEventListener('keydown', e => { if (e.key === 'Enter') verifyCode(); });
  }

  async function verifyCode() {
    const code = $('#vcode').value.trim();
    if (!code) return;
    try {
      const r = await api('api/admin/verify?code=' + encodeURIComponent(code));
      if (!r.valid) { $('#vres').innerHTML = '<div class="alert alert-error verify-result"><b>Not valid.</b> This code does not belong to any confirmed order. Do not serve it.</div>'; return; }
      const o = r.order;
      $('#vres').innerHTML = `<div class="alert alert-ok verify-result"><b>✔ Valid code.</b> ${esc(o.name)} · ${esc(o.reference)} · ${naira(o.total)} paid · arrives ${esc(fmtDate(o.arrivalDate))} ${esc(fmtTime(o.arrivalTime))} · status: ${esc(LABEL[r.status])}<br>
        ${o.items.map(i => `${i.qty} × ${esc(i.name)}`).join(', ')}</div>`;
    } catch (e) { toast(e.message); }
  }

  function closePanel() { $$('.panel,.overlay.open').forEach(el => el.remove()); }

  async function openOrder(ref) {
    closePanel();
    let o;
    try { o = (await api('api/admin/orders/' + encodeURIComponent(ref))).order; } catch (e) { toast(e.message); return; }
    const unpaid = ['awaiting_payment', 'receipt_submitted'].includes(o.status);
    const paid = ['confirmed', 'preparing', 'ready', 'completed'].includes(o.status);
    const ov = document.createElement('div'); ov.className = 'overlay open'; ov.addEventListener('click', closePanel);
    const p = document.createElement('aside'); p.className = 'panel';
    p.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center"><h2>${esc(o.reference)}</h2><button class="icon-btn" id="px">✕</button></div>
      <span class="status-pill st-${o.status}">${esc(LABEL[o.status])}</span>
      ${o.rejectReason ? `<div class="alert alert-warn" style="margin-top:1rem">Last receipt rejected: ${esc(o.rejectReason)}</div>` : ''}
      <dl class="kv" style="margin-top:1rem">
        <dt>Customer</dt><dd>${esc(o.name)}</dd>
        <dt>Phone</dt><dd><a href="tel:+${esc(o.phone)}">+${esc(o.phone)}</a></dd>
        ${o.email ? `<dt>Email</dt><dd>${esc(o.email)}</dd>` : ''}
        <dt>Arrival</dt><dd>${esc(fmtDate(o.arrivalDate))}, ${esc(fmtTime(o.arrivalTime))}</dd>
        <dt>Type</dt><dd>${o.orderType === 'pickup' ? 'Take away' : 'Eat in'}${o.reserveTable ? ` · table for ${o.partySize}` : ''}</dd>
        ${o.note ? `<dt>Note</dt><dd>${esc(o.note)}</dd>` : ''}
        ${paid ? `<dt>Code</dt><dd style="font-family:monospace;letter-spacing:.06em">${esc(o.confirmationCode)}</dd>` : ''}
      </dl>
      <div class="card" style="padding:1rem;margin-bottom:1rem">
        ${o.items.map(i => `<div class="sum-line"><span>${i.qty} × ${esc(i.name)}</span><span>${naira(i.price * i.qty)}</span></div>`).join('')}
        <div class="sum-line total"><span>Total expected</span><span>${naira(o.total)}</span></div>
      </div>
      <h3>Receipts (${o.receipts.length})</h3>
      ${o.receipts.map(r => `<div style="margin-bottom:1rem"><small class="muted">${fmtStamp(r.uploadedAt)}${r.payerName ? ' · from ' + esc(r.payerName) : ''}${r.bankUsed ? ' · ' + esc(r.bankUsed) : ''}</small>
        ${r.mime === 'application/pdf' ? `<p><a class="btn btn-sm btn-ghost" target="_blank" href="${esc(r.url)}">Open PDF receipt</a></p>` : `<a href="${esc(r.url)}" target="_blank"><img class="receipt-img" src="${esc(r.url)}" alt="Receipt"></a>`}</div>`).join('') || '<p class="muted">No receipt uploaded yet.</p>'}
      <div class="actions" id="acts">
        ${unpaid ? `<button class="btn btn-ok" data-a="confirm">✔ Confirm payment received</button><button class="btn btn-danger" data-a="reject">Reject receipt</button>` : ''}
        ${o.status === 'confirmed' ? '<button class="btn" data-a="preparing">Start preparing</button>' : ''}
        ${['confirmed', 'preparing'].includes(o.status) ? '<button class="btn" data-a="ready">Mark ready</button>' : ''}
        ${['confirmed', 'preparing', 'ready'].includes(o.status) ? '<button class="btn btn-ok" data-a="completed">Mark completed</button>' : ''}
        ${!['completed', 'cancelled'].includes(o.status) ? '<button class="btn btn-danger" data-a="cancel">Cancel order</button>' : ''}
      </div>
      ${unpaid ? '<p class="help-text">Only confirm after you have seen the money in your bank account, not just the screenshot. Receipts can be edited.</p>' : ''}
      <h3 style="margin-top:1.5rem">History</h3>
      <ul class="hist">${o.history.slice().reverse().map(h => `<li>${fmtStamp(h.at)}: ${esc(LABEL[h.status] || h.status)}${h.note ? ' (' + esc(h.note) + ')' : ''}</li>`).join('')}</ul>`;
    document.body.append(ov, p);
    $('#px', p).addEventListener('click', closePanel);
    $$('[data-a]', p).forEach(b => b.addEventListener('click', async () => {
      const a = b.dataset.a;
      let reason = '';
      if (a === 'reject') { reason = prompt('Why is this receipt being rejected? The customer will see this.'); if (!reason) return; }
      if (a === 'cancel') { if (!confirm('Cancel this order?')) return; }
      if (a === 'confirm' && !confirm(`Confirm that ${naira(o.total)} has reached your account for ${o.reference}?`)) return;
      try {
        await api(`api/admin/orders/${encodeURIComponent(o.reference)}/action`, { json: { action: a, reason } });
        toast('Updated');
        await refreshOrders();
        closePanel();
        render();
        openOrder(o.reference);
      } catch (e) { toast(e.message); }
    }));
  }

  /* ------------------------------------------------------------------- menu */
  async function viewMenu() {
    $('#view').innerHTML = '<p class="muted">Loading…</p>';
    try { await loadPublic(); } catch (e) { return; }
    const menu = state.pub.menu;
    $('#view').innerHTML = `
      <div class="a-row"><h2 style="margin:0" class="grow">Menu (${menu.length} dishes)</h2><button class="btn" id="add">+ Add dish</button></div>
      <div class="table-wrap"><table class="t"><thead><tr><th></th><th>Dish</th><th>Category</th><th>Price</th><th>Served</th><th>Available</th><th></th></tr></thead><tbody>
      ${menu.map(m => `<tr>
        <td>${m.image ? `<img class="th" src="${esc(m.image)}" alt="">` : ''}</td>
        <td><b>${esc(m.name)}</b>${m.featured ? ' <span class="status-pill st-awaiting_payment" style="font-size:.65rem">Popular</span>' : ''}<br><small class="muted">${esc(m.description)}</small></td>
        <td>${esc(m.category)}</td><td>${naira(m.price)}</td>
        <td>${m.availableFrom ? `${fmtTime(m.availableFrom)} to ${fmtTime(m.availableTo)}` : 'All day'}</td>
        <td><label class="switch"><input type="checkbox" data-av="${esc(m.id)}" ${m.available ? 'checked' : ''}><span></span></label></td>
        <td style="white-space:nowrap"><button class="btn btn-sm btn-ghost" data-edit="${esc(m.id)}">Edit</button> <button class="btn btn-sm btn-danger" data-del="${esc(m.id)}">Delete</button></td></tr>`).join('')}
      </tbody></table></div>`;
    $('#add').addEventListener('click', () => dishModal(null));
    $$('[data-edit]').forEach(b => b.addEventListener('click', () => dishModal(menu.find(m => m.id === b.dataset.edit))));
    $$('[data-del]').forEach(b => b.addEventListener('click', async () => {
      const m = menu.find(x => x.id === b.dataset.del);
      if (!confirm(`Delete "${m.name}"? Old orders keep their record.`)) return;
      try { await api('api/admin/menu/' + encodeURIComponent(m.id), { method: 'DELETE' }); toast('Deleted'); viewMenu(); } catch (e) { toast(e.message); }
    }));
    $$('[data-av]').forEach(cb => cb.addEventListener('change', async () => {
      const m = menu.find(x => x.id === cb.dataset.av);
      try { await api('api/admin/menu/' + encodeURIComponent(m.id), { method: 'PUT', json: { ...m, available: cb.checked } }); m.available = cb.checked; toast(cb.checked ? 'Marked available' : 'Marked sold out'); }
      catch (e) { cb.checked = !cb.checked; toast(e.message); }
    }));
  }

  function dishModal(m) {
    const cats = state.pub.categories;
    const d = m || { name: '', description: '', price: '', category: cats[0] || '', image: '', available: true, featured: false, availableFrom: '', availableTo: '' };
    const w = document.createElement('div'); w.className = 'modal';
    w.innerHTML = `<form class="card form" novalidate><h2>${m ? 'Edit dish' : 'Add a dish'}</h2>
      <div class="form-grid">
        <div class="full"><label>Name</label><input class="field" id="d-name" maxlength="80" value="${esc(d.name)}"></div>
        <div class="full"><label>Description</label><textarea class="field" id="d-desc" maxlength="220">${esc(d.description)}</textarea></div>
        <div><label>Price (₦)</label><input class="field" id="d-price" type="number" min="0" step="50" value="${esc(d.price)}"></div>
        <div><label>Category</label><input class="field" id="d-cat" list="cats" value="${esc(d.category)}"><datalist id="cats">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist><div class="help-text">Pick one or type a new category.</div></div>
        <div class="full"><label>Photo</label>
          <div style="display:flex;gap:.75rem;align-items:center"><img id="d-prev" class="th" style="width:64px;height:64px;object-fit:cover;border-radius:10px;background:var(--brand-soft)" src="${esc(d.image)}" alt=""><input type="file" id="d-file" accept="image/jpeg,image/png,image/webp"></div>
          <input class="field" id="d-img" placeholder="…or paste an image link" value="${esc(d.image)}" style="margin-top:.5rem"></div>
        <div><label>Served from (optional)</label><input class="field" id="d-from" type="time" value="${esc(d.availableFrom)}"></div>
        <div><label>Served until (optional)</label><input class="field" id="d-to" type="time" value="${esc(d.availableTo)}"></div>
        <div class="full help-text" style="margin-top:-.4rem">Use the times for dishes that are only served part of the day, like breakfast. Leave empty for all day.</div>
        <div><label class="check"><input type="checkbox" id="d-av" ${d.available ? 'checked' : ''}> Available</label></div>
        <div><label class="check"><input type="checkbox" id="d-feat" ${d.featured ? 'checked' : ''}> Show as popular on home page</label></div>
      </div>
      <div id="d-err" style="margin-top:1rem"></div>
      <div class="a-row" style="margin-top:1rem"><button class="btn" type="submit">Save</button><button class="btn btn-ghost" type="button" id="d-x">Cancel</button></div></form>`;
    document.body.appendChild(w);
    $('#d-x', w).addEventListener('click', () => w.remove());
    $('#d-file', w).addEventListener('change', async e => {
      const f = e.target.files[0]; if (!f) return;
      const fd = new FormData(); fd.append('image', f);
      try { const r = await api('api/admin/upload', { method: 'POST', body: fd }); $('#d-img', w).value = r.url; $('#d-prev', w).src = r.url; toast('Photo uploaded'); }
      catch (err) { $('#d-err', w).innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`; }
    });
    $('form', w).addEventListener('submit', async e => {
      e.preventDefault();
      const body = {
        name: $('#d-name', w).value, description: $('#d-desc', w).value, price: Number($('#d-price', w).value),
        category: $('#d-cat', w).value, image: $('#d-img', w).value, availableFrom: $('#d-from', w).value, availableTo: $('#d-to', w).value,
        available: $('#d-av', w).checked, featured: $('#d-feat', w).checked
      };
      try {
        await api(m ? 'api/admin/menu/' + encodeURIComponent(m.id) : 'api/admin/menu', { method: m ? 'PUT' : 'POST', json: body });
        w.remove(); toast('Saved'); viewMenu();
      } catch (err) { $('#d-err', w).innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`; }
    });
  }

  /* ----------------------------------------------------------------- photos */
  async function viewPhotos() {
    $('#view').innerHTML = '<p class="muted">Loading…</p>';
    try { await loadPublic(); } catch (e) { return; }
    let g = state.pub.gallery.slice();
    const saveG = async () => { try { await api('api/admin/gallery', { method: 'PUT', json: { gallery: g } }); toast('Saved'); draw(); } catch (e) { toast(e.message); } };
    function draw() {
      $('#view').innerHTML = `<div class="a-row"><h2 class="grow" style="margin:0">Photos (${g.length})</h2></div>
        <p class="muted">These appear in the home page slideshow (the first 7), the gallery page and the footer strip. Use "Make first" to choose the opening photo.</p>
        <div class="card" style="margin-bottom:1.25rem"><div class="a-row" style="margin:0"><input type="file" id="gfile" accept="image/jpeg,image/png,image/webp" class="grow"><input class="field grow" id="glink" placeholder="…or paste an image link"><button class="btn" id="gadd">Add photo</button></div></div>
        <div class="thumbs-admin">${g.map((u, i) => `<div class="g"><img src="${esc(u)}" alt=""><button class="icon-btn x" data-rm="${i}" aria-label="Remove">✕</button>${i ? `<button class="btn btn-sm first" data-first="${i}">Make first</button>` : ''}</div>`).join('')}</div>`;
      $('#gadd').addEventListener('click', async () => {
        const f = $('#gfile').files[0], link = $('#glink').value.trim();
        try {
          if (f) { const fd = new FormData(); fd.append('image', f); const r = await api('api/admin/upload', { method: 'POST', body: fd }); g.push(r.url); }
          else if (link) g.push(link); else return toast('Choose a file or paste a link');
          await saveG();
        } catch (e) { toast(e.message); }
      });
      $$('[data-rm]').forEach(b => b.addEventListener('click', () => { g.splice(Number(b.dataset.rm), 1); saveG(); }));
      $$('[data-first]').forEach(b => b.addEventListener('click', () => { const i = Number(b.dataset.first); g.unshift(g.splice(i, 1)[0]); saveG(); }));
    }
    draw();
  }

  /* --------------------------------------------------------------- settings */
  async function viewSettings() {
    $('#view').innerHTML = '<p class="muted">Loading…</p>';
    try { await loadPublic(); } catch (e) { return; }
    const s = state.settings;
    const contactRow = c => `<div class="contact-row"><input class="field c-role" placeholder="Role, e.g. Manager" value="${esc(c.role)}"><input class="field c-name" placeholder="Name (optional)" value="${esc(c.name)}"><input class="field c-phone" placeholder="Phone" value="${esc(c.phone)}"><label class="check"><input type="checkbox" class="c-wa" ${c.whatsapp ? 'checked' : ''}> WhatsApp</label><button type="button" class="icon-btn c-rm" aria-label="Remove">✕</button></div>`;
    $('#view').innerHTML = `<form class="form" id="sf" novalidate>
      <div class="card" style="margin-bottom:1.25rem"><h2>Restaurant</h2><div class="form-grid">
        <div><label>Restaurant name</label><input class="field" id="s-name" value="${esc(s.name)}"></div>
        <div><label>Tagline</label><input class="field" id="s-tag" value="${esc(s.tagline)}"></div>
        <div><label>Address</label><input class="field" id="s-addr" value="${esc(s.address)}"></div>
        <div><label>Landmark</label><input class="field" id="s-land" value="${esc(s.landmark)}"></div>
        <div class="full"><label>Google Maps search text</label><input class="field" id="s-map" value="${esc(s.mapQuery)}"><div class="help-text">What Google Maps should search when someone taps "Get directions".</div></div>
        <div><label>Opens</label><input class="field" type="time" id="s-open" value="${esc(s.hours.open)}"></div>
        <div><label>Closes</label><input class="field" type="time" id="s-close" value="${esc(s.hours.close)}"></div>
        <div><label>Minimum preparation time (minutes)</label><input class="field" type="number" id="s-lead" min="0" max="720" value="${esc(s.leadMinutes)}"><div class="help-text">Customers cannot pick an arrival time sooner than this.</div></div>
        <div class="full"><label>Moving banner messages (one per line)</label><textarea class="field" id="s-ann" style="min-height:110px">${esc(s.announcement.join('\n'))}</textarea></div>
      </div></div>
      <div class="card" style="margin-bottom:1.25rem"><h2>Bank account for payments</h2>
        <div class="alert alert-warn">Customers are shown these details to pay. Double check them.</div>
        <div class="form-grid"><div><label>Bank name</label><input class="field" id="s-bank" value="${esc(s.bank.bankName)}"></div>
        <div><label>Account number</label><input class="field" id="s-acct" value="${esc(s.bank.accountNumber)}"></div>
        <div class="full"><label>Account name</label><input class="field" id="s-aname" value="${esc(s.bank.accountName)}"></div></div></div>
      <div class="card" style="margin-bottom:1.25rem"><h2>Help page contacts</h2><div id="clist">${s.contacts.map(contactRow).join('')}</div>
        <button type="button" class="btn btn-sm btn-ghost" id="cadd">+ Add contact</button></div>
      <div id="s-err"></div><button class="btn" type="submit">Save settings</button></form>`;

    $('#cadd').addEventListener('click', () => $('#clist').insertAdjacentHTML('beforeend', contactRow({ role: '', name: '', phone: '', whatsapp: false })));
    $('#clist').addEventListener('click', e => { if (e.target.closest('.c-rm')) e.target.closest('.contact-row').remove(); });
    $('#sf').addEventListener('submit', async e => {
      e.preventDefault();
      const body = {
        name: $('#s-name').value, tagline: $('#s-tag').value, address: $('#s-addr').value, landmark: $('#s-land').value, mapQuery: $('#s-map').value,
        hours: { open: $('#s-open').value, close: $('#s-close').value }, leadMinutes: Number($('#s-lead').value),
        announcement: $('#s-ann').value.split('\n'),
        bank: { bankName: $('#s-bank').value, accountNumber: $('#s-acct').value, accountName: $('#s-aname').value },
        contacts: $$('.contact-row').map(r => ({ role: $('.c-role', r).value, name: $('.c-name', r).value, phone: $('.c-phone', r).value, whatsapp: $('.c-wa', r).checked }))
      };
      try { await api('api/admin/settings', { method: 'PUT', json: body }); toast('Settings saved'); $('#s-err').innerHTML = ''; }
      catch (err) { $('#s-err').innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`; }
    });
  }

  /* ------------------------------------------------------------------ boot */
  api('api/admin/me').then(r => { state.defaultPw = r.defaultPassword; start(); }).catch(() => showLogin());
})();
