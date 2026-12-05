(async function () {
  'use strict';
  const { $, esc, naira, api, store, cart, load, arrivalPicker, itemState, fmtDate, fmtTime } = CP;
  const root = $('#root');

  let data;
  try { data = await load(); } catch (e) {
    root.innerHTML = '<div class="empty">We could not load the page. Please refresh.</div>';
    return;
  }
  const s = data.settings;

  function lines() {
    const c = cart.get();
    return Object.keys(c).map(id => ({ item: data.menu.find(m => m.id === id), qty: c[id] })).filter(l => l.item);
  }

  if (!lines().length) {
    root.innerHTML = `<div class="card center" style="padding:3rem 1.5rem"><h2>Your order is empty</h2><p class="muted">Add some food from the menu first.</p><a class="btn" href="menu.html">Browse the menu</a></div>`;
    return;
  }

  const saved = store.get('cp_customer', {});

  root.innerHTML = `
  <div class="checkout-grid">
    <form class="card form" id="form" novalidate>
      <h2>Your details</h2>
      <div class="form-grid">
        <div class="full"><label for="f-name">Full name</label><input class="field" id="f-name" autocomplete="name" maxlength="80" required value="${esc(saved.name || '')}"></div>
        <div><label for="f-phone">Phone number</label><input class="field" id="f-phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="08012345678" required value="${esc(saved.phone || '')}"><div class="help-text">We use this to find your order. Use the same number later to track it.</div></div>
        <div><label for="f-email">Email (optional)</label><input class="field" id="f-email" type="email" autocomplete="email" maxlength="120" value="${esc(saved.email || '')}"></div>
      </div>

      <h2 style="margin-top:1.75rem">When are you arriving?</h2>
      <div class="form-grid">
        <div><label for="f-date">Arrival date</label><input class="field" type="date" id="f-date" required></div>
        <div><label for="f-time">Arrival time</label><select class="field" id="f-time" required></select></div>
        <div class="full help-text" style="margin-top:-.4rem">We need at least ${s.leadMinutes} minutes to prepare. Open ${fmtTime(s.hours.open)} to ${fmtTime(s.hours.close)} every day. Your food will be ready around your arrival time.</div>
      </div>

      <h2 style="margin-top:1.75rem">How will you eat?</h2>
      <div class="seg" role="radiogroup" aria-label="Order type">
        <label><input type="radio" name="type" value="dine_in" checked> Eat at the restaurant</label>
        <label><input type="radio" name="type" value="pickup"> Take away</label>
      </div>
      <div id="reserve-box" style="margin-top:1rem">
        <label class="check"><input type="checkbox" id="f-reserve"> Also reserve a table for me</label>
        <div id="party-box" class="hidden" style="margin-top:.75rem;max-width:14rem"><label for="f-party">Number of people</label><input class="field" id="f-party" type="number" min="1" max="30" value="2"></div>
      </div>

      <div style="margin-top:1.5rem"><label for="f-note">Note for the kitchen (optional)</label><textarea class="field" id="f-note" maxlength="300" placeholder="Allergies, spice level, anything we should know"></textarea></div>

      <div id="err" role="alert" style="margin-top:1rem"></div>
      <button class="btn btn-block" id="submit" type="submit" style="margin-top:1rem">Place order and get payment details</button>
      <p class="help-text center" style="margin-top:.7rem">Nothing is charged here. You pay by bank transfer on the next page.</p>
    </form>

    <aside class="card summary">
      <h2>Order summary</h2>
      <div id="sum"></div>
      <a href="menu.html" class="muted" style="font-size:.9rem">← Add more food</a>
    </aside>
  </div>`;

  const el = { form: $('#form'), err: $('#err'), submit: $('#submit') };
  const picker = arrivalPicker($('#f-date'), $('#f-time'), s, renderSummary);

  $('#f-reserve').addEventListener('change', e => $('#party-box').classList.toggle('hidden', !e.target.checked));
  document.querySelectorAll('input[name="type"]').forEach(r => r.addEventListener('change', () => {
    const dine = document.querySelector('input[name="type"]:checked').value === 'dine_in';
    $('#reserve-box').classList.toggle('hidden', !dine);
  }));

  function renderSummary() {
    const time = picker.get().time;
    let total = 0, issues = 0;
    const ls = lines();
    $('#sum').innerHTML = ls.map(({ item, qty }) => {
      const st = itemState(item, time);
      if (!st.ok) issues++;
      total += item.price * qty;
      return `<div class="sum-line"><span>${qty} × ${esc(item.name)}${st.ok ? '' : `<br><small class="line-warn">${esc(st.msg)}</small>`}</span>
        <span style="white-space:nowrap">${naira(item.price * qty)}
        <button type="button" class="copy" data-rm="${esc(item.id)}" style="margin-left:.4rem" aria-label="Remove ${esc(item.name)}">✕</button></span></div>`;
    }).join('') + `<div class="sum-line total"><span>Total to pay</span><span>${naira(total)}</span></div>` +
      (issues ? '<div class="alert alert-warn" style="margin-top:1rem">Some dishes are not served at your arrival time. Remove them or choose another time.</div>' : '');
    el.submit.disabled = issues > 0;
  }
  $('#sum').addEventListener('click', e => {
    const b = e.target.closest('[data-rm]');
    if (!b) return;
    cart.set(b.dataset.rm, 0);
    if (!lines().length) location.reload(); else renderSummary();
  });
  renderSummary();

  function showErr(msg) {
    el.err.innerHTML = msg ? `<div class="alert alert-error">${esc(msg)}</div>` : '';
    if (msg) el.err.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  el.form.addEventListener('submit', async e => {
    e.preventDefault();
    showErr('');
    const b = picker.get();
    const name = $('#f-name').value.trim(), phone = $('#f-phone').value.trim(), email = $('#f-email').value.trim();
    if (name.length < 2) return showErr('Please enter your full name.');
    if (!/^(\+?234|0)?[789]\d{9}$/.test(phone.replace(/[\s-]/g, ''))) return showErr('Enter a valid Nigerian phone number, for example 08012345678.');
    if (!b.date || !b.time) return showErr('Choose your arrival date and time.');

    const type = document.querySelector('input[name="type"]:checked').value;
    const reserve = type === 'dine_in' && $('#f-reserve').checked;
    el.submit.disabled = true;
    el.submit.textContent = 'Placing your order…';
    try {
      const out = await api('api/orders', {
        json: {
          name, phone, email, orderType: type, arrivalDate: b.date, arrivalTime: b.time,
          reserveTable: reserve, partySize: reserve ? Number($('#f-party').value) : 0,
          note: $('#f-note').value,
          items: lines().map(l => ({ id: l.item.id, qty: l.qty }))
        }
      });
      store.set('cp_customer', { name, phone, email });
      const mine = store.get('cp_orders', {});
      mine[out.order.reference] = phone;
      store.set('cp_orders', mine);
      cart.clear();
      location.href = 'track.html?ref=' + encodeURIComponent(out.order.reference);
    } catch (err) {
      showErr(err.message);
      el.submit.disabled = false;
      el.submit.textContent = 'Place order and get payment details';
      renderSummary();
    }
  });
})();
