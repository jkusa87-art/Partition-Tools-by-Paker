'use strict';
(() => {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fb = (n) => {
    if (n == null) return '—';
    const u = ['B', 'KB', 'MB', 'GB', 'TB']; let v = Number(n), i = 0;
    while (v >= 1024 && i < 4) { v /= 1024; i++; }
    return `${v.toFixed(i < 2 ? 0 : 2).replace('.', ',')} ${u[i]}`;
  };
  let data = null, disk = 0, seg = 0;

  const name = (s) => s.free ? 'Nieprzydzielone' : s.letter ? `${s.letter}:${s.volume && s.volume.label ? ' ' + s.volume.label : ''}` : (s.volume && s.volume.label) || { efi: 'EFI', msr: 'MSR', recovery: 'Odzyskiwanie' }[s.kind] || `Partycja ${s.number}`;
  const fsName = (s) => s.free ? '' : (s.volume && s.volume.fs) || 'brak systemu plików';
  const usedOf = (s) => (s.volume && s.volume.size ? s.volume.size - s.volume.free : null);
  const kv = (rows) => rows.filter((r) => r[1] != null && r[1] !== '').map(([k, v]) => `<div class="kv"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('');

  function renderMaps() {
    $('#maps').innerHTML = data.disks.map((d, di) => `
      <div class="map${di === disk ? ' sel' : ''}">
        <div class="info" data-d="${di}" data-s="0"><b>Dysk ${d.number} · ${fb(d.size)}</b><div class="m" title="${esc(d.model)}">${esc(d.model)}</div>${esc(d.style)} · ${esc(d.bus)}${d.offline ? ' · offline' : ''}</div>
        <div class="bar">${d.segments.map((s, si) => `
          <button class="seg k-${s.free ? 'free free' : s.kind}${di === disk && si === seg ? ' sel' : ''}" data-d="${di}" data-s="${si}" title="${esc(name(s))} · ${fb(s.size)}">
            ${usedOf(s) != null ? `<i data-w="${Math.round((usedOf(s) / s.volume.size) * 100)}"></i>` : ''}<span>${esc(name(s))}</span><span>${fb(s.size)}</span>
          </button>`).join('')}</div>
      </div>`).join('');
    // szerokość: proporcjonalna do rozmiaru, ale małe partycje zostają widoczne (atrybut style blokuje CSP)
    for (const b of document.querySelectorAll('.seg')) b.style.flexGrow = data.disks[b.dataset.d].segments[b.dataset.s].size / data.disks[b.dataset.d].size;
    for (const i of document.querySelectorAll('.seg i')) i.style.width = i.dataset.w + '%';
  }

  function renderDetails() {
    const d = data.disks[disk], s = d.segments[seg];
    $('#details').hidden = false;
    $('#diskTitle').textContent = `Partycje na dysku ${d.number}`;
    $('#notes').innerHTML = d.notes.map((n) => `<div class="hint">${esc(n)}</div>`).join('');
    $('#table').innerHTML = `<thead><tr><th>Partycja</th><th>System plików</th><th>Typ</th><th class="num">Rozmiar</th><th class="num">Zajęte</th><th class="num">Wolne</th></tr></thead><tbody>${d.segments.map((x, i) => `
      <tr class="${i === seg ? 'sel' : ''}" data-d="${disk}" data-s="${i}"><td><i class="dot k-${x.free ? 'free' : x.kind}"></i>${esc(name(x))}</td><td>${esc(fsName(x))}</td><td>${esc(x.free ? '' : x.typeName)}${x.logical ? ' (logiczna)' : ''}</td>
      <td class="num">${fb(x.size)}</td><td class="num">${usedOf(x) != null ? fb(usedOf(x)) : '—'}</td><td class="num">${x.volume && x.volume.size ? fb(x.volume.free) : x.free ? fb(x.size) : '—'}</td></tr>`).join('')}</tbody>`;
    if (!s) { $('#part').innerHTML = ''; $('#partTitle').textContent = 'Brak partycji'; return; }
    $('#partTitle').textContent = name(s);
    const flags = s.free ? '' : [s.boot && 'rozruchowa (Windows)', s.system && 'systemowa', s.active && 'aktywna', s.hidden && 'ukryta'].filter(Boolean).join(', ');
    $('#part').innerHTML = (s.hint ? `<div class="hint">${esc(s.hint)}</div>` : '') +
      (!s.free && s.volume && s.volume.fs === 'NTFS' ? '<button id="btnSize">Sprawdź, ile da się zmniejszyć</button><div id="sizeOut" class="note"></div>' : '') +
      kv([['Rozmiar', fb(s.size)], ['System plików', fsName(s)], ['Typ', s.typeName], ['Numer', s.number], ['Flagi', flags],
        ['BitLocker', s.bitlocker === 'On' ? 'włączony' : s.bitlocker === 'Off' ? 'wyłączony' : null], ['Klaster', s.volume && s.volume.cluster ? fb(s.volume.cluster) : null],
        ['Początek (bajt)', s.offset], ['Rozmiar (bajty)', s.size], ['Wyrównanie 4K', s.free ? null : s.offset % 4096 === 0 ? 'tak' : 'NIE'], ['GUID', s.guid]]);
    $('#disk').innerHTML = kv([['Model', d.model], ['Numer seryjny', d.serial], ['Pojemność', fb(d.size)], ['Tablica partycji', d.style], ['Złącze', d.bus], ['Stan wg Windows', d.health === 'Healthy' ? 'dobry' : d.health],
      ['Sektor logiczny / fizyczny', d.sector ? `${d.sector} / ${d.physicalSector} B` : null], ['Dysk systemowy', d.system || d.boot ? 'tak' : 'nie']]);
  }

  async function load() {
    $('#btnRefresh').disabled = true;
    $('#status').hidden = false; $('#status').textContent = 'Odczytuję dyski…';
    try {
      data = await window.paker.listDisks();
      $('#demo').hidden = !data.demo;
      disk = Math.min(disk, data.disks.length - 1);
      const boot = data.disks[disk].segments.findIndex((s) => s.boot);
      seg = Math.max(0, boot);
      $('#status').hidden = true;
      renderMaps(); renderDetails();
    } catch (e) {
      data = null; $('#maps').innerHTML = ''; $('#details').hidden = true;
      $('#status').textContent = 'Nie udało się odczytać dysków: ' + String(e.message || e).replace(/^Error invoking remote method '[^']+': Error: /, '');
    }
    $('#btnRefresh').disabled = false;
  }

  document.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-d][data-s]');
    if (t) { disk = Number(t.dataset.d); seg = Number(t.dataset.s); renderMaps(); renderDetails(); return; }
    if (e.target.id === 'btnSize') {
      const d = data.disks[disk], s = d.segments[seg], out = $('#sizeOut'), btn = e.target;
      btn.disabled = true; out.textContent = 'Windows analizuje wolumin, to może potrwać…';
      try {
        const r = await window.paker.supportedSize({ disk: d.number, partition: s.number });
        out.textContent = `Najmniejszy rozmiar: ${fb(r.min)} (można odzyskać ${fb(Math.max(0, s.size - r.min))}). Największy: ${fb(r.max)}.`;
      } catch (err) { out.textContent = 'Nie udało się: ' + String(err.message || err).replace(/^Error invoking remote method '[^']+': Error: /, ''); }
      btn.disabled = false;
    }
  });
  $('#btnRefresh').onclick = load;
  $('#btnReport').onclick = () => window.paker.saveReport();
  $('#btnSite').onclick = () => window.paker.openSite();
  $('#btnFeedback').onclick = async () => { $('#fbImg').src = await window.paker.feedbackShot(); $('#fbSend').disabled = !$('#fbText').value.trim(); $('#fb').showModal(); };
  $('#fbText').oninput = () => { $('#fbSend').disabled = !$('#fbText').value.trim(); };
  $('#fbCancel').onclick = () => $('#fb').close();
  $('#fbSend').onclick = async () => { await window.paker.feedbackSend({ kind: $('#fbKind').value, text: $('#fbText').value, withShot: $('#fbShot').checked, withInfo: $('#fbInfo').checked }); $('#fb').close(); };
  load();
})();
