(async function () {
  'use strict';
  const { $, esc, naira, api, store, load, fmtDate, fmtTime, fmtStamp, copyText, toast } = CP;
  const root = $('#root');

  let data;
  try { data = await load(); } catch (e) {
    root.innerHTML = '<div class="empty">We could not load the page. Please refresh.</div>';
    return;
  }

  const params = new URLSearchParams(location.search);
  let ref = (params.get('ref') || '').toUpperCase().trim();
  let phone = '';
  let poll;

  const STEPS = [['awaiting_payment', 'Order placed'], ['receipt_submitted', 'Receipt sent'], ['confirmed', 'Payment confirmed'], ['preparing', 'Preparing'], ['ready', 'Ready']];
  const RANK = { awaiting_payment: 0, receipt_submitted: 1, confirmed: 2, preparing: 3, ready: 4, completed: 5 };
  const LABEL = {
    awaiting_payment: 'Awaiting payment', receipt_submitted: 'Receipt under review', confirmed: 'Payment confirmed',
    preparing: 'Being prepared', ready: 'Ready', completed: 'Completed', cancelled: 'Cancelled'
  };

  function lookupForm(msg) {
    clearInterval(poll);
    root.innerHTML = `<div class="card form" style="max-width:34rem;margin-inline:auto">
      <h2>Find your order</h2>
      <p class="muted">Enter the order reference you were given and the phone number you ordered with.</p>
      ${msg ? `<div class="alert alert-error">${esc(msg)}</div>` : ''}
      <form id="lk" novalidate>
        <label for="l-ref">Order reference</label>
        <input class="field" id="l-ref" placeholder="CP-XXXXXX" autocapitalize="characters" value="${esc(ref)}" style="margin-bottom:1rem">
        <label for="l-phone">Phone number</label>
        <input class="field" id="l-phone" type="tel" placeholder="08012345678" style="margin-bottom:1rem">
        <button class="btn btn-block" type="submit">Find my order</button>
      </form></div>`;
    $('#lk').addEventListener('submit', e => {
      e.preventDefault();
      ref = $('#l-ref').value.toUpperCase().trim();
      phone = $('#l-phone').value.trim();
      if (!ref || !phone) return lookupForm('Enter both the reference and your phone number.');
      fetchOrder(true);
    });
  }

  async function fetchOrder(first) {
    try {
      const out = await api(`api/orders/${encodeURIComponent(ref)}?phone=${encodeURIComponent(phone)}`);
      const mine = store.get('cp_orders', {});
      mine[out.order.reference] = phone;
      store.set('cp_orders', mine);
      render(out.order);
    } catch (err) {
      if (first) lookupForm(err.message);
    }
  }

  function steps(o) {
    if (o.status === 'cancelled') return '<div class="alert alert-error">This order was cancelled. Call us if you think this is a mistake.</div>';
    const r = RANK[o.status];
    return `<div class="timeline">${STEPS.map((st, i) => {
      const done = r > i || o.status === 'completed';
      const now = r === i && o.status !== 'completed';
      return `<div class="tl ${done ? 'done' : ''} ${now ? 'now' : ''}">${st[1]}</div>`;
    }).join('')}</div>`;
  }

  function payPanel(o) {
    const b = o.bank;
    const row = (label, val, copy) => `<div class="pay-row"><div><small>${label}</small><b>${esc(val)}</b></div>${copy ? `<button class="copy" data-copy="${esc(copy)}">Copy</button>` : ''}</div>`;
    return `<div class="card no-print" id="pay-card">
      <h2>Step 1: Pay by bank transfer</h2>
      <div class="pay-box">
        ${row('Bank', b.bankName)}
        ${row('Account number', b.accountNumber, b.accountNumber)}
        ${row('Account name', b.accountName)}
        ${row('Exact amount', naira(o.total), String(o.total))}
        ${row('Narration or reference', o.reference, o.reference)}
      </div>
      <p class="help-text">Transfer exactly <b>${naira(o.total)}</b> and put <b>${esc(o.reference)}</b> in the narration so we can match it quickly.</p>

      <h2 style="margin-top:1.75rem">Step 2: Upload your receipt</h2>
      ${o.rejectReason ? `<div class="alert alert-error"><b>Your last receipt was not accepted:</b> ${esc(o.rejectReason)}. Please upload a correct one.</div>` : ''}
      ${o.status === 'receipt_submitted' ? `<div class="alert alert-info">We received ${o.receiptCount} receipt${o.receiptCount > 1 ? 's' : ''} and our team is checking. This page updates by itself. You can upload another if you made a second transfer.</div>` : ''}
      <form id="rc" class="form" novalidate>
        <label for="r-file">Receipt (photo, screenshot or PDF, max 5 MB)</label>
        <input class="field" id="r-file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" style="padding:.55rem" required>
        <div class="form-grid" style="margin-top:1rem">
          <div><label for="r-payer">Name on the sending account (optional)</label><input class="field" id="r-payer" maxlength="80"></div>
          <div><label for="r-bank">Bank you paid from (optional)</label><input class="field" id="r-bank" maxlength="60"></div>
        </div>
        <div id="rc-err" role="alert" style="margin-top:1rem"></div>
        <button class="btn btn-block" id="rc-btn" type="submit" style="margin-top:1rem">${o.status === 'receipt_submitted' ? 'Upload another receipt' : 'Send my receipt'}</button>
      </form>
    </div>`;
  }

  function confirmPanel(o) {
    const paid = ['confirmed', 'preparing', 'ready', 'completed'].includes(o.status);
    if (!paid) return '';
    return `<div class="code-card" style="margin-bottom:1.5rem">
        <div style="font-weight:800;text-transform:uppercase;letter-spacing:.1em;font-size:.8rem;color:var(--ok)">✔ Payment confirmed</div>
        <div class="code">${esc(o.confirmationCode)}</div>
        <p style="margin:0">Show this code when you arrive. Only a real, paid order has a valid code.</p>
        <p class="muted" style="margin:.6rem 0 0;font-size:.85rem">Confirmed ${fmtStamp(o.confirmedAt)}</p>
        <button class="btn btn-sm no-print" id="print" style="margin-top:1rem" type="button">🖨 Print or save as PDF</button>
      </div>`;
  }

  function render(o) {
    const unpaid = o.status === 'awaiting_payment' || o.status === 'receipt_submitted';
    const eat = o.orderType === 'pickup' ? 'Take away' : (o.reserveTable ? `Eat in · table for ${o.partySize}` : 'Eat in');
    root.innerHTML = `
      <div class="no-print" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:.75rem;margin-bottom:.5rem">
        <div><span class="muted">Order</span> <b style="font-size:1.25rem;letter-spacing:.04em">${esc(o.reference)}</b></div>
        <span class="status-pill st-${o.status}">${esc(LABEL[o.status])}</span>
      </div>
      <div class="no-print">${steps(o)}</div>
      ${confirmPanel(o)}
      <div class="track-grid">
        <div>
          ${unpaid ? payPanel(o) : ''}
          ${o.status === 'cancelled' ? '' : (!unpaid ? `<div class="card no-print"><h2>What happens next</h2><p class="muted" style="margin:0">${
            o.status === 'confirmed' ? 'Your payment is confirmed. Come at your chosen time and show your code.' :
            o.status === 'preparing' ? 'The kitchen is preparing your food now.' :
            o.status === 'ready' ? 'Your food is ready. Show your code at the counter.' : 'Thank you for ordering. We hope to see you again.'}</p></div>` : '')}
        </div>
        <div class="card">
          <h2>${esc(o.restaurant.name)}: order details</h2>
          <div class="sum-line"><span>Name</span><b>${esc(o.name)}</b></div>
          <div class="sum-line"><span>Arrival</span><b>${esc(fmtDate(o.arrivalDate))}, ${esc(fmtTime(o.arrivalTime))}</b></div>
          <div class="sum-line"><span>Type</span><b>${esc(eat)}</b></div>
          ${o.note ? `<div class="sum-line"><span>Note</span><b>${esc(o.note)}</b></div>` : ''}
          <hr style="border:0;border-top:1px dashed var(--line);margin:.75rem 0">
          ${o.items.map(i => `<div class="sum-line"><span>${i.qty} × ${esc(i.name)}</span><span>${naira(i.price * i.qty)}</span></div>`).join('')}
          <div class="sum-line total"><span>Total</span><span>${naira(o.total)}</span></div>
          <p class="help-text" style="margin-top:1rem">📍 ${esc(o.restaurant.address)}, ${esc(o.restaurant.landmark)}</p>
        </div>
      </div>
      <p class="no-print muted" style="margin-top:1.5rem;font-size:.9rem">Problem with this order? <a href="help.html"><b>Call us</b></a> and quote ${esc(o.reference)}.</p>`;

    root.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', () => copyText(b.dataset.copy)));
    const pr = $('#print');
    if (pr) pr.addEventListener('click', () => window.print());
    const rc = $('#rc');
    if (rc) rc.addEventListener('submit', sendReceipt);

    clearInterval(poll);
    if (!['completed', 'cancelled'].includes(o.status)) poll = setInterval(() => { if (!document.hidden) fetchOrder(false); }, 20000);
  }

  async function sendReceipt(e) {
    e.preventDefault();
    const err = $('#rc-err'), btn = $('#rc-btn'), f = $('#r-file').files[0];
    err.innerHTML = '';
    if (!f) { err.innerHTML = '<div class="alert alert-error">Choose your receipt first.</div>'; return; }
    if (f.size > 5 * 1024 * 1024) { err.innerHTML = '<div class="alert alert-error">That file is too big. The limit is 5 MB.</div>'; return; }
    const fd = new FormData();
    fd.append('phone', phone);
    fd.append('payerName', $('#r-payer').value);
    fd.append('bankUsed', $('#r-bank').value);
    fd.append('receipt', f);
    btn.disabled = true; btn.textContent = 'Uploading…';
    try {
      const out = await api(`api/orders/${encodeURIComponent(ref)}/receipt`, { method: 'POST', body: fd });
      toast('Receipt received. We will confirm shortly.');
      render(out.order);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (ex) {
      err.innerHTML = `<div class="alert alert-error">${esc(ex.message)}</div>`;
      btn.disabled = false; btn.textContent = 'Send my receipt';
    }
  }

  // start
  if (ref) {
    const mine = store.get('cp_orders', {});
    if (mine[ref]) { phone = mine[ref]; fetchOrder(true); } else lookupForm();
  } else {
    const mine = store.get('cp_orders', {});
    const refs = Object.keys(mine);
    lookupForm();
    if (refs.length) {
      root.insertAdjacentHTML('beforeend', `<div class="card" style="max-width:34rem;margin:1.5rem auto 0"><h3>Your recent orders on this device</h3>
        ${refs.slice(-5).reverse().map(r => `<p style="margin:.4rem 0"><a href="track.html?ref=${encodeURIComponent(r)}"><b>${esc(r)}</b></a></p>`).join('')}</div>`);
    }
  }
})();
