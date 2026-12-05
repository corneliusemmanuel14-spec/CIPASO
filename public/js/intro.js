/*
 * Opening intro. Shows once per visit (per browser tab session), then fades into the site.
 *   Change the length:       DURATION_MS below (8000 = 8 seconds).
 *   Replay it for testing:   add ?intro=1 to the page address.
 *   Turn it off:             remove the intro.css / intro.js lines from the pages, or add ?intro=0.
 */
(function () {
  'use strict';

  var DURATION_MS = 8000; // how long the intro stays on screen
  var FADE_MS = 700;      // fade-out time (matches the CSS)

  var q = new URLSearchParams(location.search).get('intro');
  if (q === '0') return;

  var seen = false, canStore = true;
  try { seen = sessionStorage.getItem('cp_intro_seen') === '1'; } catch (e) { canStore = false; }
  var onHome = /(^|\/)(index\.html)?$/.test(location.pathname);
  if (q !== '1') {
    if (seen) return;
    if (!canStore && !onHome) return; // cannot remember a visit, so only greet on the home page
  }

  var root = document.documentElement;
  root.classList.add('intro-on');

  /* restaurant name: use the last one the site saved (so a rename in the dashboard shows here too) */
  var NAME = 'CIPASO';
  try { var saved = JSON.parse(localStorage.getItem('cp_brand')); if (typeof saved === 'string' && saved.trim()) NAME = saved.trim(); } catch (e) { /* default */ }
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  /* simple line icons, drawn in a 48 x 48 box */
  var STEAM = '<path d="M17 3c-2.5 3 2.5 4.5 0 8M25 3c-2.5 3 2.5 4.5 0 8"/>';
  var ICONS = [
    ['Fork', '<path d="M14 4v9a10 10 0 0 0 20 0V4M24 4v22M24 24v21"/>'],
    ['Knife', '<path d="M18 4c10 3 12 16 6 26h-6z" fill="#f5ebe3"/><path d="M18 30h6v15h-6z" fill="#f5ebe3"/>'],
    ['Spoon', '<ellipse cx="24" cy="13" rx="8.5" ry="11" fill="#f5ebe3"/><path d="M24 24v21"/>'],
    ['Cup', STEAM + '<path d="M10 16h24v14a10 10 0 0 1-10 10h-4a10 10 0 0 1-10-10z" fill="#f5ebe3"/><path d="M34 20h3a5 5 0 0 1 0 10h-3"/>'],
    ['Ladle', '<path d="M24 3v27"/><path d="M13 30h22a11 11 0 0 1-22 0z" fill="#f5ebe3"/>'],
    ['Bowl', STEAM + '<path d="M5 20h38a19 19 0 0 1-38 0z" fill="#f5ebe3"/><path d="M16 41h16"/>'],
    ['Glass', '<path d="M13 4h22c0 12-4 19-11 19S13 16 13 4z" fill="#f5ebe3"/><path d="M24 23v20M15 45h18"/>'],
    ['Chef hat', '<path d="M14 32v-8a8 8 0 0 1-3-14 9 9 0 0 1 13-4 9 9 0 0 1 13 4 8 8 0 0 1-3 14v8z" fill="#f5ebe3"/><path d="M14 39h20"/>']
  ];

  var PLATE =
    '<svg viewBox="0 0 200 200" aria-hidden="true">' +
    '<ellipse cx="100" cy="178" rx="68" ry="8" fill="rgba(50, 30, 15,.10)"/>' +
    '<circle cx="100" cy="100" r="92" fill="#fff" stroke="#6b4226" stroke-width="6"/>' +
    '<circle cx="100" cy="100" r="74" fill="none" stroke="#e3cdbd" stroke-width="3"/>' +
    '<circle cx="100" cy="100" r="58" fill="#f5ebe3"/>' +
    '<path d="M44 78a60 60 0 0 1 36-34" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".9"/>' +
    '<text x="100" y="121" text-anchor="middle" font-family="Fraunces, Georgia, serif" font-weight="700" font-size="66" fill="#6b4226">' + esc(NAME.charAt(0).toUpperCase()) + '</text>' +
    '</svg>';

  var closed = false, timer, el;

  function build() {
    var items = ICONS.map(function (ic, i) {
      var angle = i * (360 / ICONS.length);
      return '<div class="intro-item" style="--a:' + angle + 'deg;--d:' + (0.3 + i * 0.5).toFixed(2) + 's">' +
        '<span class="intro-pop"><span class="intro-icon ' + (i % 2 ? 'intro-dark' : 'intro-brand') + '" title="' + ic[0] + '">' +
        '<svg viewBox="0 0 48 48" aria-hidden="true">' + ic[1] + '</svg></span></span></div>';
    }).join('');

    el = document.createElement('div');
    el.className = 'intro';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'Welcome to ' + NAME);
    el.style.setProperty('--dur', DURATION_MS + 'ms');
    el.innerHTML =
      '<div class="intro-panel">' +
        '<button class="intro-skip" type="button">Skip</button>' +
        '<div class="intro-stage">' +
          '<div class="intro-ring">' + items + '</div>' +
          '<div class="intro-plate">' + PLATE + '</div>' +
        '</div>' +
        '<div class="intro-text">' +
          '<p class="intro-hello">Welcome to</p>' +
          '<div class="intro-name">' + esc(NAME) + '</div>' +
          '<p class="intro-sub">Order ahead. Arrive to food that’s ready.</p>' +
        '</div>' +
        '<div class="intro-bar"><span></span></div>' +
      '</div>';
    document.body.appendChild(el);
    root.classList.add('intro-ready');

    var skip = el.querySelector('.intro-skip');
    skip.addEventListener('click', close);
    document.addEventListener('keydown', onKey);

    try { sessionStorage.setItem('cp_intro_seen', '1'); } catch (e) { /* ignore */ }
    timer = setTimeout(close, DURATION_MS);
  }

  function onKey(e) { if (e.key === 'Escape') close(); }

  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    document.removeEventListener('keydown', onKey);
    if (!el) { root.classList.remove('intro-on', 'intro-ready'); return; }
    el.classList.add('leaving');
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
      root.classList.remove('intro-on', 'intro-ready');
    }, FADE_MS + 50);
  }

  if (document.body) build();
  else document.addEventListener('DOMContentLoaded', build);
})();
