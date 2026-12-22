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
  let data = null, disk = 0, seg = 0, loading = false, adding = false;
  let contextTarget = null;
  const MiB = 1024 * 1024;
  const clean = (e) => String(e.message || e).replace(/^Error invoking remote method '[^']+': Error: /, '');

  const name = (s) => s.free ? 'Nieprzydzielone' : s.letter ? `${s.letter}:${s.volume && s.volume.label ? ' ' + s.volume.label : ''}` : (s.volume && s.volume.label) || { efi: 'EFI', msr: 'MSR', recovery: 'Odzyskiwanie' }[s.kind] || `Partycja ${s.number}`;
  const fsName = (s) => s.free ? '' : (s.volume && s.volume.fs) || 'brak systemu plików';
  const usedOf = (s) => (s.volume && s.volume.size ? s.volume.size - s.volume.free : null);
  const kv = (rows) => rows.filter((r) => r[1] != null && r[1] !== '').map(([k, v]) => `<div class="kv"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('');

  function renderMaps() {
    $('#maps').innerHTML = data.disks.map((d, di) => `
      <div class="map${di === disk ? ' sel' : ''}">
        <div class="info" tabindex="0" role="button" aria-haspopup="menu" data-d="${di}" data-s="0" data-target="disk"><b>Dysk ${d.number} · ${fb(d.size)}</b><div class="m" title="${esc(d.model)}">${esc(d.model)}</div>${esc(d.style)} · ${esc(d.bus)}${d.offline ? ' · offline' : ''}</div>
        <div class="bar">${d.segments.map((s, si) => `
          <button class="seg${s.pending ? ' pending' : ''} k-${s.free ? 'free free' : s.kind}${di === disk && si === seg ? ' sel' : ''}" aria-haspopup="menu" data-d="${di}" data-s="${si}" title="${esc(name(s))} · ${fb(s.size)}">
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
      <tr tabindex="0" aria-haspopup="menu" class="${i === seg ? 'sel' : ''}" data-d="${disk}" data-s="${i}"><td><i class="dot k-${x.free ? 'free' : x.kind}"></i>${esc(name(x))}</td><td>${esc(fsName(x))}</td><td>${esc(x.free ? '' : x.typeName)}${x.logical ? ' (logiczna)' : ''}</td>
      <td class="num">${fb(x.size)}</td><td class="num">${usedOf(x) != null ? fb(usedOf(x)) : '—'}</td><td class="num">${x.volume && x.volume.size ? fb(x.volume.free) : x.free ? fb(x.size) : '—'}</td></tr>`).join('')}</tbody>`;
    if (!s) { $('#part').innerHTML = ''; $('#partTitle').textContent = 'Brak partycji'; } else {
    $('#partTitle').textContent = name(s);
    const flags = s.free ? '' : [s.boot && 'rozruchowa (Windows)', s.system && 'systemowa', s.active && 'aktywna', s.hidden && 'ukryta'].filter(Boolean).join(', ');
    $('#part').innerHTML = (s.hint ? `<div class="hint">${esc(s.hint)}</div>` : '') +
      (!s.free && !s.pending && s.volume && s.volume.fs === 'NTFS' ? '<button id="btnSize">Sprawdź, ile da się zmniejszyć</button><div id="sizeOut" class="note"></div>' : '') +
      kv([['Rozmiar', fb(s.size)], ['System plików', fsName(s)], ['Typ', s.typeName], ['Numer', s.number], ['Flagi', flags],
        ['Stan woluminu wg Windows', s.volume && s.volume.health], ['BitLocker', s.bitlocker === 'On' ? 'włączony' : s.bitlocker === 'Off' ? 'wyłączony' : null], ['Klaster', s.volume && s.volume.cluster ? fb(s.volume.cluster) : null],
        ['Początek (bajt)', s.offset], ['Rozmiar (bajty)', s.size], ['Wyrównanie 4K', s.free ? null : s.offset % 4096 === 0 ? 'tak' : 'NIE'], ['GUID', s.guid]]);
    }
    $('#disk').innerHTML = kv([['Model', d.model], ['Numer seryjny', d.serial], ['Pojemność', fb(d.size)], ['Tablica partycji', d.style], ['Złącze', d.bus], ['Stan wg Windows', d.health === 'Healthy' ? 'dobry' : d.health],
      ['Sektor logiczny / fizyczny', d.sector ? `${d.sector} / ${d.physicalSector} B` : null], ['Dysk systemowy', d.system || d.boot ? 'tak' : 'nie']]);
  }

  // ───────── operacje ─────────
  function renderQueue() {
    $('#queue').hidden = !data.ops.length;
    $('#qList').innerHTML = data.ops.map((o) => `<li class="${o.destructive ? 'danger' : ''}">${esc(o.text)}</li>`).join('');
  }
  const ACTIONS = { resize: 'Zmień rozmiar', label: 'Zmień etykietę', letter: 'Litera dysku', format: 'Formatuj', delete: 'Usuń' };
  function actionsFor(kind) {
    if (!data || !data.disks[disk]) return [];
    const d = data.disks[disk], s = d.segments[seg];
    const disabled = data.stale ? 'Odśwież listę dysków.' : loading ? 'Odczytuję dyski…' : null;
    const item = (id, label, lock) => ({ id, label, lock: disabled || lock, danger: id === 'delete' || id === 'format' });
    const diskActions = [];
    const diagLock = data.ops.length ? 'Najpierw zastosuj lub wyczyść pozostałe.' : data.errors?.length ? 'Odczyt dysków jest niekompletny. Odśwież listę.' : (!d.uniqueId && !d.serial) ? 'Brak jednoznacznego identyfikatora dysku.' : data.demo ? 'Tryb demo: brak prawdziwego dysku.' : null;
    diskActions.push(item('health','Diagnostyka SMART / NVMe (Windows)',diagLock));
    diskActions.push(item('surface','Test odczytu powierzchni',diagLock || (d.offline ? 'Dysk jest offline.' : null) || (![512,4096].includes(d.sector) ? 'Nieobsługiwana geometria dysku.' : null))); 
    if (d.style === 'RAW') diskActions.push(item('init', 'Zainicjuj dysk', d.locks?.init));
    else if (['GPT', 'MBR'].includes(d.style)) {
      const to = d.style === 'MBR' ? 'GPT' : 'MBR';
      diskActions.push(item('convert', `Konwertuj dysk na ${to}`, d.locks?.convert || ((d.boot || d.system) && to === 'MBR' ? 'Dysku systemowego nie można konwertować na MBR.' : null)));
      diskActions.push(item('tablecheck', 'Sprawdź tablicę partycji', data.ops.length ? 'Najpierw zastosuj lub wyczyść pozostałe.' : d.offline ? 'Dysk jest offline.' : data.errors?.length ? 'Odczyt dysków jest niekompletny. Odśwież listę.' : null));
    }
    const virtualImageLock=diagLock || (d.boot||d.system||d.segments.some(p=>p.boot||p.system) ? 'Nie można tworzyć obrazu aktywnego dysku systemowego.' : !d.offline&&!d.readOnly ? 'Źródło musi być offline lub tylko do odczytu.' : null) || (d.bus!=='File Backed Virtual'||!['GPT','MBR'].includes(d.style)||!d.segments.some(p=>!p.free)||d.segments.some(p=>!p.free&&(p.logical||!['data','efi','msr','recovery','linux'].includes(p.kind))) ? 'Obrazy partycji: wymagany podstawowy dysk wirtualny GPT/MBR.' : null);
    diskActions.push(item('partimage','Obrazy wybranych partycji',virtualImageLock));
    diskActions.push(item('image','Utwórz obraz dysku (SHA-256)',diagLock || (d.boot||d.system||d.segments.some(p=>p.boot||p.system) ? 'Nie można tworzyć obrazu aktywnego dysku systemowego.' : !d.offline&&!d.readOnly ? 'Źródło musi być offline lub tylko do odczytu.' : null)));
    diskActions.push(item('restoreplan','Sprawdź plan przywracania RAW',diagLock || (d.boot||d.system||d.segments.some(p=>p.boot||p.system) ? 'Dysk systemowy jest chroniony.' : null)));
    if (kind === 'disk') return diskActions;
    const partitionActions = [];
    if (d.style === 'RAW') return diskActions;
    if (s?.free) partitionActions.push(item('create', 'Utwórz partycję', s.locks?.create));
    else if (s) for (const [id, label] of Object.entries(ACTIONS)) partitionActions.push(item(id, label, s.locks?.[id]));
    if (s && !s.free && !s.pending && s.letter && !s.hidden) partitionActions.push(item('browse','Otwórz w Eksploratorze',diagLock || (d.offline ? 'Dysk jest offline.' : null)));
    if (s && !s.free && !s.pending && s.volume?.fs === 'NTFS') partitionActions.push(item('sizecheck', 'Sprawdź, ile da się zmniejszyć', null));
    if(kind==='partition'&&s&&!s.free&&!s.pending)partitionActions.push(item('partimage','Obrazy wybranych partycji',virtualImageLock));
    return kind === 'toolbar' ? [...partitionActions, ...diskActions] : partitionActions;
  }
  // Context-only decorative glyphs. The button still owns its label, focus,
  // disabled state and action identifier; SVGs cannot receive pointer or keyboard input.
  const CONTEXT_ICONS = Object.freeze({
    resize: '<path d="M3 5h18v14H3zM6 12h12m-9-3-3 3 3 3m6-6 3 3-3 3"/>',
    label: '<path d="M3 4h9l9 9-8 8-10-10z"/><circle cx="7.5" cy="8" r="1"/>',
    letter: '<path d="m3 18 5-12h2l5 12M5 14h8m6-4v.5m0 5.5v.5"/>',
    format: '<path d="M3 15v5h18v-5M3 15h18M6 17.5h2m4-13 6 6-5 5H8l-3-3zM9 8l5 5"/>',
    delete: '<path d="M4 6h16M9 6V3h6v3m3 0-1 15H7L6 6m4 4v7m4-7v7"/>',
    browse: '<path d="M3 6h7l2 3h9v12H3zM3 17l3-6h15"/>',
    sizecheck: '<path d="M3 6v12m18-12v12M6 12h5m-2-3 3 3-3 3m9-3h-5m2-3-3 3 3 3"/>',
    health: '<path d="M3 12h4l3-6 4 12 3-6h4M3 3h18v18H3z"/>',
    surface: '<path d="M3 4h14v14H3zM6 8h8M6 12h4"/><circle cx="16.5" cy="16.5" r="4"/><path d="m19.4 19.4 2.6 2.6"/>',
    init: '<path d="M3 7h18v12H3zM6 15h2m8-5h6m-3-3v6"/>',
    convert: '<path d="M3 8h17m-4-4 4 4-4 4M21 16H4m4-4-4 4 4 4"/>',
    tablecheck: '<path d="M3 3h18v17H3zM3 8h18M9 8v12M3 14h6m5 1 2 2 4-5"/>',
    partimage: '<path d="M3 4h18v11H3zM10 4v11m6-11v11M12 16v5m-3-3 3 3 3-3"/>',
    image: '<path d="M3 4h18v11H3zM6 11h2m4 4v6m-3-3 3 3 3-3"/>',
    restoreplan: '<path d="M8 4h8V2H8zM8 4H5v17h14V4h-3M9 11H7m2-2-2 2 2 2m-2-2h6a3 3 0 0 1 0 6h-3"/>',
    create: '<path d="M3 4h18v16H3zM12 8v8m-4-4h8"/>',
    report: '<path d="M5 3h10l4 4v14H5zM15 3v5h4M8 12h8m-8 4h8"/>',
    details: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.5"/>'
  });
  function contextContent(id, label, lock) {
    return `<svg class="context-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${CONTEXT_ICONS[id]}</svg><span class="context-copy"><span class="context-label">${esc(label)}</span>${lock ? `<small>${esc(lock)}</small>` : ''}</span>`;
  }
  function contextLink(id, label) {
    return `<button type="button" role="menuitem" tabindex="-1" data-menu="${id}">${contextContent(id, label)}</button>`;
  }
  function actionButtons(items, menu = false) {
    return items.map(({ id, label, lock, danger }) => `<button type="button" ${menu ? 'role="menuitem" tabindex="-1"' : ''} data-act="${id}" class="${danger ? 'danger' : ''}" ${lock ? `disabled ${menu ? 'aria-disabled="true"' : ''} title="${esc(lock)}"` : ''}>${menu ? contextContent(id, label, lock) : esc(label)}</button>`).join('');
  }
  // ───────── działy: po lewej nawigacja, po prawej tylko operacje na zaznaczonej partycji ─────────
  let page = 'partitions', moreOpen = false;
  const RARE = ['sizecheck', 'partimage'];
  function renderActions() {
    const d = data.disks[disk], s = d.segments[seg], items = actionsFor('partition').filter(x => d.style !== 'RAW' || x.id === 'init');
    const row = ({ id, label, lock, danger }) => `<button type="button" data-act="${id}" class="${danger ? 'danger' : ''}" ${lock ? `disabled title="${esc(lock)}"` : ''}>${contextContent(id, label, lock)}</button>`;
    const used = s && !s.free ? usedOf(s) : null;
    $('#sideHead').innerHTML = s ? `<h3>${esc(name(s))}</h3><p class="note">${fb(s.size)}${fsName(s) ? ` · <span>${esc(fsName(s))}</span>` : ''}</p>${used != null ? `<div class="use"><i></i></div><p class="note"><span>Zajęte</span> ${fb(used)} · <span>Wolne</span> ${fb(s.volume.free)}</p>` : ''}` : `<h3>Dysk ${d.number}</h3>`;
    const bar = $('#sideHead .use i'); if (bar) bar.style.width = Math.round(used / s.volume.size * 100) + '%';
    const rare = items.filter(x => RARE.includes(x.id));
    $('#actions').innerHTML = items.filter(x => !RARE.includes(x.id)).map(row).join('') + (rare.length ? `<details${moreOpen ? ' open' : ''}><summary>Więcej</summary>${rare.map(row).join('')}</details>` : '');
    const more = $('#actions details'); if (more) more.ontoggle = () => { moreOpen = more.open; };
    const all = new Map(actionsFor('toolbar').map(x => [x.id, x]));
    for (const c of document.querySelectorAll('.card[data-act]')) {
      const x = all.get(c.dataset.act), why = c.querySelector('em'), other = d.style === 'RAW' ? 'Dysk jest pusty. Najpierw go zainicjuj.' : 'Ten dysk jest już przygotowany do pracy.';
      if (x && c.dataset.act === 'convert') c.querySelector('b').textContent = x.label;
      c.disabled = !x || !!x.lock; why.hidden = !c.disabled; why.textContent = x ? x.lock || '' : other;
    }
    for (const sel of document.querySelectorAll('[data-disk]')) { sel.innerHTML = data.disks.map((x, i) => `<option value="${i}">${x.number} · ${esc(x.model)} · ${fb(x.size)}</option>`).join(''); sel.value = String(disk); }
  }
  function setPage(p) {
    page = p; hideContext();
    for (const b of document.querySelectorAll('[data-page]')) { if (b.dataset.page === p) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
    for (const b of document.querySelectorAll('[data-page-body]')) b.hidden = b.dataset.pageBody !== p;
    $('#side').hidden = p !== 'partitions' || !data; $('main').scrollTop = 0;
  }
  for (const b of document.querySelectorAll('[data-page]')) b.onclick = () => setPage(b.dataset.page);
  for (const sel of document.querySelectorAll('[data-disk]')) sel.onchange = () => { disk = Number(sel.value); seg = 0; show(); };
  function hideContext(restoreFocus = false) {
    const menu = $('#contextMenu');
    if (menu.hidden) return;
    menu.hidden = true;
    if (restoreFocus && contextTarget) document.querySelector(`[data-d="${contextTarget.d}"][data-s="${contextTarget.s}"]${contextTarget.kind === 'disk' ? '[data-target="disk"]' : ':not([data-target="disk"])'}`)?.focus();
    contextTarget = null;
  }
  function show() { hideContext(); renderMaps(); renderDetails(); renderActions(); renderQueue(); $('#side').hidden = page !== 'partitions'; }
  function showContext(target, x, y) {
    if (!data || loading || document.querySelector('dialog[open]')) return;
    const d = Number(target.dataset.d), s = Number(target.dataset.s), kind = target.dataset.target === 'disk' ? 'disk' : 'partition';
    if (!data.disks[d] || (kind === 'partition' && !data.disks[d].segments[s])) return;
    disk = d; seg = s; show();
    contextTarget = { d, s, kind };
    const menu = $('#contextMenu');
    const title = kind === 'disk' ? `Dysk ${data.disks[d].number}` : name(data.disks[d].segments[s]);
    const items = actionsFor(kind);
    menu.innerHTML = `<div class="context-title">${esc(title)}</div>` + actionButtons(items, true) + (kind === 'disk' ? contextLink('report', 'Zapisz raport') : '') + contextLink('details', 'Szczegóły');
    menu.hidden = false;
    menu.style.left = '0px'; menu.style.top = '0px';
    menu.style.left = `${Math.max(4, Math.min(x, innerWidth - menu.offsetWidth - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(y, innerHeight - menu.offsetHeight - 4))}px`;
    menu.querySelector('button:not(:disabled)')?.focus();
  }
  document.addEventListener('contextmenu', e => {
    const target = e.target.closest('[data-d][data-s]');
    if (target) { e.preventDefault(); showContext(target, e.clientX, e.clientY); }
    else hideContext();
  });
  document.addEventListener('keydown', e => {
    const menu = $('#contextMenu');
    if (!menu.hidden) {
      if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); hideContext(true); return; }
      if (['ArrowDown','ArrowUp','Home','End'].includes(e.key)) {
        e.preventDefault(); const items = [...menu.querySelectorAll('button:not(:disabled)')];
        const i = items.indexOf(document.activeElement);
        items[e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
      }
      return;
    }
    const target = e.target.closest('[data-d][data-s]');
    if (target && (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) { e.preventDefault(); const r = target.getBoundingClientRect(); showContext(target, r.left, r.bottom); }
  });
  window.addEventListener('resize', () => hideContext());
  $('main').addEventListener('scroll', () => hideContext());

  const fsSelect = () => '<label>System plików: <select id="fFs"><option>NTFS</option><option>exFAT</option><option>FAT32</option></select></label><label>Etykieta: <input type="text" id="fLabel" maxlength="32"></label>';
  const letters = (first) => `<label>Litera: <select id="fLetter">${first}${'DEFGHIJKLMNOPQRSTUVWXYZ'.split('').filter((l) => !data.used.includes(l)).map((l) => `<option>${l}</option>`).join('')}</select></label>`;
  const sizeInput = (label, value, max) => `<label>${label} (MB): <input type="number" id="fSize" min="16" max="${max}" value="${value}" step="1"></label><p class="note">Najwięcej: ${max} MB (${fb(max * MiB)}). 1 GB = 1024 MB.</p>`;

  let act = null, resizeEditor = null;
  function openOp(a) {
    const d = data.disks[disk], s = d.segments[seg];
    let title, body;
    if (a === 'init') { title = `Zainicjuj dysk ${d.number}`; body = '<label>Tablica partycji: <select id="fStyle"><option>GPT</option><option>MBR</option></select></label>'; }
    if (a === 'create') {
      const max = Math.floor((Math.min(s.offset + s.size, d.size - MiB) - Math.max(MiB, Math.ceil(s.offset / MiB) * MiB)) / MiB);
      title = 'Nowa partycja'; body = sizeInput('Rozmiar', max, max) + fsSelect() + letters('<option value="">bez litery</option>');
    }
    if (a === 'resize') {
      title = `Zmień rozmiar: ${name(s)}`;
      body = '<div id="resizeEditor"></div>';
    }
    if (a === 'label') { title = `Zmień etykietę: ${name(s)}`; body = `<label>Etykieta: <input type="text" id="fLabel" maxlength="${s.volume.fs === 'NTFS' ? 32 : 11}" value="${esc(s.volume.label || '')}"></label>`; }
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
    resizeEditor = null;
    $('#opd').classList.toggle('resize-dialog', a === 'resize');
    $('#opOk').disabled = a === 'convert' || a === 'resize';
    $('#opd').showModal();
    if (a === 'resize') {
      const ticket = ++checking;
      try {
        const editor = resizeEditor = window.PakerResize.mount($('#resizeEditor'), {
          disk: d, part: s, next: d.segments[seg+1], format: fb, translate: window.T,
          onValid: valid => { $('#opOk').disabled = !valid; }
        });
        if (s.pending) {
          editor.setRange({min:editor.geometry.baseMin*MiB,max:editor.geometry.baseMax*MiB},true);
        } else {
          const live = () => ticket === checking && $('#opd').open && act === 'resize' && resizeEditor === editor;
          window.paker.supportedSize({ disk: d.number, partition: s.number })
            .then(r => { if (live()) editor.setRange(r); })
            .catch(e => { if (live()) editor.fail(clean(e)); });
        }
      } catch(e) { $('#opErr').textContent = clean(e); $('#opOk').disabled = true; }
    }
    if (a === 'convert') {
      const ticket = ++checking;
      window.paker.checkConvert({ type: 'convert', disk: d.number, style: d.style === 'MBR' ? 'GPT' : 'MBR' })
        .then(() => { if (ticket === checking && $('#opd').open && act === 'convert') { $('#fCheck').textContent = 'Dysk się nadaje.'; $('#opOk').disabled = false; } })
        .catch((e) => { if (ticket === checking && $('#opd').open && act === 'convert') { $('#fCheck').textContent = ''; $('#opErr').textContent = clean(e); } });
    }
  }
  let checking = 0;
  async function addOp() {
    if (adding) return;
    const d = data.disks[disk], s = d.segments[seg], val = (id) => ($(id) ? $(id).value : undefined);
    const op = { type: act, disk: d.number, offset: s && s.offset, fs: val('#fFs'), label: val('#fLabel'), letter: val('#fLetter'), style: val('#fStyle') };
    if (act === 'convert') op.style = d.style === 'MBR' ? 'GPT' : 'MBR';
    if (act === 'create') { op.offset = Math.max(MiB, Math.ceil(s.offset / MiB) * MiB); op.size = Math.round(Number(val('#fSize'))) * MiB; }
    if (act === 'resize') {
      op.newSize = resizeEditor?.size();
      if (op.newSize == null) return;
      resizeEditor.setBusy(true);
    }
    adding = true; $('#opOk').disabled = $('#opCancel').disabled = true;
    try {
      data = await window.paker.queueAdd(op);
      seg = Math.min(seg, data.disks[disk].segments.length - 1);
      $('#opd').close(); show();
    } catch (e) { $('#opErr').textContent = clean(e); }
    finally { adding = false; $('#opCancel').disabled = false; if (act === 'resize' && resizeEditor) resizeEditor.setBusy(false); else $('#opOk').disabled = false; }
  }
  async function queueCall(fn) { try { data = await fn(); seg = Math.max(0, Math.min(seg, data.disks[disk].segments.length - 1)); show(); } catch (e) { $('#status').hidden = false; $('#status').textContent = clean(e); } }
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
    if (loading) return; loading = true; hideContext();
    $('#btnRefresh').disabled = true; $('#side').hidden = true; for (const c of document.querySelectorAll('.card[data-act]')) c.disabled = true; $('#details').hidden = true; $('#maps').innerHTML = ''; $('#queue').hidden = true;
    $('#status').hidden = false; $('#status').textContent = 'Odczytuję dyski…';
    try {
      data = await window.paker.listDisks();
      $('#demo').hidden = !data.demo;
      disk = Math.min(disk, data.disks.length - 1);
      const boot = data.disks[disk].segments.findIndex((s) => s.boot);
      seg = Math.max(0, boot);
      $('#status').hidden = true;
      loading = false; show();
    } catch (e) {
      data = null; $('#maps').innerHTML = ''; $('#details').hidden = true;
      $('#status').textContent = 'Nie udało się odczytać dysków: ' + String(e.message || e).replace(/^Error invoking remote method '[^']+': Error: /, '');
    }
    loading = false; $('#btnRefresh').disabled = false;
  }

  document.addEventListener('click', async (e) => {
    const choice = e.target.closest('[data-menu]');
    if (choice) { const mode = contextTarget?.kind; hideContext(); if (choice.dataset.menu === 'report') await window.paker.saveReport(); else { setPage('partitions'); $('#more').open = true; $(mode === 'disk' ? '#disk' : '#part').scrollIntoView({ block: 'nearest' }); } return; }
    if (!e.target.closest('#contextMenu')) hideContext();
    if (loading || !data) return;
    const t = e.target.closest('[data-d][data-s]');
    if (t) { disk = Number(t.dataset.d); seg = Number(t.dataset.s); show(); return; }
    const a = e.target.closest('[data-act]');
    if (a) {
      const kind = contextTarget?.kind || 'toolbar';
      const allowed = actionsFor(kind).find(x => x.id === a.dataset.act && !x.lock);
      hideContext();
      if (!allowed || a.disabled) return;
      if (allowed.id === 'sizecheck') { $('#more').open = true; $('#btnSize')?.scrollIntoView({ block: 'nearest' }); $('#btnSize')?.click(); }
      else if (allowed.id === 'tablecheck') await checkTable();
      else if (allowed.id === 'health') await checkHealth();
      else if (allowed.id === 'surface') openScan();
      else if (allowed.id === 'image') openImage();
      else if (allowed.id === 'partimage') openPartitionImage(kind);
      else if (allowed.id === 'restoreplan') openRestorePlan();
      else if (allowed.id === 'browse') await browseVolume();
      else openOp(allowed.id);
      return;
    }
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
  const diagnosticTarget = d => ({disk:d.number,serial:d.serial,uniqueId:d.uniqueId,size:d.size});
  const counterNames = {Temperature:['Temperatura',' °C'],TemperatureMax:['Temperatura maksymalna',' °C'],Wear:['Zużycie według sterownika','%'],PowerOnHours:['Czas pracy',' h'],ReadErrorsTotal:['Błędy odczytu (wszystkie)',''],ReadErrorsCorrected:['Błędy odczytu (skorygowane)',''],ReadErrorsUncorrected:['Błędy odczytu (nieskorygowane)',''],WriteErrorsTotal:['Błędy zapisu (wszystkie)',''],WriteErrorsCorrected:['Błędy zapisu (skorygowane)',''],WriteErrorsUncorrected:['Błędy zapisu (nieskorygowane)',''],StartStopCycleCount:['Cykle start/stop',''],LoadUnloadCycleCount:['Cykle parkowania głowicy',''],ReadLatencyMax:['Maks. opóźnienie odczytu',' ms'],WriteLatencyMax:['Maks. opóźnienie zapisu',' ms'],FlushLatencyMax:['Maks. opóźnienie opróżniania bufora',' ms']};
  async function checkHealth() {
    const d=data.disks[disk]; $('#healthTitle').textContent=`Dysk ${d.number}: ${d.model}`;
    $('#healthClose').disabled=true; $('#healthOut').textContent='Odczytuję liczniki…'; $('#healthDialog').showModal();
    try {
      const r=await window.paker.checkHealth(diagnosticTarget(d));
      if(!r.available) { $('#healthOut').textContent='Brak danych z kontrolera. '+(r.reason||''); return; }
      const rows=Object.entries(counterNames).map(([k,[label,unit]])=>[label,r.counters[k] == null ? '—' : r.counters[k]+unit]);
      $('#healthOut').innerHTML=kv(rows);
      if(['ReadErrorsUncorrected','WriteErrorsUncorrected'].some(k=>r.counters[k] && BigInt(r.counters[k])>0n)) {
        const note=document.createElement('p');note.className='hint';note.textContent='Sterownik zgłasza nieskorygowane błędy. Zabezpiecz dane przed dalszymi testami.';$('#healthOut').append(note);
      }
    } catch(e) { $('#healthOut').textContent=clean(e); }
    finally { $('#healthClose').disabled=false; }
  }
  $('#healthDialog').addEventListener('cancel',e=>{if($('#healthClose').disabled)e.preventDefault();});
  $('#healthClose').onclick=()=>$('#healthDialog').close();
  async function browseVolume() {
    const d=data.disks[disk],p=d.segments[seg];
    try { await window.paker.browseVolume({...diagnosticTarget(d),offset:p.offset,letter:p.letter}); }
    catch(e) { $('#status').hidden=false; $('#status').textContent=clean(e); }
  }
  let scanTarget=null,scanRunning=false;
  function openScan() {
    const d=data.disks[disk];scanTarget=diagnosticTarget(d);
    $('#scanTitle').textContent=`Dysk ${d.number}: ${d.model}`;
    $('#scanProgress').value=0;$('#scanStats').textContent='';$('#scanResult').textContent='';
    $('#scanStart').disabled=false;$('#scanClose').disabled=false;$('#scanCancel').hidden=true;
    for(const input of document.querySelectorAll('input[name=scanMode]')){input.disabled=false;input.checked=input.value==='quick';}
    $('#scanDialog').showModal();
  }
  function scanProgress(p) {
    if(!scanRunning) return;
    const percent=p.plannedBytes>0?Math.min(100,100*p.readBytes/p.plannedBytes):0;
    $('#scanProgress').value=percent;
    $('#scanStats').textContent=`Odczyt: ${fb(p.readBytes)} / ${fb(p.plannedBytes)} (${percent.toFixed(1)}%) · ${Math.round(p.elapsedMs/1000)} s`;
  }
  const scanStops = {completed:'Test zakończony. Wszystkie zaplanowane odczyty powiodły się.',cancelled:'Test przerwany na żądanie.', 'read-error':'Błąd odczytu. Test zatrzymano bez ponawiania.', 'identity-changed':'Po teście nie potwierdzono tożsamości dysku.'};
  async function runScan() {
    if(scanRunning||!scanTarget)return;
    scanRunning=true;$('#scanStart').disabled=true;$('#scanClose').disabled=true;$('#scanCancel').hidden=false;$('#scanCancel').disabled=false;
    for(const input of document.querySelectorAll('input[name=scanMode]'))input.disabled=true;
    const mode=$('input[name=scanMode]:checked').value;
    $('#scanResult').textContent='Trwa odczyt dysku…';
    try {
      const r=await window.paker.scanDisk({target:scanTarget,mode});scanProgress(r);
      const out=$('#scanResult');out.textContent=scanStops[r.status]||'Test zakończył się nieznanym stanem.';
      if(r.status==='read-error') { const line=document.createElement('p');line.className='hint';line.textContent=`Błąd w zakresie od bajtu ${r.failedOffset}, długość ${fb(r.failedLength)}. ${r.error||''}`;out.append(line); }
      if(r.status==='completed' && mode==='quick') {const line=document.createElement('p');line.className='note';line.textContent='Skan próbkowy nie obejmuje całego dysku.';out.append(line);}
      if(r.status==='completed' && mode==='full') {const line=document.createElement('p');line.className='note';line.textContent='Poprawny odczyt nie gwarantuje sprawności dysku ani integralności plików.';out.append(line);}
    } catch(e) { $('#scanResult').textContent=clean(e); }
    finally { scanRunning=false;$('#scanClose').disabled=false;$('#scanCancel').hidden=true; }
  }
  $('#scanStart').onclick=runScan;
  $('#scanCancel').onclick=async()=>{$('#scanCancel').disabled=true;$('#scanResult').textContent='Zatrzymywanie po bieżącym odczycie…';try{await window.paker.cancelScan();}catch(e){$('#scanResult').textContent=clean(e);}};
  $('#scanClose').onclick=()=>$('#scanDialog').close();
  $('#scanDialog').addEventListener('cancel',e=>{if(scanRunning)e.preventDefault();});
  window.paker.onScanProgress(scanProgress);
  let imageTarget=null,imageRunning=false;
  function openImage() {
    const d=data.disks[disk];imageTarget=diagnosticTarget(d);$('#imageTitle').textContent=`Dysk ${d.number}: ${d.model}`;
    $('#imageSize').textContent=`Rozmiar obrazu: ${fb(d.size)}`;$('#imageProgress').value=0;$('#imageStats').textContent='';$('#imageResult').textContent='';
    $('#imageStart').disabled=false;$('#imageClose').disabled=false;$('#imageCancel').hidden=true;$('#imageDialog').showModal();
  }
  function imageProgress(p) {
    if(!imageRunning||!p.size)return;
    const percent=Math.max(0,Math.min(100,50*(p.copied/p.size+p.verified/p.size)));
    $('#imageProgress').value=percent;
    const stage=p.phase==='verify'?'Weryfikacja SHA-256':'Kopiowanie sektorów';
    $('#imageStats').textContent=`${stage}: ${fb(p.phase==='verify'?p.verified:p.copied)} / ${fb(p.size)} (${percent.toFixed(1)}%)`;
  }
  function imageLine(value) {const p=document.createElement('p');p.textContent=value;$('#imageResult').append(p);}
  async function runImage() {
    if(imageRunning||!imageTarget)return;
    imageRunning=true;$('#imageStart').disabled=true;$('#imageClose').disabled=true;$('#imageCancel').hidden=false;$('#imageCancel').disabled=false;$('#imageResult').textContent='Wybierz plik docelowy…';
    try {
      const r=await window.paker.imageDisk(imageTarget);imageProgress(r);
      if(r.status==='completed') {$('#imageResult').textContent='Obraz zapisany i zweryfikowany.';imageLine(r.file);imageLine('SHA-256: '+r.sha256);if(r.manifest)imageLine(r.manifest);for(const w of r.warnings||[])imageLine(w);}
      else if(r.status==='no-file') $('#imageResult').textContent='Anulowano wybór pliku.';
      else {$('#imageResult').textContent=r.status==='cancelled'?'Tworzenie obrazu przerwane.':'Nie ukończono obrazu.';if(r.partial)imageLine('Niepełny plik: '+r.partial);if(r.error)imageLine(r.error);}
    } catch(e) {$('#imageResult').textContent=clean(e);}
    finally {imageRunning=false;$('#imageClose').disabled=false;$('#imageCancel').hidden=true;}
  }
  $('#imageStart').onclick=runImage;
  $('#imageCancel').onclick=async()=>{$('#imageCancel').disabled=true;try{await window.paker.cancelImage();}catch(e){$('#imageResult').textContent=clean(e);}};
  $('#imageClose').onclick=()=>$('#imageDialog').close();
  $('#imageDialog').addEventListener('cancel',e=>{if(imageRunning)e.preventDefault();});
  window.paker.onImageProgress(imageProgress);
  let partImageTarget=null,partImageParts=[],partImageRunning=false;
  const partChecks=()=>[...document.querySelectorAll('#partitionImageList input')];
  function selectedPartImages(){return partChecks().filter(c=>c.checked).map(c=>partImageParts[Number(c.value)]);}
  function updatePartImageSize(){
    const choices=selectedPartImages();
    $('#partitionImageSize').textContent='Rozmiar obrazu: '+fb(choices.reduce((sum,p)=>sum+p.size,0));
    $('#partitionImageStart').disabled=partImageRunning||!choices.length;
  }
  function openPartitionImage(kind){
    const d=data.disks[disk],selected=kind==='disk'?null:d.segments[seg];
    partImageTarget={...diagnosticTarget(d),sector:d.sector,style:d.style};
    partImageParts=d.segments.filter(p=>!p.free&&!p.pending);
    $('#partitionImageTitle').textContent=`Dysk ${d.number}: ${d.model}`;
    $('#partitionImageList').innerHTML=partImageParts.map((p,i)=>{
      const free=p.volume?.free,used=Number.isSafeInteger(free)&&Number.isSafeInteger(p.volume?.size)&&free>=0&&free<=p.volume.size?p.volume.size-free:null;
      return `<tr><td><label><input type="checkbox" value="${i}" ${p===selected?'checked':''}>${esc(name(p))}</label></td><td>${esc(fsName(p))}</td><td>${fb(p.size)}</td><td>${fb(used)}</td><td>${fb(free)}</td><td>${p.offset/d.sector}–${(p.offset+p.size)/d.sector-1}</td></tr>`;
    }).join('');
    for(const input of partChecks())input.onchange=updatePartImageSize;
    $('#partitionImageProgress').value=0;$('#partitionImageStats').textContent='';$('#partitionImageResult').textContent='';
    $('#partitionImageClose').disabled=false;$('#partitionImageCancel').hidden=true;updatePartImageSize();$('#partitionImageDialog').showModal();
  }
  function partImageProgress(p){
    if(!partImageRunning||!p.size)return;
    const percent=Math.max(0,Math.min(100,50*(p.copied/p.size+p.verified/p.size)));
    $('#partitionImageProgress').value=percent;
    $('#partitionImageStats').textContent=`${p.phase==='verify'?'Weryfikacja SHA-256':'Kopiowanie sektorów'}: ${fb(p.phase==='verify'?p.verified:p.copied)} / ${fb(p.size)} (${percent.toFixed(1)}%)`;
  }
  function partImageLine(value){const p=document.createElement('p');p.textContent=value;$('#partitionImageResult').append(p);}
  async function runPartitionImage(){
    const choices=selectedPartImages();if(partImageRunning||!partImageTarget||!choices.length)return;
    partImageRunning=true;$('#partitionImageStart').disabled=true;$('#partitionImageClose').disabled=true;$('#partitionImageCancel').hidden=false;$('#partitionImageCancel').disabled=false;
    for(const c of partChecks())c.disabled=true;
    $('#partitionImageResult').textContent='';
    try{
      const selection=choices.map(({number,offset,size,guid,gptType,mbrType})=>({number,offset,size,guid,gptType,mbrType}));
      const r=await window.paker.imagePartitions({target:partImageTarget,selection});partImageProgress(r);
      $('#partitionImageResult').textContent=r.status==='completed'?'Wszystkie wybrane obrazy zapisane i zweryfikowane.':r.status==='no-file'?'Anulowano wybór pliku.':r.status==='cancelled'?'Tworzenie obrazu przerwane.':'Nie ukończono wszystkich obrazów.';
      if(r.folder)partImageLine(r.folder);
      for(const item of r.results||[]){
        if(item.file)partImageLine(item.file);
        if(item.sha256)partImageLine('SHA-256: '+item.sha256);
        if(item.manifest)partImageLine(item.manifest);
        if(item.partial)partImageLine('Niepełny plik: '+item.partial);
        for(const w of item.warnings||[])partImageLine(w);
      }
      if(r.failedPartition)partImageLine('Partycja '+r.failedPartition);
      if(r.pending?.length)partImageLine('Nie rozpoczęto: '+r.pending.join(', '));
      if(r.error)partImageLine(r.error);
    }catch(e){$('#partitionImageResult').textContent=clean(e);}
    finally{partImageRunning=false;$('#partitionImageClose').disabled=false;$('#partitionImageCancel').hidden=true;}
  }
  $('#partitionImageStart').onclick=runPartitionImage;
  $('#partitionImageClose').onclick=()=>$('#partitionImageDialog').close();
  $('#partitionImageCancel').onclick=async()=>{$('#partitionImageCancel').disabled=true;try{await window.paker.cancelImage();}catch(e){partImageLine(clean(e));}};
  $('#partitionImageDialog').addEventListener('cancel',e=>{if(partImageRunning)e.preventDefault();});
  window.paker.onImageProgress(partImageProgress);

  let readerRunning=false,readerHexRunning=false,readerSize=0;
  const HASH_RESULTS={match:'SHA-256 zgodna z raportem.',mismatch:'NIEZGODNA suma SHA-256 – nie przywracaj tego obrazu.', 'no-reference':'Obliczono SHA-256, ale brak raportu do porównania.', 'invalid-report':'Raport SHA-256 jest nieprawidłowy lub zmienił się.', 'not-checked':'Nie obliczono SHA-256.'};
  function readerReset(){readerSize=0;$('#readerDetails').hidden=true;$('#readerProgress').value=0;$('#readerStatus').textContent='';$('#readerStatus').removeAttribute('data-state');$('#readerHexError').textContent='';$('#readerHex').textContent='';$('#readerHexDetails').open=false;$('#readerOffset').value='0';}
  $('#btnImageReader').onclick=()=>{if(loading||adding)return;readerReset();$('#readerSector').value='auto';$('#readerVerify').checked=true;$('#readerDialog').showModal();};
  function verifyProgress(p){if(!readerRunning||!p.size)return;const percent=p.readBytes/p.size*100;$('#readerProgress').value=percent;$('#readerStatus').textContent=`Weryfikacja SHA-256: ${fb(p.readBytes)} / ${fb(p.size)} (${percent.toFixed(1)}%)`;}
  window.paker.onVerifyProgress(verifyProgress);
  async function runReader(){
    if(readerRunning||readerHexRunning)return;readerReset();readerRunning=true;
    for(const id of ['readerStart','readerClose','readerSector','readerVerify'])$('#'+id).disabled=true;
    $('#readerCancel').hidden=false;$('#readerCancel').disabled=false;$('#readerStatus').textContent='Wybierz obraz .img';
    try{
      const choice=$('#readerSector').value;const r=await window.paker.inspectImage({sectorChoice:choice==='auto'?'auto':Number(choice),verify:$('#readerVerify').checked});
      if(r.status!=='completed'){$('#readerStatus').textContent=r.status==='cancelled'?'Weryfikacja przerwana.':'Anulowano wybór pliku.';return;}
      readerSize=r.size;$('#readerDetails').hidden=false;$('#readerProgress').value=r.sha256?100:0;
      $('#readerStatus').dataset.state=r.hashStatus;$('#readerStatus').textContent=HASH_RESULTS[r.hashStatus]||'Nie obliczono SHA-256.';
      const sources={report:'Z raportu',assumed:'Założono 512 B (możesz wybrać 4096 B)',manual:'Wybrano ręcznie'};
      $('#readerInfo').innerHTML=kv([['Plik',r.file],['Rozmiar',fb(r.size)],['Sektor logiczny',r.sector+' B'],['Źródło geometrii',sources[r.sectorSource]],['Tablica partycji',r.layout?.style||'Nierozpoznana'],['SHA-256',r.sha256],['SHA-256 z raportu',r.expectedHash||'—']]);
      $('#readerLayoutError').hidden=!r.layoutError&&!r.geometryConflict;
      $('#readerLayoutError').textContent=[r.geometryConflict?'Wybrany sektor różni się od sektora z raportu.':null,r.layoutError].filter(Boolean).join(' ');
      $('#readerTableWrap').hidden=!r.layout;
      if(r.layout)$('#readerTable').innerHTML='<thead><tr><th>Partycja</th><th>Typ</th><th>LBA</th><th>Offset (bajty)</th><th>Rozmiar</th></tr></thead><tbody>'+r.layout.parts.map((p,i)=>`<tr><td>${i+1}${p.logical?' (logiczna)':''}</td><td>${esc(p.type)}</td><td>${p.lba}</td><td>${p.offset}</td><td>${fb(p.size)}</td></tr>`).join('')+'</tbody>';
      $('#readerOffset').max=String(r.size-1);$('#readerHex').textContent=r.hex;$('#readerHexRead').disabled=false;
    }catch(e){$('#readerStatus').textContent=clean(e);}
    finally{readerRunning=false;for(const id of ['readerStart','readerClose','readerSector','readerVerify'])$('#'+id).disabled=false;$('#readerCancel').hidden=true;}
  }
  $('#readerStart').onclick=runReader;
  $('#readerCancel').onclick=async()=>{$('#readerCancel').disabled=true;try{await window.paker.cancelInspect();}catch(e){$('#readerStatus').textContent=clean(e);}};
  $('#readerHexRead').onclick=async()=>{
    const raw=$('#readerOffset').value,offset=Number(raw);if(!raw||!Number.isSafeInteger(offset)||offset<0||offset>=readerSize){$('#readerHexError').textContent='Offset poza obrazem.';return;}
    readerHexRunning=true;$('#readerHexRead').disabled=true;$('#readerClose').disabled=true;$('#readerStart').disabled=true;$('#readerHexError').textContent='';
    try{const r=await window.paker.imageHex(offset);$('#readerHex').textContent=r.hex;}catch(e){$('#readerHex').textContent='';$('#readerHexError').textContent=clean(e);}
    finally{readerHexRunning=false;$('#readerHexRead').disabled=false;$('#readerClose').disabled=false;$('#readerStart').disabled=false;}
  };
  $('#readerClose').onclick=()=>$('#readerDialog').close();
  $('#readerDialog').addEventListener('cancel',e=>{if(readerRunning||readerHexRunning)e.preventDefault();});
  $('#readerDialog').addEventListener('close',()=>{readerReset();void window.paker.closeInspect().catch(()=>{});});
  let vhdRunning=false,vhdScope='disk';
  function openVhd(scope){
    if(loading||adding||vhdRunning)return;vhdScope=scope;const p=scope==='partition';
    $('#vhdTitle').textContent=p?'Przywróć .pimg do nowego dysku danych VHD':'Przywróć obraz do nowego dysku VHD';
    $('#vhdIntro').textContent=p?'Tylko zwykła partycja MBR/GPT (NTFS), sektor 512 B, prawidłowy raport SHA-256. Powstaje nowy VHD z jedną partycją i nowymi identyfikatorami.':'Utwórz wirtualny dysk VHD z obrazu RAW i prawidłowego raportu SHA-256 Paker. Dane zostaną ponownie odczytane i zweryfikowane przed udostępnieniem pliku.';
    $('#vhdHint').textContent=p?'Bez montowania, nadpisywania, rozruchu i odszyfrowywania. Odłącz oryginalny dysk i dołącz nowy VHD tylko do odczytu.':'Program nie montuje VHD i niczego nie nadpisuje. VHD zawiera identyfikatory źródłowych partycji; dołączaj go tylko do odczytu, najlepiej po odłączeniu oryginalnego dysku. Nie jest to migracja działającego Windows.';
    $('#vhdStart').textContent=p?'Wybierz .pimg i utwórz VHD':'Wybierz RAW i utwórz VHD';
    $('#vhdProgress').value=0;$('#vhdResult').textContent='';$('#vhdStats').textContent='';$('#vhdDialog').showModal();
  }
  $('#btnVhd').onclick=()=>openVhd('disk');$('#btnPimgVhd').onclick=()=>openVhd('partition');
  function vhdProgress(p){if(!vhdRunning||!p.size)return;const percent=(p.copied+p.verified)/(2*p.size)*100;$('#vhdProgress').value=percent;const stage=p.phase==='verify'?'Weryfikacja SHA-256':'Kopiowanie sektorów';const done=p.phase==='verify'?p.verified:p.copied;$('#vhdStats').textContent=`${stage}: ${fb(done)} / ${fb(p.size)} (${(done/p.size*100).toFixed(1)}%)`;}
  window.paker.onVhdProgress(vhdProgress);
  const vhdLine=value=>{const p=document.createElement('p');p.textContent=value;$('#vhdResult').append(p);};
  $('#vhdStart').onclick=async()=>{
    if(vhdRunning)return;vhdRunning=true;$('#vhdStart').disabled=true;$('#vhdClose').disabled=true;$('#vhdCancel').hidden=false;$('#vhdCancel').disabled=false;$('#vhdProgress').value=0;$('#vhdResult').textContent=vhdScope==='partition'?'Wybierz obraz .pimg':'Wybierz obraz .img';$('#vhdStats').textContent='';
    try{const r=await window.paker.convertVhd(vhdScope);vhdProgress(r);
      if(r.status==='completed'){$('#vhdResult').textContent='Dysk VHD utworzony i zweryfikowany.';vhdLine(r.file);vhdLine('SHA-256 danych: '+r.payloadSha256);vhdLine('SHA-256 pliku VHD: '+r.sha256);if(r.manifest)vhdLine(r.manifest);for(const w of r.warnings||[])vhdLine(w);}
      else if(r.status==='no-file')$('#vhdResult').textContent='Anulowano wybór pliku.';
      else{$('#vhdResult').textContent=r.status==='cancelled'?'Tworzenie VHD przerwane.':'Nie ukończono VHD.';if(r.partial)vhdLine('Niepełny plik: '+r.partial);if(r.uncertainFile)vhdLine('Nie używaj pliku bez ponownej weryfikacji: '+r.uncertainFile);if(r.error)vhdLine(r.error);}
    }catch(e){$('#vhdResult').textContent=clean(e);}
    finally{vhdRunning=false;$('#vhdStart').disabled=false;$('#vhdClose').disabled=false;$('#vhdCancel').hidden=true;}
  };
  $('#vhdCancel').onclick=async()=>{$('#vhdCancel').disabled=true;try{await window.paker.cancelVhd();}catch(e){$('#vhdResult').textContent=clean(e);}};
  $('#vhdClose').onclick=()=>$('#vhdDialog').close();$('#vhdDialog').addEventListener('cancel',e=>{if(vhdRunning)e.preventDefault();});
  let planTarget=null,planRunning=false;
  const PLAN_REASONS={SYSTEM:'Dysk systemowy jest chroniony.',ONLINE:'Dysk docelowy nie jest offline.',READONLY:'Dysk docelowy jest tylko do odczytu.',NOT_RAW:'Dysk docelowy nie jest RAW bez partycji.',GEOMETRY:'Nieobsługiwana geometria dysku.',SIZE:'Rozmiar obrazu i dysku jest różny.',SECTOR:'Rozmiar sektora obrazu i dysku nie jest zgodny z raportem.',HASH_MISMATCH:'NIEZGODNA suma SHA-256 – nie przywracaj tego obrazu.',HASH_UNVERIFIED:'Nie potwierdzono sumy SHA-256 obrazu.',TABLE:'Nie potwierdzono podstawowej tablicy partycji obrazu.',NO_IMAGE:'Nie sprawdzono obrazu.',NATIVE_UNAVAILABLE:'Brak potwierdzenia z uchwytu urządzenia.',NATIVE_MISMATCH:'Uchwyt urządzenia nie zgadza się z informacjami Windows.',IDENTITY:'Nie potwierdzono tożsamości sprzętowej (numer seryjny i GUID urządzenia).'};
  function openRestorePlan(){const d=data.disks[disk];planTarget=diagnosticTarget(d);$('#restorePlanTitle').textContent=`Dysk ${d.number}: ${d.model}`;$('#restorePlanProgress').value=0;$('#restorePlanStatus').textContent='';$('#restorePlanStatus').removeAttribute('data-state');$('#restorePlanInfo').textContent='';$('#restorePlanReasons').textContent='';$('#restorePlanDialog').showModal();}
  window.paker.onRestorePlanProgress(p=>{if(!planRunning||!p.size)return;const percent=p.readBytes/p.size*100;$('#restorePlanProgress').value=percent;$('#restorePlanStatus').textContent=`Weryfikacja SHA-256: ${fb(p.readBytes)} / ${fb(p.size)} (${percent.toFixed(1)}%)`;});
  $('#restorePlanStart').onclick=async()=>{
    if(planRunning||!planTarget)return;planRunning=true;$('#restorePlanStart').disabled=true;$('#restorePlanClose').disabled=true;$('#restorePlanCancel').hidden=false;$('#restorePlanCancel').disabled=false;$('#restorePlanProgress').value=0;$('#restorePlanStatus').removeAttribute('data-state');$('#restorePlanStatus').textContent='Wybierz obraz .img';$('#restorePlanInfo').textContent='';$('#restorePlanReasons').textContent='';
    try{const r=await window.paker.inspectRestorePlan(planTarget);
      if(r.status==='cancelled'||r.status==='no-file'){$('#restorePlanStatus').textContent=r.status==='cancelled'?'Weryfikacja przerwana.':'Anulowano wybór pliku.';return;}
      $('#restorePlanStatus').dataset.state=r.status;$('#restorePlanStatus').textContent=r.status==='checked'?'Kontrole wstępne zaliczone. Zapis nie jest dostępny.':'Plan zablokowany. Zapis nie jest dostępny.';
      if(r.source?.sha256)$('#restorePlanProgress').value=100;
      $('#restorePlanInfo').innerHTML=kv([['Dysk docelowy',`${r.disk.number}: ${r.disk.model}`],['Numer seryjny',r.disk.serial||'—'],['Pojemność dysku',fb(r.disk.size)],['Sektor logiczny',r.disk.sector+' B'],['Tablica partycji',r.disk.style],['Plik',r.source?.file],['Rozmiar obrazu',r.source?fb(r.source.size):null],['SHA-256',r.source?.sha256],['Uchwyt urządzenia',r.native?`${r.native.number} / ${fb(r.native.size)} / ${r.native.sector} B`:null],['GUID urządzenia',r.native?.deviceGuid||'—']]);
      for(const reason of r.reasons||[]){const li=document.createElement('li');li.textContent=PLAN_REASONS[reason]||reason;$('#restorePlanReasons').append(li);}if(r.probeError){const li=document.createElement('li');li.textContent=r.probeError;$('#restorePlanReasons').append(li);}
    }catch(e){$('#restorePlanStatus').textContent=clean(e);$('#restorePlanStatus').dataset.state='blocked';}
    finally{planRunning=false;$('#restorePlanStart').disabled=false;$('#restorePlanClose').disabled=false;$('#restorePlanCancel').hidden=true;}
  };
  $('#restorePlanCancel').onclick=async()=>{$('#restorePlanCancel').disabled=true;try{await window.paker.cancelRestorePlan();}catch(e){$('#restorePlanStatus').textContent=clean(e);}};
  $('#restorePlanClose').onclick=()=>$('#restorePlanDialog').close();$('#restorePlanDialog').addEventListener('cancel',e=>{if(planRunning)e.preventDefault();});
  async function checkTable() {
    const d = data.disks[disk];
    $('#checkClose').disabled = true;
    $('#checkTitle').textContent = `Dysk ${d.number}: ${d.style}`;
    $('#checkOut').textContent = 'Odczytuję tablicę partycji…'; $('#checkDialog').showModal();
    try { const r = await window.paker.checkTable({ disk: d.number, serial: d.serial, uniqueId: d.uniqueId, size: d.size }); $('#checkOut').textContent = r.message; }
    catch (e) { $('#checkOut').textContent = clean(e); }
    finally { $('#checkClose').disabled = false; }
  }
  $('#checkDialog').addEventListener('cancel', e => { if ($('#checkClose').disabled) e.preventDefault(); });
  $('#checkClose').onclick = () => $('#checkDialog').close();
  $('#opd').addEventListener('close', () => { checking++; act = null; resizeEditor = null; });
  $('#opd').addEventListener('cancel', e => { if (adding) e.preventDefault(); });
  $('#btnRefresh').onclick = () => { if (!data?.ops.length || window.confirm('Odświeżenie wyczyści oczekujące operacje. Kontynuować?')) load(); };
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
  $('#btnFeedback').onclick = async () => { $('#fbImg').src = await window.paker.feedbackShot(); $('#fbSend').disabled = !$('#fbText').value.trim(); $('#fb').showModal(); };
  $('#fbText').oninput = () => { $('#fbSend').disabled = !$('#fbText').value.trim(); };
  $('#fbCancel').onclick = () => $('#fb').close();
  $('#fbSend').onclick = async () => { await window.paker.feedbackSend({ kind: $('#fbKind').value, text: $('#fbText').value, withShot: $('#fbShot').checked, withInfo: $('#fbInfo').checked }); $('#fb').close(); };
  load();
})();

