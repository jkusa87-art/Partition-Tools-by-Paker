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
// wersja 0.1: żadnych poleceń zmieniających dyski
assert.ok(!/\b(Set|New|Remove|Clear|Format|Resize|Initialize|Update|Repair|Optimize|Add|Enable|Disable|Suspend|Resume|Unlock|Lock|Dismount|Mount)-(Disk|Partition|Volume|PhysicalDisk|BitLocker\w*|PartitionAccessPath)\b|diskpart|mbr2gpt/i.test(WIN_SCRIPT));
console.log('Testy OK');
