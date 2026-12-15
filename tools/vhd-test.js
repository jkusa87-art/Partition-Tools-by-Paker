'use strict';
// Prawdziwe operacje na WIRTUALNYCH dyskach (VHD) – uruchamiane na Windows w GitHub Actions (konto administratora).
// Test dotyka wyłącznie dysków, które sam utworzył: magistrala „File Backed Virtual” i nietypowy rozmiar.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const disks = require('../desktop/lib/disks');
const { createQueue } = require('../desktop/lib/queue');

const M = 1024 * 1024;
const SIZES = [3111, 2222];
const files = SIZES.map((s) => path.join(os.tmpdir(), `paker-${s}.vhd`));
const diskpart = (lines) => {
  const f = path.join(os.tmpdir(), 'paker-diskpart.txt');
  fs.writeFileSync(f, lines.join('\r\n'));
  return execFileSync('diskpart.exe', ['/s', f], { encoding: 'utf8' });
};

(async () => {
  files.forEach((f, i) => diskpart([`create vdisk file="${f}" maximum=${SIZES[i]} type=expandable`, 'attach vdisk']));
  const q = createQueue({ read: disks.listDisks, execute: disks.execute });
  let state = await q.load();
  const testDisk = (mb) => {
    const d = state.disks.find((x) => x.bus === 'File Backed Virtual' && x.size === mb * M);
    assert.ok(d, `brak wirtualnego dysku ${mb} MB`);
    return d;
  };
  const apply = async (mb, list) => {
    for (const op of list) state = q.add({ disk: testDisk(mb).number, ...op });
    state = await q.run('TAK', (p) => console.log('  ', p.text));
    assert.strictEqual(state.error, null, state.error);
  };
  const parts = (mb) => testDisk(mb).segments.filter((s) => !s.free && s.kind !== 'msr');
  const byLetter = (l) => state.disks.flatMap((d) => d.segments).find((s) => s.letter === l);
  const free = (mb) => testDisk(mb).segments.filter((s) => s.free).sort((a, b) => b.size - a.size)[0];

  console.log('GPT');
  await apply(SIZES[0], [{ type: 'init', style: 'GPT' }]);
  const start = Math.ceil(free(SIZES[0]).offset / M) * M;
  await apply(SIZES[0], [
    { type: 'create', offset: start, size: 600 * M, fs: 'NTFS', label: 'Test NTFS', letter: 'T' },
    { type: 'create', offset: start + 600 * M, size: 300 * M, fs: 'FAT32', label: 'TESTFAT', letter: 'U' }
  ]);
  assert.strictEqual(byLetter('T').volume.fs, 'NTFS');
  assert.strictEqual(byLetter('U').volume.fs, 'FAT32');
  const data = Buffer.alloc(40 * M, 0x5a);
  fs.writeFileSync('T:\\proba.bin', data);
  const same = (l) => assert.ok(fs.readFileSync(`${l}:\\proba.bin`).equals(data), 'plik uszkodzony');

  console.log('zmniejszanie i powiększanie');
  await apply(SIZES[0], [{ type: 'resize', offset: start, newSize: 300 * M }]);
  assert.ok(Math.abs(byLetter('T').size - 300 * M) <= 2 * M); same('T');
  await apply(SIZES[0], [
    { type: 'delete', offset: start + 600 * M },
    { type: 'resize', offset: start, newSize: 800 * M }
  ]);
  assert.ok(Math.abs(byLetter('T').size - 800 * M) <= 2 * M); same('T');
  assert.strictEqual(parts(SIZES[0]).length, 1);

  console.log('litery, formatowanie, usuwanie');
  await apply(SIZES[0], [{ type: 'letter', offset: start, letter: 'V' }]); same('V');
  await apply(SIZES[0], [{ type: 'letter', offset: start, letter: '' }]);
  assert.strictEqual(parts(SIZES[0])[0].letter, null);
  await apply(SIZES[0], [{ type: 'letter', offset: start, letter: 'W' }, { type: 'format', offset: start, fs: 'exFAT', label: 'NOWA' }]);
  assert.strictEqual(byLetter('W').volume.fs, 'exFAT');
  assert.ok(!fs.existsSync('W:\\proba.bin'));
  await apply(SIZES[0], [{ type: 'delete', offset: start }]);
  assert.strictEqual(parts(SIZES[0]).length, 0);

  console.log('MBR');
  await apply(SIZES[1], [{ type: 'init', style: 'MBR' }]);
  const s2 = Math.ceil(free(SIZES[1]).offset / M) * M || M;
  await apply(SIZES[1], [
    { type: 'create', offset: Math.max(s2, M), size: 500 * M, fs: 'NTFS', label: 'MBR1', letter: 'T' },
    { type: 'create', offset: Math.max(s2, M) + 500 * M, size: 500 * M, fs: 'FAT32', label: 'MBR2', letter: '' }
  ]);
  assert.strictEqual(parts(SIZES[1]).length, 2);
  await apply(SIZES[1], [{ type: 'delete', offset: Math.max(s2, M) }]);
  assert.strictEqual(parts(SIZES[1]).length, 1);
  console.log('Operacje na VHD: OK');
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => {
  files.forEach((f) => { try { diskpart([`select vdisk file="${f}"`, 'detach vdisk']); fs.unlinkSync(f); } catch { /* sprzątanie */ } });
});
