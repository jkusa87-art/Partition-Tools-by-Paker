'use strict';
/* Kopia dysku i partycji: mapa z zaznaczaniem, zwykła kopia i ratowanie uszkodzonego dysku. */
window.PakerCopy = { mount({ getData, getDisk, isLoading, target, fb, esc, clean, name, fsName }) {
  const $ = (s) => document.querySelector(s), T = (...a) => window.T(...a);
  let all = true, picked = new Set(), key = '', running = false, mode = 'normal', began = 0, base = 0, phase = '';
  const disk = () => getData()?.disks[getDisk()];
  const parts = () => (disk()?.segments || []).filter((s) => !s.free && !s.pending);
  const chosen = () => parts().filter((p) => picked.has(p.offset));
  function lock() {
    const data = getData(), d = disk();
    if (!data || isLoading() || !d) return 'Odczytuję dyski…';
    if (data.stale) return 'Odśwież listę dysków.';
    if (data.ops.length) return 'Najpierw zastosuj lub wyczyść pozostałe.';
    if (data.errors?.length) return 'Odczyt dysków jest niekompletny. Odśwież listę.';
    if (!d.uniqueId && !d.serial) return 'Brak jednoznacznego identyfikatora dysku.';
    if (data.demo) return 'Tryb demo: brak prawdziwego dysku.';
    if (![512, 4096].includes(d.sector)) return 'Nieobsługiwana geometria dysku.';
    return null;
  }
  function sum() {
    const d = disk(); if (!d) return;
    const why = lock(), size = all ? d.size : chosen().reduce((s, p) => s + p.size, 0);
    $('#copySum').textContent = why || (size ? T('Do skopiowania: {0}', fb(size)) : 'Zaznacz, co skopiować.');
    $('#copyStart').disabled = running || !!why || !size; $('#copyResume').disabled = running || !!getData()?.ops.length;
  }
  function render() {
    const d = disk(); if (!d) return;
    const now = [d.number, d.uniqueId, d.serial].join('|');
    if (now !== key) { key = now; all = true; picked = new Set(); if (!running) $('#copyOut').textContent = ''; }
    const list = parts(); picked = new Set([...picked].filter((o) => list.some((p) => p.offset === o)));
    $('#copyAll').checked = all; $('#copyAll').disabled = running;
    $('#copyDisk').textContent = `${d.model} · ${fb(d.size)}`;
    $('#copyMap').innerHTML = d.segments.map((s, i) => s.free || s.pending
      ? `<div class="cseg free" data-i="${i}"><span>${esc(name(s))}</span><small>${fb(s.size)}</small></div>`
      : `<label class="cseg k-${s.kind}${all || picked.has(s.offset) ? ' on' : ''}" data-i="${i}" title="${esc(name(s))} · ${fb(s.size)}"><i></i><span><input type="checkbox" value="${s.offset}" ${all || picked.has(s.offset) ? 'checked' : ''} ${running ? 'disabled' : ''}> <b>${esc(name(s))}</b></span><small>${fb(s.size)}</small><small>${esc(fsName(s))}</small></label>`).join('');
    for (const el of document.querySelectorAll('#copyMap .cseg')) {
      const s = d.segments[el.dataset.i]; el.style.flexGrow = Math.max(.02, s.size / d.size);
      const used = s.volume?.size ? (s.volume.size - s.volume.free) / s.volume.size : 0; const bar = el.querySelector('i'); if (bar) bar.style.width = Math.round(used * 100) + '%';
    }
    for (const box of document.querySelectorAll('#copyMap input')) box.onchange = () => {
      const o = Number(box.value);
      if (all) { all = false; picked = new Set([o]); } // z całego dysku na jedną partycję: zostaje ta kliknięta
      else if (box.checked) picked.add(o); else picked.delete(o);
      render(); [...document.querySelectorAll('#copyMap input')].find((x) => Number(x.value) === o)?.focus();
    };
    sum();
  }
  function setMode(m) {
    mode = m; for (const r of document.querySelectorAll('[name="copyMode"]')) r.checked = r.value === m;
    $('#copyNormal').hidden = m !== 'normal'; $('#copyRescue').hidden = $('#copyResume').hidden = m !== 'rescue';
  }
  const options = () => ({ back: !!$('#rBack').value, skip: Number($('#rSkip').value), slow: Number($('#rSlow').value), retries: Number($('#rRetries').value), mark: !!$('#rMark').value, refine: $('#rRefine').checked });
  const time = (s) => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h ? `${h} h ${m} min` : m ? `${m} min ${s % 60} s` : `${s} s`; };
  const PHASES = { prepare: 'Przygotowuję migawkę Windows…', copy: 'Kopiowanie', rest: 'Wracam do pominiętych miejsc', refine: 'Czytam uszkodzone miejsca małymi porcjami', retry: 'Ponowne próby', fill: 'Zapisuję wynik', verify: 'Sprawdzam zapisaną kopię' };
  function draw(map) {
    const c = $('#copyCells'), x = c.getContext('2d'), css = getComputedStyle($('#copy')), rows = 4, cols = map.length / rows, w = c.width / cols, h = c.height / rows;
    const col = [css.getPropertyValue('--c-todo'), css.getPropertyValue('--c-ok'), css.getPropertyValue('--c-bad')];
    x.clearRect(0, 0, c.width, c.height);
    for (let i = 0; i < map.length; i++) { x.fillStyle = col[map[i]]; x.fillRect((i % cols) * w + .4, Math.floor(i / cols) * h + 1, w - .8, h - 2); }
  }
  function progress(p) {
    if (!running) return;
    const rescue = p.map != null, done = rescue ? p.copied + (p.phase === 'verify' ? p.bad || 0 : p.bad || 0) : p.copied || 0, ver = p.verified || 0;
    if (p.phase + '|' + p.index !== phase) { phase = p.phase + '|' + p.index; began = performance.now(); base = p.phase === 'verify' ? ver : p.copied || 0; }
    $('#copyBar').value = Math.min(100, 50 * (done + ver) / p.size);
    if (rescue) { $('#copyCells').hidden = $('#copyLegend').hidden = false; draw(p.map); }
    const t = (performance.now() - began) / 1000, at = p.phase === 'verify' ? ver : p.copied || 0, speed = t > 2 ? (at - base) / t : 0, left = p.phase === 'verify' ? p.size - ver : rescue ? p.left : p.size - done;
    const bits = [T(PHASES[p.phase] || 'Kopiowanie')];
    if (p.total > 1) bits.unshift(T('Partycja {0} z {1}', p.index, p.total));
    if (p.phase !== 'prepare') bits.push(`${fb(at)} / ${fb(p.size)}`);
    if (speed > 0) { bits.push(`${fb(speed)}/s`); if (left > 0) bits.push(T('zostało około {0}', time(left / speed))); }
    if (rescue && p.bad) bits.push(T('nieodczytane: {0}', fb(p.bad)));
    $('#copyStats').textContent = bits.join(' · ');
  }
  function line(text, cls) { const p = document.createElement('p'); p.textContent = text; if (cls) p.className = cls; $('#copyOut').append(p); return p; }
  function button(text, fn) { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.onclick = fn; $('#copyOut').append(b); }
  function result(r) {
    $('#copyOut').textContent = '';
    if (r.status === 'no-file') return;
    const bad = (r.results || []).reduce((s, x) => s + (x.bad || 0), 0);
    if (r.status === 'completed') line(bad ? T('Kopia gotowa. Nie udało się odczytać: {0}.', fb(bad)) : T('Kopia gotowa i sprawdzona.'), bad ? 'warn' : 'good');
    else line(r.status === 'cancelled' ? 'Kopiowanie zatrzymane.' : 'Nie udało się dokończyć kopii.', 'warn');
    if (r.error) line(r.error);
    for (const x of r.results || []) if (x.status === 'completed' && x.file) line(x.file, 'path');
    if (r.mode === 'rescue' && r.status !== 'completed') line('To, co już odczytano, jest zapisane. Kliknij „Wznów przerwaną kopię…” i wskaż plik .map obok kopii.');
    if (r.mode === 'normal' && r.status !== 'completed' && r.results?.some((x) => x.partial)) line('Obok został niepełny plik .partial. Możesz go usunąć.');
    for (const w of r.warnings || []) line(w, 'note');
    if (r.readError) { line('Dysk zgłosił błąd odczytu. Zwykła kopia wymaga sprawnego dysku.'); button('Przejdź do ratowania uszkodzonego dysku', () => { setMode('rescue'); $('#copyOut').textContent = ''; }); }
    if (r.results?.some((x) => x.file)) button('Pokaż w folderze', () => window.paker.copyShow());
  }
  async function run(fn) {
    if (running) return; running = true; phase = ''; render();
    $('#copyOut').textContent = ''; $('#copyBar').value = 0; $('#copyStats').textContent = 'Wybierz, gdzie zapisać kopię…'; $('#copyCells').hidden = $('#copyLegend').hidden = true; $('#copyRun').hidden = false; $('#copyCancel').disabled = false;  $('#copyRun').scrollIntoView({ block: 'nearest' });
    for (const el of document.querySelectorAll('#copy .copy-modes input, #copyRescue select, #copyRescue input, #copyShadow')) el.disabled = true;
    try { result(await fn()); } catch (e) { $('#copyOut').textContent = ''; line(clean(e), 'warn'); }
    finally { running = false; $('#copyRun').hidden = true; for (const el of document.querySelectorAll('#copy .copy-modes input, #copyRescue select, #copyRescue input, #copyShadow')) el.disabled = false; render(); }
  }
  $('#copyAll').onchange = () => { all = $('#copyAll').checked; if (!all) picked = new Set(); render(); };
  for (const r of document.querySelectorAll('[name="copyMode"]')) r.onchange = () => setMode(r.value);
  $('#copyStart').onclick = () => {
    if (lock()) return;
    const d = disk(), job = { scope: all ? 'disk' : 'partitions', mode, shadow: $('#copyShadow').checked, options: options() };
    if (!all) job.selection = chosen().map((p) => ({ number: p.number, offset: p.offset, size: p.size, guid: p.guid, gptType: p.gptType, mbrType: p.mbrType }));
    run(() => window.paker.copyStart({ target: target(d), job }));
  };
  $('#copyResume').onclick = () => run(() => window.paker.copyResume(options()));
  $('#copyCancel').onclick = async () => { $('#copyCancel').disabled = true; $('#copyStats').textContent = 'Kończę bieżący odczyt…'; await window.paker.cancelImage(); };
  window.paker.onCopyProgress(progress); setMode('normal');
  return { render, open(scope, s) { if (running) return; render(); all = scope === 'disk'; picked = new Set(!all && s && !s.free ? [s.offset] : []); render(); } };
} };
