'use strict';
// Kolejka operacji: nic nie trafia na dysk, dopóki nie zostanie wywołane run().
const ops = require('./ops');
const { randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { buildSegments, extendHint, diskNotes } = require('./layout');

function present(snap) {
  return {
    os: snap.os, demo: snap.demo, errors: snap.errors, used: [...ops.lettersInUse(snap)],
    disks: snap.disks.map((d) => {
      const segments = buildSegments(d);
      let diskLock = null;
      try { assertDisk(snap, { disk: d.number, uniqueId: String(d.uniqueId || '').trim() }); } catch (e) { diskLock = e.message; }
      if (d.offline || d.readOnly) diskLock = 'Dysk jest offline albo tylko do odczytu.';
      if (d.partitions.some(p => /5808c8aa|af9b60a0/i.test(p.gptType || '') || p.mbrType === 66)) diskLock = 'Dyski dynamiczne nie są obsługiwane.';
      const conversionLock = diskLock || (snap.dirty || snap.converting ? 'Konwersja musi być jedyną operacją w kolejce.' : null) || (d.partitions.some(p => p.bitlocker === 'On') ? 'BitLocker: partycja jest chroniona. Zmiany zablokowane.' : null);
      const writeLock = diskLock || (snap.converting ? 'Konwersja musi być jedyną operacją w kolejce.' : null) || (d.initPending ? 'Najpierw zastosuj zainicjowanie tego dysku, potem twórz partycje.' : null);
      segments.forEach((s, i) => {
        if (s.free) { s.locks = { create: writeLock || (Math.min(s.offset + s.size, d.size - 1048576) - Math.max(1048576, Math.ceil(s.offset / 1048576) * 1048576) < 16 * 1048576 ? 'Za mało wolnego miejsca.' : null) }; return; }
        s.hint = extendHint(segments, i);
        s.locks = Object.fromEntries(['delete', 'format', 'letter', 'resize', 'label'].map((a) => [a, writeLock || ops.lockReason(s, a)]));
      });
      return { ...d, partitions: undefined, segments, notes: diskNotes(d), locks: { init: writeLock, convert: conversionLock } };
    })
  };
}

function assertDisk(snap, op) {
  if (snap.errors?.length) throw new Error('Odczyt dysków jest niekompletny. Odśwież listę.');
  const disk = snap.disks.find(d => d.number === op.disk);
  const identity = d => String(op.uniqueId ? d.uniqueId || '' : d.serial || '').trim();
  if (!disk || !identity(disk) || snap.disks.filter(d => identity(d) === identity(disk)).length !== 1) {
    throw new Error('Brak jednoznacznego identyfikatora dysku. Zapis zablokowany.');
  }
}
function verify(expected, actual) {
  // GUID utworzonej dopiero w tej kolejce partycji nie był znany w podglądzie.
  const comparable = { ...actual };
  if (expected.guid === '') comparable.guid = '';
  if (!isDeepStrictEqual(expected, comparable)) throw new Error('Dyski lub partycje się zmieniły. Odśwież i ułóż kolejkę od nowa.');
}

function createQueue({ read, execute, journal = async () => {} }) {
  let base = null, current = null, list = [], busy = false, stale = false;
  const state = () => ({ ...present(current), stale, ops: list.map((x) => ({ text: x.text, destructive: ops.DESTRUCTIVE.has(x.op.type) })) });
  const guard = () => { if (busy) throw new Error('Trwa wykonywanie operacji.'); };
  return {
    get busy() { return busy; },
    async load() { guard(); busy = true; try { base = await read(); current = base; list = []; stale = false; return state(); } catch (e) { stale = true; throw e; } finally { busy = false; } },
    /** Próbne dodanie + sprawdzenie na dysku (dla konwersji), bez zmiany kolejki. */
    async check(raw, test) { guard(); if (stale) throw new Error('Odśwież listę dysków.'); busy = true; try { const r = ops.apply(current, raw); assertDisk(current, r.op); await test(r.op); return true; } finally { busy = false; } },
    add(raw) { guard(); if (stale) throw new Error('Odśwież listę dysków.'); const r = ops.apply(current, raw); assertDisk(current, r.op); current = r.snap; list.push({ raw, op: r.op, text: r.text }); return state(); },
    undo() {
      guard(); list.pop(); current = base;
      for (const x of list) current = ops.apply(current, x.raw).snap;
      return state();
    },
    clear() { guard(); list = []; current = base; return state(); },
    async run(confirm, progress = () => {}) {
      guard();
      if (stale) throw new Error('Odśwież listę dysków.');
      if (!list.length) throw new Error('Kolejka jest pusta.');
      if (list.some((x) => ops.DESTRUCTIVE.has(x.op.type)) && confirm !== 'TAK') throw new Error('Wpisz TAK, żeby potwierdzić.');
      busy = true;
      const done = [], pending = [...list];
      let error = null, uncertain = null, journalError = false, started = false, refreshed = true;
      const runId = randomUUID();
      const log = (event, extra = {}) => journal({ runId, event, ...extra });
      try {
        let fresh = await read();
        // Sprawdzenie całego planu na świeżym obrazie bez skutków ubocznych.
        for (const x of pending) {
          const r = ops.apply(fresh, x.raw); assertDisk(fresh, r.op); verify(x.op, r.op); fresh = r.snap;
        }
        // Jeśli nie można zapisać planu, niczego nie wykonujemy.
        await log('plan', { demo: !!fresh.demo, steps: pending.map(x => ({ text: x.text, op: x.op })) });
        started = true;
        let demoState = fresh.demo ? await read() : null;
        for (let i = 0; i < pending.length; i++) {
          const x = pending[i];
          try {
            const snapshot = demoState || await read();
            const r = ops.apply(snapshot, x.raw);
            assertDisk(snapshot, r.op); verify(x.op, r.op);
            progress({ index: i, total: pending.length, text: r.text });
            await log('before', { index: i, text: r.text, op: r.op });
            uncertain = x.text; // błąd execute może oznaczać zmianę częściową
            await execute(r.op);
            if (demoState) demoState = r.snap;
            done.push(x.text); uncertain = null;
            await log('done', { index: i, text: x.text });
          } catch (e) {
            error = `${x.text}: ${e.message}`;
            try { await log('failure', { index: i, error, uncertain }); } catch { journalError = true; }
            break;
          }
        }
        const notRun = pending.slice(done.length + (uncertain ? 1 : 0)).map(x => x.text);
        // Nigdy nie pozostawiamy starego planu gotowego do ponownego wykonania.
        list = [];
        try { base = await read(); current = base; stale = false; }
        catch (e) { refreshed = false; stale = true; current = base; error = [error, 'Nie udało się odświeżyć dysków: ' + e.message].filter(Boolean).join(' / '); }
        try { await log('finished', { done, uncertain, notRun, error, refreshed }); }
        catch { journalError = true; }
        if (journalError) error = [error, 'Nie udało się zapisać całego dziennika.'].filter(Boolean).join(' / ');
        return { ...state(), done, error, uncertain, notRun, refreshed, runId };
      } finally {
        if (started && list.length) { list = []; current = base; stale = true; }
        busy = false;
      }
    }
  };
}

module.exports = { createQueue, present };

