'use strict';
const { buildSegments } = require('./layout');
const table = require('./table');

// Read-only inspection of primary MBR/GPT and agreement with the Windows inventory.
// This is not a surface test, filesystem check, backup-header validation or repair.
function inspectTable(disk, read) {
  const sector = disk.sector, total = disk.size / sector;
  if (![512, 4096].includes(sector) || !Number.isSafeInteger(total) || total < 64) throw new Error('Nieobsługiwana geometria dysku.');
  const parsed = table.parse((lba, count) => {
    if (!Number.isSafeInteger(lba) || !Number.isSafeInteger(count) || lba < 0 || count < 1 || count > 8192 || lba + count > total) throw new Error('Tablica wskazuje sektory poza dyskiem.');
    const bytes = read(lba, count);
    if (!Buffer.isBuffer(bytes) || bytes.length !== count * sector) throw new Error('Niepełny odczyt sektorów.');
    return bytes;
  }, sector, total);
  if (parsed.style !== disk.style) throw new Error('Typ tablicy nie zgadza się z odczytem Windows.');
  let end = 0;
  for (const p of parsed.parts) {
    if (!Number.isSafeInteger(p.start) || !Number.isSafeInteger(p.sectors) || p.start < 1 || p.sectors < 1 || p.start < end || p.start + p.sectors > total) throw new Error('Nieprawidłowe granice lub nakładające się partycje.');
    end = p.start + p.sectors;
  }
  const a = parsed.parts.map(p => `${p.start * sector}:${p.sectors * sector}`).sort();
  const b = buildSegments(disk).filter(p => !p.free).map(p => `${p.offset}:${p.size}`).sort();
  if (a.join('|') !== b.join('|')) throw new Error('Układ partycji na dysku nie zgadza się z odczytem Windows.');
  return { style: parsed.style, count: a.length, message: `Tablica ${parsed.style}: ${a.length} partycji. Odczyt podstawowej tablicy i granic zgodny z Windows. Nie jest to test powierzchni, systemu plików ani zapasowego nagłówka GPT. Nic nie zapisano na dysku.` };
}
module.exports = { inspectTable };
