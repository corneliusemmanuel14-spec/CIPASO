(async function () {
  'use strict';
  const { $, esc, load, telHref, waHref } = CP;
  const page = document.body.dataset.page;

  let data;
  try { data = await load(); } catch (e) { return; }
  const s = data.settings;

  if (page === 'gallery') {
    const g = $('#gallery');
    g.innerHTML = data.gallery.map((src, i) =>
      `<button data-i="${i}" aria-label="Open photo ${i + 1}"><img loading="lazy" src="${esc(src)}" alt="Photo ${i + 1} from ${esc(s.name)}"></button>`).join('');
    const lb = $('#lb'), img = $('#lb-img');
    const close = () => lb.classList.remove('open');
    g.addEventListener('click', e => {
      const b = e.target.closest('button[data-i]');
      if (!b) return;
      img.src = data.gallery[Number(b.dataset.i)];
      lb.classList.add('open');
    });
    $('#lb-x').addEventListener('click', close);
    lb.addEventListener('click', e => { if (e.target === lb) close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  }

  if (page === 'about') {
    $('#a-addr').textContent = `${s.address} (${s.landmark.toLowerCase()})`;
    const box = $('#a-img');
    const src = data.gallery[2] || data.gallery[0];
    if (src) box.innerHTML = `<img src="${esc(src)}" alt="${esc(s.name)}" style="width:100%;height:100%;object-fit:cover">`;
    if (window.matchMedia('(max-width: 800px)').matches) $('#about-grid').style.gridTemplateColumns = '1fr';
  }

  if (page === 'help') {
    $('#contacts').innerHTML = (s.contacts || []).map(c => `
      <div class="card contact">
        <span class="role">${esc(c.role)}</span>
        ${c.name ? `<b>${esc(c.name)}</b>` : ''}
        <a class="num" href="${esc(telHref(c.phone))}">${esc(c.phone)}</a>
        <div class="actions">
          <a class="btn btn-sm" href="${esc(telHref(c.phone))}">📞 Call</a>
          ${c.whatsapp ? `<a class="btn btn-sm btn-soft" target="_blank" rel="noopener" href="${esc(waHref(c.phone))}">WhatsApp</a>` : ''}
        </div>
      </div>`).join('') || '<p class="muted">Contact details will appear here.</p>';
  }
})();
