'use strict';
/* Przywracanie kopii: wybór pliku, wybór dysku lub partycji, potwierdzenie i postęp. */
window.PakerRestore = { mount({ getData, fb, esc, clean, reload }) {
  const $ = (s) => document.querySelector(s), T = (...a) => window.T(...a);
  let state = null, running = false, wanted = null, began = 0, phase = '';
  const PHASES = { hash: 'Czytam kopię…', source: 'Sprawdzam kopię przed zapisem', write: 'Zapisuję na dysku', verify: 'Sprawdzam zapisany dysk' };
  const chosen = () => { const i = $('#rsTarget').value; return state && i !== '' ? state.targets[Number(i)] : null; };
  const word = () => 'TAK';
  function lock(on) { running = on; for (const s of ['#rsPick', '#rsTarget', '#rsConfirm', '#rsClose']) $(s).disabled = on; $('#rsRun').hidden = $('#rsCancel').hidden = !on; $('#rsCancel').disabled = false; ready(); }
  function ready() { $('#rsStart').disabled = running || !chosen() || $('#rsConfirm').value.trim().toUpperCase() !== word().toUpperCase(); }
  function say(text, cls, more = []) { const o = $('#rsOut'); o.textContent = ''; for (const [t, c] of [[text, cls], ...more.map((x) => [x, ''])]) if (t) { const p = document.createElement('p'); p.textContent = t; if (c) p.className = c; o.append(p); } }
  const nameOf = (t) => t.offset == null ? `${T('Dysk {0}', t.disk)} · ${t.model} · ${fb(t.size)}` : `${T('Dysk {0}', t.disk)} · ${t.letter ? t.letter + ': ' : ''}${t.label || T('Partycja {0}', t.number)} · ${fb(t.partSize)}`;
  function warn() {
    const t = chosen(); $('#rsDanger').hidden = $('#rsAsk').hidden = !t; if (!t) return ready();
    $('#rsWhat').textContent = T('Wszystko na: {0} zostanie skasowane.', nameOf(t)) + (t.letters.length && t.offset == null ? '\n' + T('Znikną dyski: {0}', t.letters.map((l) => l + ':').join(', ')) : '') + (t.used > 0 ? '\n' + T('Jest tam teraz {0} danych.', fb(t.used)) : '');
    ready();
  }
  function show(r) {
    state = r; const i = r.info;
    $('#rsInfo').innerHTML = [['Plik', i.file], ['Rodzaj kopii', T(i.kind === 'disk' ? 'Cały dysk' : 'Jedna partycja')], ['Rozmiar', fb(i.size)], ['Skopiowano z', i.model], ['Data', i.createdAt ? new Date(i.createdAt).toLocaleString(window.PakerI18n.lang, { dateStyle: 'medium', timeStyle: 'short' }) : '']].filter((x) => x[1]).map(([k, v]) => `<div class="kv"><span>${esc(k)}</span><b data-notr>${esc(v)}</b></div>`).join('');
    const notes = []; if (!i.reported) notes.push('Ta kopia nie ma raportu Paker. Sprawdzę tylko, czy zapis zgadza się z plikiem.'); if (i.unread) notes.push(T('W tej kopii brakuje {0}, których nie dało się odczytać z uszkodzonego dysku.', fb(i.unread)));
    $('#rsNotes').innerHTML = notes.map((n) => `<div class="hint">${esc(T(n))}</div>`).join('');
    $('#rsTarget').innerHTML = `<option value="">${esc(T('wybierz…'))}</option>` + r.targets.map((t, n) => `<option value="${n}" ${t.reason ? 'disabled' : ''}>${esc(nameOf(t))}${t.reason ? ' – ' + esc(T(t.reason)) : ''}</option>`).join('');
    const free = r.targets.map((t, n) => [t, n]).filter(([t]) => !t.reason), same = free.find(([t]) => wanted != null && t.disk === wanted);
    if (same && i.kind === 'disk') $('#rsTarget').value = String(same[1]);
    $('#rsWhere').hidden = false; $('#rsNone').hidden = !!free.length; $('#rsConfirm').value = ''; warn();
  }
  function progress(p) {
    if (!running) return; const at = p.phase === 'hash' ? p.done : p.phase === 'source' ? p.prechecked : p.phase === 'write' ? p.written : p.verified;
    if (p.phase !== phase) { phase = p.phase; began = performance.now(); }
    const step = { source: 0, write: 1, verify: 2 }[p.phase]; $('#rsBar').value = step == null ? 100 * at / p.size : (step + at / p.size) * 100 / 3;
    const t = (performance.now() - began) / 1000, speed = t > 2 ? at / t : 0, left = speed ? Math.round((p.size - at) / speed) : 0;
    $('#rsStats').textContent = [T(PHASES[p.phase] || 'Kopiowanie'), `${fb(at)} / ${fb(p.size)}`, speed ? `${fb(speed)}/s` : '', left ? T('zostało około {0}', left > 90 ? Math.round(left / 60) + ' min' : left + ' s') : ''].filter(Boolean).join(' · ');
  }
  $('#rsPick').onclick = async () => {
    state = null; $('#rsInfo').textContent = $('#rsNotes').textContent = $('#rsStats').textContent = ''; $('#rsWhere').hidden = $('#rsDanger').hidden = $('#rsAsk').hidden = true; say(''); $('#rsBar').value = 0; phase = ''; lock(true);
    try { const r = await window.paker.restorePick(); if (r.status === 'ready') show(r); } catch (e) { say(clean(e), 'warn'); } finally { lock(false); }
  };
  $('#rsTarget').onchange = () => { $('#rsConfirm').value = ''; warn(); }; $('#rsConfirm').oninput = ready;
  $('#rsStart').onclick = async () => {
    const t = chosen(); if (!t || $('#rsStart').disabled) return; say(''); $('#rsStats').textContent = ''; $('#rsBar').value = 0; phase = ''; lock(true); let changed = false;
    try {
      const r = await window.paker.restoreStart({ disk: t.disk, serial: t.serial, uniqueId: t.uniqueId, size: t.size, offset: t.offset, partSize: t.partSize }); changed = !!r.writeAttempted;
      if (r.status === 'completed') say(T('Kopia przywrócona i sprawdzona.'), 'good', r.warnings.map((w) => T(w)));
      else if (r.status === 'uncertain') say(T('Przywracanie nie zostało dokończone. Na wybranym miejscu nie ma teraz ani starych, ani pełnych nowych danych. Przywróć kopię jeszcze raz.'), 'warn', [r.error, ...(r.warnings || [])].map((w) => w && T(w)));
      else say(T(r.status === 'cancelled' ? 'Zatrzymano przed zapisem. Dysk nie został zmieniony.' : 'Nie udało się. Dysk nie został zmieniony.'), 'warn', [r.error && r.status !== 'cancelled' ? T(r.error) : '']);
    } catch (e) { say(clean(e), 'warn'); changed = true; }
    finally { lock(false); $('#rsConfirm').value = ''; if (changed) { state = null; $('#rsWhere').hidden = $('#rsDanger').hidden = $('#rsAsk').hidden = true; ready(); reload(); } }
  };
  $('#rsCancel').onclick = async () => { $('#rsCancel').disabled = true; $('#rsStats').textContent = T('Kończę bieżący odczyt…'); await window.paker.cancelImage(); };
  $('#rsClose').onclick = () => $('#restoreDialog').close(); $('#restoreDialog').addEventListener('cancel', (e) => { if (running) e.preventDefault(); });
  window.paker.onRestoreProgress(progress);
  return { open(disk) { if (running) return; wanted = disk; state = null; $('#rsInfo').textContent = $('#rsNotes').textContent = ''; $('#rsWhere').hidden = $('#rsDanger').hidden = $('#rsAsk').hidden = true; say(''); $('#rsRun').hidden = true; ready(); $('#restoreDialog').showModal(); } };
} };
