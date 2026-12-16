'use strict';
// Tablice partycji MBR i GPT na poziomie sektorów: odczyt, plan konwersji i nowe sektory. Bez Windows i bez zapisu na dysk.
const crypto = require('crypto');

const GUID = {
  basic: 'ebd0a0a2-b9e5-4433-87c0-68b6b72699c7', msr: 'e3c9e316-0b5c-4db8-817d-f92df00215ae',
  recovery: 'de94bba4-06d1-4d40-a16a-bfd50179d6ac', linux: '0fc63daf-8483-4772-8e79-3d69d8477de4',
  swap: '0657fd6d-a4ab-43c4-84e5-0933c84b4f4f'
};
const MBR_TO_GPT = { 0x01: GUID.basic, 0x04: GUID.basic, 0x06: GUID.basic, 0x07: GUID.basic, 0x0b: GUID.basic, 0x0c: GUID.basic, 0x0e: GUID.basic, 0x27: GUID.recovery, 0x82: GUID.swap, 0x83: GUID.linux };
const EXTENDED = new Set([0x05, 0x0f, 0x85]);
const fail = (m) => { throw new Error(m); };

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(buf) { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

// GUID na dysku: trzy pierwsze pola little-endian, reszta po kolei
function guidToBuf(g) {
  const h = Buffer.from(g.replace(/[-{}]/g, ''), 'hex');
  return Buffer.from([h[3], h[2], h[1], h[0], h[5], h[4], h[7], h[6], ...h.subarray(8, 16)]);
}
function bufToGuid(b) {
  const h = Buffer.from([b[3], b[2], b[1], b[0], b[5], b[4], b[7], b[6], ...b.subarray(8, 16)]).toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const mbrEntries = (s) => [0, 1, 2, 3].map((i) => {
  const e = s.subarray(446 + i * 16, 462 + i * 16);
  return { active: e[0] === 0x80, type: e[4], start: e.readUInt32LE(8), sectors: e.readUInt32LE(12) };
}).filter((e) => e.type !== 0 && e.sectors > 0);

/** read(lba, ile) → Buffer. Zwraca { style, parts:[{start, sectors, type, active}] } w sektorach. */
function parse(read, sector, total) {
  const first = read(0, 1);
  if (first.readUInt16LE(510) !== 0xaa55) fail('Dysk nie ma rozpoznawalnej tablicy partycji.');
  const prim = mbrEntries(first);
  if (prim.some((e) => e.type === 0xee)) {
    const h = Buffer.from(read(1, 1));
    if (h.toString('latin1', 0, 8) !== 'EFI PART') fail('Uszkodzony nagłówek GPT.');
    const hsize = h.readUInt32LE(12), crc = h.readUInt32LE(16);
    if (hsize < 92 || hsize > sector) fail('Uszkodzony nagłówek GPT.');
    h.writeUInt32LE(0, 16);
    if (crc32(h.subarray(0, hsize)) !== crc) fail('Zła suma kontrolna nagłówka GPT – najpierw napraw tablicę.');
    const lba = Number(h.readBigUInt64LE(72)), count = h.readUInt32LE(80), size = h.readUInt32LE(84);
    if (size < 128 || size > 4096 || count > 1024) fail('Nietypowa tablica GPT.');
    const table = read(lba, Math.ceil((count * size) / sector)).subarray(0, count * size);
    if (crc32(table) !== h.readUInt32LE(88)) fail('Zła suma kontrolna wpisów GPT – najpierw napraw tablicę.');
    const parts = [];
    for (let i = 0; i < count; i++) {
      const e = table.subarray(i * size, (i + 1) * size);
      if (e.subarray(0, 16).every((x) => x === 0)) continue;
      const start = Number(e.readBigUInt64LE(32)), end = Number(e.readBigUInt64LE(40));
      parts.push({ start, sectors: end - start + 1, type: bufToGuid(e.subarray(0, 16)), active: false });
    }
    return { style: 'GPT', parts: parts.sort((a, b) => a.start - b.start) };
  }
  const parts = [];
  for (const e of prim) {
    if (!EXTENDED.has(e.type)) { parts.push({ ...e }); continue; }
    // łańcuch EBR: partycje logiczne wewnątrz rozszerzonej
    let ebr = e.start;
    for (let n = 0; ebr; n++) {
      if (n > 128 || ebr >= total) fail('Uszkodzona partycja rozszerzona.');
      const s = read(ebr, 1);
      if (s.readUInt16LE(510) !== 0xaa55) fail('Uszkodzona partycja rozszerzona.');
      const list = mbrEntries(s);
      const logical = list.find((x) => !EXTENDED.has(x.type)), next = list.find((x) => EXTENDED.has(x.type));
      if (logical) parts.push({ ...logical, start: ebr + logical.start, logical: true });
      ebr = next ? e.start + next.start : 0;
    }
  }
  return { style: 'MBR', parts: parts.sort((a, b) => a.start - b.start) };
}

const gptSectors = (sector) => Math.ceil((128 * 128) / sector);

/** Sprawdza, czy da się przejść na drugi styl bez ruszania danych. Zwraca listę partycji dla nowej tablicy albo rzuca powód. */
function plan(table, target, sector, total, fsAt = () => '') {
  if (table.style === target) fail(`Dysk ma już tablicę ${target}.`);
  for (let i = 1; i < table.parts.length; i++) if (table.parts[i].start < table.parts[i - 1].start + table.parts[i - 1].sectors) fail('Partycje na siebie nachodzą – tablica jest uszkodzona.');
  if (target === 'GPT') {
    const first = 2 + gptSectors(sector), last = total - gptSectors(sector) - 2;
    return table.parts.map((p) => {
      const type = MBR_TO_GPT[p.type] || fail(`Nieobsługiwany typ partycji 0x${p.type.toString(16)} (np. dysk dynamiczny albo partycja ukryta).`);
      if (p.start < first) fail('Pierwsza partycja zaczyna się zbyt blisko początku dysku – nie ma miejsca na GPT.');
      if (p.start + p.sectors - 1 > last) fail('Za ostatnią partycją nie ma miejsca na kopię GPT. Zmniejsz ją o co najmniej 1 MB i spróbuj ponownie.');
      return { start: p.start, sectors: p.sectors, type };
    });
  }
  const parts = table.parts.filter((p) => p.type !== GUID.msr);   // MSR nie zawiera danych, na MBR jest zbędna
  if (parts.length > 4) fail(`MBR mieści najwyżej 4 partycje podstawowe, a na dysku jest ich ${parts.length}.`);
  return parts.map((p) => {
    if (p.start + p.sectors > 2 ** 32) fail('Partycja sięga poza 2 TB – MBR jej nie obsłuży.');
    let type;
    if (p.type === GUID.basic) type = /fat32/i.test(fsAt(p.start)) ? 0x0c : /^fat/i.test(fsAt(p.start)) ? 0x0e : 0x07;
    else if (p.type === GUID.recovery) type = 0x27;
    else if (p.type === GUID.linux) type = 0x83;
    else if (p.type === GUID.swap) type = 0x82;
    else fail('Na dysku jest partycja typu, którego MBR nie przyjmie (np. EFI albo dysk dynamiczny).');
    return { start: p.start, sectors: p.sectors, type };
  });
}

function chs(lba) {
  const c = Math.floor(lba / (255 * 63));
  if (c > 1023) return [0xfe, 0xff, 0xff];
  const h = Math.floor(lba / 63) % 255, s = (lba % 63) + 1;
  return [h, s | ((c >> 2) & 0xc0), c & 0xff];
}

function mbrSector(sector, entries, signature) {
  const b = Buffer.alloc(sector);
  b.writeUInt32LE(signature, 440);
  entries.forEach((p, i) => {
    const o = 446 + i * 16;
    b[o] = 0;
    b.set(chs(p.start), o + 1);
    b[o + 4] = p.type;
    b.set(chs(p.start + p.sectors - 1), o + 5);
    b.writeUInt32LE(p.start, o + 8);
    b.writeUInt32LE(p.sectors, o + 12);
  });
  b.writeUInt16LE(0xaa55, 510);
  return b;
}

/** Sektory do zapisania, w bezpiecznej kolejności: [{lba, data}]. */
function build(target, parts, sector, total, random = crypto) {
  const n = gptSectors(sector);
  if (target === 'MBR') {
    const signature = (random.randomBytes(4).readUInt32LE(0) || 1) >>> 0;
    return [
      { lba: 0, data: mbrSector(sector, parts, signature) },
      { lba: 1, data: Buffer.alloc((1 + n) * sector) },
      { lba: total - n - 1, data: Buffer.alloc((n + 1) * sector) }
    ];
  }
  const entries = Buffer.alloc(n * sector);
  parts.forEach((p, i) => {
    const e = entries.subarray(i * 128, (i + 1) * 128);
    guidToBuf(p.type).copy(e, 0);
    guidToBuf(random.randomUUID()).copy(e, 16);
    e.writeBigUInt64LE(BigInt(p.start), 32);
    e.writeBigUInt64LE(BigInt(p.start + p.sectors - 1), 40);
    e.write(p.type === GUID.basic ? 'Basic data partition' : 'Partition', 56, 'utf16le');
  });
  const disk = guidToBuf(random.randomUUID());
  const header = (my, other, at) => {
    const h = Buffer.alloc(sector);
    h.write('EFI PART', 0, 'latin1');
    h.writeUInt32LE(0x00010000, 8);
    h.writeUInt32LE(92, 12);
    h.writeBigUInt64LE(BigInt(my), 24);
    h.writeBigUInt64LE(BigInt(other), 32);
    h.writeBigUInt64LE(BigInt(2 + n), 40);
    h.writeBigUInt64LE(BigInt(total - n - 2), 48);
    disk.copy(h, 56);
    h.writeBigUInt64LE(BigInt(at), 72);
    h.writeUInt32LE(128, 80);
    h.writeUInt32LE(128, 84);
    h.writeUInt32LE(crc32(entries.subarray(0, 128 * 128)), 88);
    h.writeUInt32LE(crc32(h.subarray(0, 92)), 16);
    return h;
  };
  // ochronny MBR na końcu: dopóki go nie ma, dysk nadal jest czytany jako MBR
  return [
    { lba: total - n - 1, data: entries },
    { lba: total - 1, data: header(total - 1, 1, total - n - 1) },
    { lba: 2, data: entries },
    { lba: 1, data: header(1, total - 1, 2) },
    { lba: 0, data: mbrSector(sector, [{ start: 1, sectors: Math.min(total - 1, 0xffffffff), type: 0xee }], 0) }
  ];
}

/** Obszary, które konwersja może nadpisać – tyle wystarczy zapisać w kopii, żeby wrócić do starej tablicy. */
const backupAreas = (sector, total) => { const n = gptSectors(sector); return [{ lba: 0, count: n + 2 }, { lba: total - n - 1, count: n + 1 }]; };

module.exports = { parse, plan, build, backupAreas, crc32, GUID };
