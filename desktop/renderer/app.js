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
  const MiB = 1024 * 1024;
  const clean = (e) => String(e.message || e).replace(/^Error invoking remote method '[^']+': Error: /, '');

  const name = (s) => s.free ? 'Nieprzydzielone' : s.letter ? `${s.letter}:${s.volume && s.volume.label ? ' ' + s.volume.label : ''}` : (s.volume && s.volume.label) || { efi: 'EFI', msr: 'MSR', recovery: 'Odzyskiwanie' }[s.kind] || `Partycja ${s.number}`;
  const fsName = (s) => s.free ? '' : (s.volume && s.volume.fs) || 'brak systemu plików';
  const usedOf = (s) => (s.volume && s.volume.size ? s.volume.size - s.volume.free : null);
  const kv = (rows) => rows.filter((r) => r[1] != null && r[1] !== '').map(([k, v]) => `<div class="kv"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('');

  function renderMaps() {
    $('#maps').innerHTML = data.disks.map((d, di) => `
      <div class="map${di === disk ? ' sel' : ''}">
        <div class="info" data-d="${di}" data-s="0"><b>Dysk ${d.number} · ${fb(d.size)}</b><div class="m" title="${esc(d.model)}">${esc(d.model)}</div>${esc(d.style)} · ${esc(d.bus)}${d.offline ? ' · offline' : ''}</div>
        <div class="bar">${d.segments.map((s, si) => `
          <button class="seg${s.pending ? ' pending' : ''} k-${s.free ? 'free free' : s.kind}${di === disk && si === seg ? ' sel' : ''}" data-d="${di}" data-s="${si}" title="${esc(name(s))} · ${fb(s.size)}">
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
      (!s.free && !s.pending && s.volume && s.volume.fs === 'NTFS' ? '<button id="btnSize">Sprawdź, ile da się zmniejszyć</button><div id="sizeOut" class="note"></div>' : '') +
      kv([['Rozmiar', fb(s.size)], ['System plików', fsName(s)], ['Typ', s.typeName], ['Numer', s.number], ['Flagi', flags],
        ['BitLocker', s.bitlocker === 'On' ? 'włączony' : s.bitlocker === 'Off' ? 'wyłączony' : null], ['Klaster', s.volume && s.volume.cluster ? fb(s.volume.cluster) : null],
        ['Początek (bajt)', s.offset], ['Rozmiar (bajty)', s.size], ['Wyrównanie 4K', s.free ? null : s.offset % 4096 === 0 ? 'tak' : 'NIE'], ['GUID', s.guid]]);
    $('#disk').innerHTML = kv([['Model', d.model], ['Numer seryjny', d.serial], ['Pojemność', fb(d.size)], ['Tablica partycji', d.style], ['Złącze', d.bus], ['Stan wg Windows', d.health === 'Healthy' ? 'dobry' : d.health],
      ['Sektor logiczny / fizyczny', d.sector ? `${d.sector} / ${d.physicalSector} B` : null], ['Dysk systemowy', d.system || d.boot ? 'tak' : 'nie']]);
  }

  // ───────── operacje ─────────
  function renderQueue() {
    $('#queue').hidden = !data.ops.length;
    $('#qList').innerHTML = data.ops.map((o) => `<li class="${o.destructive ? 'danger' : ''}">${esc(o.text)}</li>`).join('');
  }
  const ACTIONS = { resize: 'Zmień rozmiar', format: 'Formatuj', letter: 'Litera dysku', delete: 'Usuń' };
  function renderActions() {
    const d = data.disks[disk], s = d.segments[seg];
    let html = '';
    if (d.style === 'RAW') html = '<button data-act="init">Zainicjuj dysk</button>';
    else if (s && s.free) html = '<button data-act="create">Utwórz partycję</button>';
    else if (s) html = Object.entries(ACTIONS).map(([a, t]) => {
      const lock = s.locks[a];
      return `<button data-act="${a}" class="${a === 'delete' ? 'danger' : ''}" ${lock ? `disabled title="${esc(lock)}"` : ''}>${t}</button>`;
    }).join('');
    const to = d.style === 'MBR' ? 'GPT' : 'MBR';
    if (d.style !== 'RAW' && !((d.boot || d.system) && to === 'MBR')) html += `<button data-act="convert">Konwertuj dysk na ${to}</button>`;
    $('#actions').innerHTML = html;
  }
  function show() { renderMaps(); renderDetails(); renderActions(); renderQueue(); }

  const fsSelect = () => '<label>System plików: <select id="fFs"><option>NTFS</option><option>exFAT</option><option>FAT32</option></select></label><label>Etykieta: <input type="text" id="fLabel" maxlength="32"></label>';
  const letters = (first) => `<label>Litera: <select id="fLetter">${first}${'DEFGHIJKLMNOPQRSTUVWXYZ'.split('').filter((l) => !data.used.includes(l)).map((l) => `<option>${l}</option>`).join('')}</select></label>`;
  const sizeInput = (label, value, max) => `<label>${label} (MB): <input type="number" id="fSize" min="16" max="${max}" value="${value}" step="1"></label><p class="note">Najwięcej: ${max} MB (${fb(max * MiB)}). 1 GB = 1024 MB.</p>`;

  let act = null;
  function openOp(a) {
    const d = data.disks[disk], s = d.segments[seg];
    let title, body;
    if (a === 'init') { title = `Zainicjuj dysk ${d.number}`; body = '<label>Tablica partycji: <select id="fStyle"><option>GPT</option><option>MBR</option></select></label>'; }
    if (a === 'create') {
      const max = Math.floor((Math.min(s.offset + s.size, d.size - MiB) - Math.ceil(s.offset / MiB) * MiB) / MiB);
      title = 'Nowa partycja'; body = sizeInput('Rozmiar', max, max) + fsSelect() + letters('<option value="">bez litery</option>');
    }
    if (a === 'resize') {
      const next = d.segments[seg + 1];
      const max = Math.floor((next && next.free ? Math.min(next.offset + next.size, d.size - MiB) - s.offset : s.size) / MiB);
      title = `Zmień rozmiar: ${name(s)}`;
      body = sizeInput('Nowy rozmiar', Math.floor(s.size / MiB), max) + '<p class="note">Powiększyć można tylko o wolne miejsce leżące zaraz za partycją.</p><p class="note" id="fMin"></p>';
      if (!s.pending && s.volume && s.volume.fs === 'NTFS') {
        window.paker.supportedSize({ disk: d.number, partition: s.number }).then((r) => { const el = $('#fMin'); if (el) el.textContent = `Windows pozwala zmniejszyć najwyżej do ${Math.ceil(r.min / MiB)} MB.`; }).catch(() => {});
      }
    }
    if (a === 'format') { title = `Formatuj: ${name(s)}`; body = fsSelect() + '<div class="hint">Wszystkie pliki na tej partycji zostaną skasowane.</div>'; }
    if (a === 'letter') { title = `Litera: ${name(s)}`; body = letters(s.letter ? '<option value="">usuń literę</option>' : '') + '<p class="note">Programy zainstalowane na tej partycji mogą przestać działać po zmianie litery.</p>'; }
    if (a === 'delete') { title = `Usunąć ${name(s)} (${fb(s.size)})?`; body = '<div class="hint">Wszystkie pliki na tej partycji zostaną skasowane.</div>'; }
    if (a === 'convert') {
      const to = d.style === 'MBR' ? 'GPT' : 'MBR';
      title = `Konwertuj dysk ${d.number}: ${d.style} → ${to}`;
      body = d.boot || d.system
        ? '<div class="hint">Po konwersji <b>trzeba w BIOS-ie przełączyć komputer na UEFI</b> (wyłączyć CSM/Legacy), inaczej Windows się nie uruchomi. Tej zmiany nie da się cofnąć.</div><p class="note">Użyję narzędzia MBR2GPT z Windows.</p>'
        : '<div class="hint">Partycje i pliki zostają na miejscu, zmienia się tylko tablica partycji. Zrób najpierw kopię ważnych danych.</div><p class="note">Kopia starej tablicy trafi do folderu Dokumenty → „Partition Tools - kopie”. Dysk startowy innego systemu po konwersji może się nie uruchomić.</p>';
      body += '<p class="note" id="fCheck">Sprawdzam, czy dysk się nadaje…</p>';
    }
    act = a;
    $('#opTitle').textContent = title; $('#opBody').innerHTML = body; $('#opErr').textContent = '';
    $('#opOk').disabled = a === 'convert';
    $('#opd').showModal();
    if (a === 'convert') {
      const ticket = ++checking;
      window.paker.checkConvert({ type: 'convert', disk: d.number, style: d.style === 'MBR' ? 'GPT' : 'MBR' })
        .then(() => { if (ticket === checking && act === 'convert') { $('#fCheck').textContent = 'Dysk się nadaje.'; $('#opOk').disabled = false; } })
        .catch((e) => { if (ticket === checking && act === 'convert') { $('#fCheck').textContent = ''; $('#opErr').textContent = clean(e); } });
    }
  }
  let checking = 0;
  async function addOp() {
    const d = data.disks[disk], s = d.segments[seg], val = (id) => ($(id) ? $(id).value : undefined);
    const op = { type: act, disk: d.number, offset: s && s.offset, fs: val('#fFs'), label: val('#fLabel'), letter: val('#fLetter'), style: val('#fStyle') };
    if (act === 'convert') op.style = d.style === 'MBR' ? 'GPT' : 'MBR';
    if (act === 'create') { op.offset = Math.ceil(s.offset / MiB) * MiB; op.size = Math.round(Number(val('#fSize'))) * MiB; }
    if (act === 'resize') op.newSize = Math.round(Number(val('#fSize'))) * MiB;
    try {
      data = await window.paker.queueAdd(op);
      seg = Math.min(seg, data.disks[disk].segments.length - 1);
      $('#opd').close(); show();
    } catch (e) { $('#opErr').textContent = clean(e); }
  }
  async function queueCall(fn) { data = await fn(); seg = Math.min(seg, data.disks[disk].segments.length - 1); show(); }
  function openRun() {
    $('#runList').innerHTML = $('#qList').innerHTML;
    $('#runWarn').hidden = !data.ops.some((o) => o.destructive);
    $('#runWhat').textContent = data.ops.some((o) => o.text.startsWith('Konwertuj')) ? 'Konwersja zmienia tablicę partycji – przerwanie w trakcie może odciąć dostęp do danych.' : 'Usuwanie, formatowanie i inicjowanie kasują dane bez możliwości cofnięcia.';
    $('#runConfirm').value = ''; $('#runState').textContent = '';
    $('#runOk').disabled = $('#runCancel').disabled = false;
    $('#run').showModal();
  }
  async function runQueue() {
    $('#runOk').disabled = $('#runCancel').disabled = true;
    $('#runState').textContent = 'Sprawdzam dyski…';
    try {
      data = await window.paker.queueRun($('#runConfirm').value.trim().toUpperCase());
      seg = 0; $('#run').close(); show();
      $('#status').hidden = false;
      $('#status').textContent = data.error ? `Przerwano. Wykonane: ${data.done.length}. Niewykonane: ${(data.notRun || []).length}. Błąd – ${data.error}${data.uncertain ? ' / Możliwa częściowa zmiana: ' + data.uncertain : ''}${data.refreshed === false ? ' / ODŚWIEŻ DYSKI' : ''}. Dziennik: ${data.journalPath || ''}` : `Gotowe. Wykonane operacje: ${data.done.length}.`;
    } catch (e) {
      $('#runState').textContent = clean(e);
      $('#runOk').disabled = $('#runCancel').disabled = false;
    }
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
      show();
    } catch (e) {
      data = null; $('#maps').innerHTML = ''; $('#details').hidden = true;
      $('#status').textContent = 'Nie udało się odczytać dysków: ' + String(e.message || e).replace(/^Error invoking remote method '[^']+': Error: /, '');
    }
    $('#btnRefresh').disabled = false;
  }

  document.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-d][data-s]');
    if (t) { disk = Number(t.dataset.d); seg = Number(t.dataset.s); show(); return; }
    const a = e.target.closest('[data-act]');
    if (a) { openOp(a.dataset.act); return; }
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
  $('#opOk').onclick = addOp;
  $('#opCancel').onclick = () => $('#opd').close();
  $('#qUndo').onclick = () => queueCall(window.paker.queueUndo);
  $('#qClear').onclick = () => queueCall(window.paker.queueClear);
  $('#qApply').onclick = openRun;
  $('#runCancel').onclick = () => $('#run').close();
  $('#runOk').onclick = runQueue;
  $('#run').addEventListener('cancel', (e) => { if ($('#runCancel').disabled) e.preventDefault(); });
  window.paker.onProgress((p) => { $('#runState').textContent = `Operacja ${p.index + 1} z ${p.total}: ${p.text}…`; });
  $('#btnReport').onclick = () => window.paker.saveReport();
  $('#btnRestore').onclick = async () => {
    try {
      const n = await window.paker.restoreTable();
      if (n != null) { await load(); $('#status').hidden = false; $('#status').textContent = `Przywrócono tablicę partycji na dysku ${n}.`; }
    } catch (e) { $('#status').hidden = false; $('#status').textContent = 'Nie przywrócono: ' + clean(e); }
  };
  $('#btnSite').onclick = () => window.paker.openSite();
  $('#btnFeedback').onclick = async () => { $('#fbImg').src = await window.paker.feedbackShot(); $('#fbSend').disabled = !$('#fbText').value.trim(); $('#fb').showModal(); };
  $('#fbText').oninput = () => { $('#fbSend').disabled = !$('#fbText').value.trim(); };
  $('#fbCancel').onclick = () => $('#fb').close();
  $('#fbSend').onclick = async () => { await window.paker.feedbackSend({ kind: $('#fbKind').value, text: $('#fbText').value, withShot: $('#fbShot').checked, withInfo: $('#fbInfo').checked }); $('#fb').close(); };
  load();
})();
