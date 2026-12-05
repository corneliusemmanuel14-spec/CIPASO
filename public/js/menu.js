(async function () {
  'use strict';
  const { $, $$, esc, load, arrivalPicker, store, fmtTime, fmtDate, dishCard, bindDishCards } = CP;

  let data;
  try { data = await load(); } catch (e) {
    $('#menu-root').innerHTML = '<div class="empty">We could not load the menu. Please refresh the page.</div>';
    return;
  }

  const root = $('#menu-root');
  let activeCat = 'All';
  let query = '';

  function currentTime() { return store.get('cp_booking', {}).time || ''; }

  function updateHint(b) {
    const el = $('#m-hint');
    if (b.date && b.time) el.innerHTML = `Showing what is available for <b>${esc(fmtDate(b.date))} at ${esc(fmtTime(b.time))}</b>.`;
    else el.textContent = 'Pick a date and time so we can show only what we can serve then.';
  }

  const picker = arrivalPicker($('#m-date'), $('#m-time'), data.settings, b => { updateHint(b); render(); });
  updateHint(picker.get());

  function cats() {
    const used = new Set(data.menu.map(m => m.category));
    return ['All'].concat(data.categories.filter(c => used.has(c)));
  }

  function renderCats() {
    $('#cats').innerHTML = cats().map(c =>
      `<button class="chip${c === activeCat ? ' active' : ''}" role="tab" aria-selected="${c === activeCat}" data-cat="${esc(c)}">${esc(c)}</button>`).join('');
  }

  function render() {
    const time = currentTime();
    const q = query.trim().toLowerCase();
    let items = data.menu.filter(m => (activeCat === 'All' || m.category === activeCat) &&
      (!q || m.name.toLowerCase().includes(q) || (m.description || '').toLowerCase().includes(q)));

    if (!items.length) {
      root.innerHTML = '<div class="empty"><p>No dishes match your search.</p></div>';
      return;
    }
    const order = cats().filter(c => c !== 'All');
    root.innerHTML = order.map(c => {
      const list = items.filter(m => m.category === c);
      if (!list.length) return '';
      return `<div class="cat-block" id="cat-${esc(c.replace(/\W+/g, '-'))}"><h2>${esc(c)}</h2><div class="dish-grid">${list.map(m => dishCard(m, time)).join('')}</div></div>`;
    }).join('');
  }

  $('#cats').addEventListener('click', e => {
    const b = e.target.closest('.chip');
    if (!b) return;
    activeCat = b.dataset.cat;
    renderCats();
    render();
    window.scrollTo({ top: Math.max(0, root.getBoundingClientRect().top + scrollY - 190), behavior: 'smooth' });
  });
  $('#search').addEventListener('input', e => { query = e.target.value; render(); });

  bindDishCards(root);
  renderCats();
  render();
})();
