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
  // ───────── konwersja MBR/GPT ─────────
{
  const table = require('../lib/table');
  const S = 512, total = 2_000_000, mem = new Map();
  const read = (lba, c) => Buffer.concat(Array.from({ length: c }, (_, i) => mem.get(lba + i) || Buffer.alloc(S)));
  const put = (writes) => { for (const w of writes) for (let i = 0; i * S < w.data.length; i++) mem.set(w.lba + i, Buffer.from(w.data.subarray(i * S, (i + 1) * S))); };
  const src = [{ start: 2048, sectors: 4096, type: 0x07 }, { start: 8192, sectors: 4096, type: 0x0c }];
  put(table.build('MBR', src, S, total));
  const gpt = table.plan(table.parse(read, S, total), 'GPT', S, total);
  put(table.build('GPT', gpt, S, total));
  assert.strictEqual(table.parse(read, S, total).style, 'GPT');
  put(table.build('MBR', table.plan(table.parse(read, S, total), 'MBR', S, total, (s) => (s === 8192 ? 'FAT32' : 'NTFS')), S, total));
  const back = table.parse(read, S, total);
  assert.deepStrictEqual(back.parts.map((p) => [p.start, p.sectors, p.type]), src.map((p) => [p.start, p.sectors, p.type]));
  assert.throws(() => table.plan({ style: 'MBR', parts: [{ start: 2048, sectors: total - 2048, type: 7 }] }, 'GPT', S, total), /kopię GPT/);

  const ops = require('../lib/ops');
  const snap = () => ({ letters: [], disks: [
    { number: 0, size: 1e11, style: 'MBR', boot: true, system: true, sector: 512, partitions: [{ offset: 1048576, size: 5e10, letter: 'C', mbrType: 7, boot: true }] },
    { number: 1, size: 1e11, style: 'GPT', sector: 512, partitions: [{ offset: 1048576, size: 5e10, letter: 'E', gptType: '{ebd0a0a2-b9e5-4433-87c0-68b6b72699c7}', volume: { fs: 'NTFS', size: 5e10, free: 1e10 } }] }
  ] });
  assert.strictEqual(ops.apply(snap(), { type: 'convert', disk: 0, style: 'GPT' }).op.mode, 'system');
  const r = ops.apply(snap(), { type: 'convert', disk: 1, style: 'MBR' });
  assert.strictEqual(r.op.mode, 'data');
  assert.ok(ops.DESTRUCTIVE.has('convert'));
  assert.throws(() => ops.apply(r.snap, { type: 'delete', disk: 1, offset: 1048576 }), /jedyną/);
  const dirty = ops.apply(snap(), { type: 'letter', disk: 1, offset: 1048576, letter: 'F' }).snap;
  assert.throws(() => ops.apply(dirty, { type: 'convert', disk: 1, style: 'MBR' }), /jedyną/);
  const locked = snap(); locked.disks[1].partitions[0].bitlocker = 'On';
  assert.throws(() => ops.apply(locked, { type: 'convert', disk: 1, style: 'MBR' }), /BitLocker/);
}

console.log('Testy OK');
})().catch((e) => { console.error(e); process.exit(1); });
