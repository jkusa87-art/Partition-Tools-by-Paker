'use strict';
// Kolejka operacji: nic nie trafia na dysk, dopóki nie zostanie wywołane run().
const ops = require('./ops');
const { buildSegments, extendHint, diskNotes } = require('./layout');

function present(snap) {
  return {
    os: snap.os, demo: snap.demo, errors: snap.errors, used: [...ops.lettersInUse(snap)],
    disks: snap.disks.map((d) => {
      const segments = buildSegments(d);
      segments.forEach((s, i) => {
        if (s.free) return;
        s.hint = extendHint(segments, i);
        s.locks = Object.fromEntries(['delete', 'format', 'letter', 'resize'].map((a) => [a, ops.lockReason(s, a)]));
      });
      return { ...d, partitions: undefined, segments, notes: diskNotes(d) };
    })
  };
}

function createQueue({ read, execute }) {
  let base = null, current = null, list = [], busy = false;
  const state = () => ({ ...present(current), ops: list.map((x) => ({ text: x.text, destructive: ops.DESTRUCTIVE.has(x.op.type) })) });
  const guard = () => { if (busy) throw new Error('Trwa wykonywanie operacji.'); };
  return {
    get busy() { return busy; },
    async load() { guard(); base = await read(); current = base; list = []; return state(); },
    /** Próbne dodanie + sprawdzenie na dysku (dla konwersji), bez zmiany kolejki. */
    async check(raw, test) { guard(); const r = ops.apply(current, raw); await test(r.op); return true; },
    add(raw) { guard(); const r = ops.apply(current, raw); current = r.snap; list.push({ raw, op: r.op, text: r.text }); return state(); },
    undo() {
      guard(); list.pop(); current = base;
      for (const x of list) current = ops.apply(current, x.raw).snap;
      return state();
    },
    clear() { guard(); list = []; current = base; return state(); },
    async run(confirm, progress = () => {}) {
      guard();
      if (!list.length) throw new Error('Kolejka jest pusta.');
      if (list.some((x) => ops.DESTRUCTIVE.has(x.op.type)) && confirm !== 'TAK') throw new Error('Wpisz TAK, żeby potwierdzić.');
      busy = true;
      const done = [];
      let error = null;
      try {
        // świeży odczyt i ponowne sprawdzenie całej kolejki tuż przed zapisem
        let fresh = await read();
        const checked = list.map((x) => { const r = ops.apply(fresh, x.raw); fresh = r.snap; if (r.op.serial !== x.op.serial || r.op.diskSize !== x.op.diskSize) throw new Error('Dyski się zmieniły. Odśwież i ułóż kolejkę od nowa.'); return r; });
        for (let i = 0; i < checked.length; i++) {
          progress({ index: i, total: checked.length, text: checked[i].text });
          try { await execute(checked[i].op); done.push(checked[i].text); }
          catch (e) { error = `${checked[i].text}: ${e.message}`; break; }
        }
      } finally { busy = false; }
      base = await read(); current = base; list = [];
      return { ...state(), done, error };
    }
  };
}

module.exports = { createQueue, present };
