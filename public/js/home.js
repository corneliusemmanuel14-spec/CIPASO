(async function () {
  'use strict';
  const { $, esc, load, arrivalPicker, store, fmtTime, dishCard, bindDishCards } = CP;

  let data;
  try { data = await load(); } catch (e) {
    document.body.insertAdjacentHTML('afterbegin', '<p style="padding:2rem;text-align:center">We could not load the page. Please refresh.</p>');
    return;
  }
  const s = data.settings;

  $('#hero-lead').textContent = s.tagline + '.';
  $('#i-addr').innerHTML = `${esc(s.address)}<br>${esc(s.landmark)}`;
  $('#i-map').href = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(s.mapQuery || s.address);
  $('#i-hours').innerHTML = `Every day<br><b>${fmtTime(s.hours.open)}</b> to <b>${fmtTime(s.hours.close)}</b>`;

  /* ----- hero slideshow ----- */
  const imgs = data.gallery.slice(0, 7);
  const slides = $('#slides'), thumbs = $('#thumbs');
  let idx = 0, timer;

  slides.innerHTML = imgs.map((src, i) =>
    `<div class="slide${i === 0 ? ' active' : ''}"><img src="${esc(src)}" alt="Food and dining at ${esc(s.name)}" ${i === 0 ? 'fetchpriority="high"' : 'loading="lazy"'}></div>`).join('') +
    `<div class="slides-badge">${esc(s.name)}<small>${esc(s.landmark)}, Akure</small></div>`;
  thumbs.innerHTML = imgs.slice(0, 5).map((src, i) =>
    `<button class="thumb${i === 0 ? ' active' : ''}" data-i="${i}" aria-label="Show photo ${i + 1}"><img src="${esc(src)}" alt="" loading="lazy"></button>`).join('');

  function show(i) {
    const els = slides.querySelectorAll('.slide');
    if (!els.length) return;
    idx = (i + els.length) % els.length;
    els.forEach((el, k) => el.classList.toggle('active', k === idx));
    thumbs.querySelectorAll('.thumb').forEach((t, k) => t.classList.toggle('active', k === idx));
  }
  function start() {
    clearInterval(timer);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || imgs.length < 2) return;
    timer = setInterval(() => show(idx + 1), 4800);
  }
  thumbs.addEventListener('click', e => {
    const b = e.target.closest('.thumb');
    if (b) { show(Number(b.dataset.i)); start(); }
  });
  // drop any slide whose picture fails to load so there is never a blank frame
  slides.addEventListener('error', e => {
    const sl = e.target.closest && e.target.closest('.slide');
    if (sl) { sl.remove(); show(0); }
  }, true);
  start();

  /* ----- booking bar ----- */
  const picker = arrivalPicker($('#b-date'), $('#b-time'), s);
  $('#booking-bar').addEventListener('submit', e => {
    e.preventDefault();
    const b = picker.get();
    if (!b.date || !b.time) { CP.toast('Choose your arrival date and time first'); return; }
    store.set('cp_booking', b);
    location.href = 'menu.html';
  });

  /* ----- featured dishes + gallery strip ----- */
  const time = store.get('cp_booking', {}).time;
  const featured = data.menu.filter(m => m.featured && m.available).slice(0, 6);
  const fallback = featured.length ? featured : data.menu.slice(0, 6);
  $('#featured').innerHTML = fallback.map(m => dishCard(m, time)).join('');
  bindDishCards($('#featured'));

  $('#strip').innerHTML = data.gallery.slice(0, 10).map(src =>
    `<a href="gallery.html"><img loading="lazy" src="${esc(src)}" alt=""></a>`).join('');
})();
