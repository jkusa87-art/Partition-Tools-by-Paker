'use strict';
const assert = require('assert');
const { enrich, WIN_SCRIPT } = require('../lib/disks');
const { fmtBytes, textReport } = require('../lib/layout');

const r = enrich(require('../lib/demo'));
const [ssd, usb] = r.disks;
assert.deepStrictEqual(ssd.segments.map((s) => (s.free ? 'free' : s.kind)), ['efi', 'msr', 'data', 'recovery', 'data', 'free']);
assert.ok(/Odzyskiwanie|Recovery/.test(ssd.segments[2].hint), 'C: blokuje partycja odzyskiwania');
assert.ok(/powiększyć o/.test(ssd.segments[4].hint), 'za D: jest wolne');
assert.strictEqual(usb.segments.length, 1);
assert.strictEqual(fmtBytes(1536 * 1024 * 1024), '1,50 GB');
assert.ok(textReport(r).includes('Dysk 0'));
// pojedynczy dysk / partycja mogą przyjść z PowerShella jako obiekt, nie tablica
const one = enrich({ disks: { number: 0, size: 1e9, style: 'MBR', partitions: { number: 1, offset: 1048576, size: 5e8, mbrType: 7 } } });
assert.strictEqual(one.disks[0].segments.length, 2);
// partycja rozszerzona nie przykrywa logicznych
const ext = enrich({ disks: [{ number: 0, size: 1e10, style: 'MBR', partitions: [{ number: 1, offset: 1048576, size: 9e9, mbrType: 5 }, { number: 2, offset: 2097152, size: 4e9, mbrType: 7 }] }] });
assert.strictEqual(ext.disks[0].segments[0].logical, true);
assert.strictEqual(enrich({ disks: [{ number: 2, size: 1e9, style: 'RAW', partitions: [] }] }).disks[0].segments[0].free, true);
// odczyt dysków nie może zawierać poleceń zapisujących
assert.ok(!/\b(Set|New|Remove|Clear|Format|Resize|Initialize)-(Disk|Partition|Volume|PartitionAccessPath)\b|diskpart|mbr2gpt/i.test(WIN_SCRIPT));

// ───────── operacje ─────────
const ops = require('../lib/ops');
const { createQueue } = require('../lib/queue');
const M = 1024 * 1024;
const [efi, msr, c, rec, d, gap] = ssd.segments;
const at = (type, seg, o) => ops.apply(r, { type, disk: 0, offset: seg.offset, ...o });
for (const s of [efi, msr, rec]) for (const t of ['delete', 'format', 'letter', 'resize']) assert.throws(() => at(t, s, { fs: 'NTFS', letter: 'X', newSize: 500 * M }), /potrzebna Windows/);
for (const t of ['delete', 'format', 'letter']) assert.throws(() => at(t, c, { fs: 'NTFS', letter: 'X' }), /Windows/);
assert.throws(() => at('resize', c, { newSize: c.size + 500 * M }), /zmieści/);
assert.throws(() => at('resize', d, { newSize: 10 * M }), /Za mały/);
assert.throws(() => at('format', d, { fs: 'NTFS', label: "a'; Clear-Disk 0 #" }), /dozwolone/);
assert.throws(() => at('format', d, { fs: 'FAT32', label: '' }), /FAT32/);
assert.throws(() => at('letter', d, { letter: 'C' }), /D–Z/);
assert.throws(() => at('letter', d, { letter: 'E' }), /zajęta/);
assert.throws(() => ops.apply(r, { type: 'create', disk: 0, offset: d.offset, size: 200 * M, fs: 'NTFS' }), /nie ma wolnej/);
const grown = at('resize', d, { newSize: d.size + 500 * M });
assert.strictEqual(grown.op.newSize, Math.floor((d.size + 500 * M) / M) * M);
const del = at('delete', d);
const made = ops.apply(del.snap, { type: 'create', disk: 0, offset: d.offset, size: 1000 * M, fs: 'NTFS', label: 'Dane', letter: 'D' });
assert.ok(ops.script(made.op).includes('New-Partition') && ops.script(made.op).includes('-NewDriveLetter D'));
for (const x of [grown.op, del.op, made.op]) assert.ok(ops.script(x).includes('inny dysk'), 'skrypt sprawdza tożsamość dysku');

(async () => {
  const ran = [];
  const q = createQueue({ read: async () => structuredClone(r), execute: async (op) => { ran.push(op.type); if (op.type === 'format') throw new Error('odmowa'); } });
  await q.load();
  q.add({ type: 'resize', disk: 0, offset: d.offset, newSize: d.size - 1000 * M });
  q.add({ type: 'format', disk: 1, offset: M, fs: 'exFAT', label: 'X' });
  q.add({ type: 'delete', disk: 0, offset: d.offset });
  assert.strictEqual(q.undo().ops.length, 2);
  assert.strictEqual(ran.length, 0, 'dodawanie do kolejki niczego nie wykonuje');
  await assert.rejects(q.run(''), /TAK/);
  const res = await q.run('TAK');
  assert.deepStrictEqual(ran, ['resize', 'format']);
  assert.strictEqual(res.done.length, 1);
  assert.ok(res.error.includes('odmowa') && res.ops.length === 0);
  const raw = { disks: [{ number: 3, size: 3e9, serial: '', style: 'RAW', partitions: [] }] };
  const init = ops.apply(raw, { type: 'init', disk: 3, style: 'GPT' });
  assert.throws(() => ops.apply(init.snap, { type: 'create', disk: 3, offset: M, size: 200 * M, fs: 'NTFS' }), /Najpierw zastosuj/);
  console.log('Testy OK');
})().catch((e) => { console.error(e); process.exit(1); });
