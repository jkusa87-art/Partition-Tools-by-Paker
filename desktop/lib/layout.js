'use strict';
// Czysta logika (bez Windows): układ dysku z lukami, nazwy typów i podpowiedzi. Nic tu niczego nie zapisuje.

const MiB = 1024 * 1024;
const GPT_TYPES = {
  'c12a7328-f81f-11d2-ba4b-00a0c93ec93b': ['efi', 'Partycja systemowa EFI'],
  'e3c9e316-0b5c-4db8-817d-f92df00215ae': ['msr', 'Zarezerwowana przez Microsoft (MSR)'],
  'ebd0a0a2-b9e5-4433-87c0-68b6b72699c7': ['data', 'Dane (podstawowa)'],
  'de94bba4-06d1-4d40-a16a-bfd50179d6ac': ['recovery', 'Odzyskiwanie Windows'],
  '5808c8aa-7e8f-42e0-85d2-e1e90434cfb3': ['ldm', 'Dysk dynamiczny (metadane)'],
  'af9b60a0-1431-4f62-bc68-3311714a69ad': ['ldm', 'Dysk dynamiczny (dane)'],
  'e75caf8f-f680-4cee-afa3-b001e56efc2d': ['spaces', 'Miejsca do magazynowania'],
  '0fc63daf-8483-4772-8e79-3d69d8477de4': ['linux', 'Linux (dane)'],
  '0657fd6d-a4ab-43c4-84e5-0933c84b4f4f': ['linux', 'Linux swap']
};
const MBR_TYPES = {
  1: ['data', 'FAT12'], 4: ['data', 'FAT16'], 6: ['data', 'FAT16'], 7: ['data', 'NTFS / exFAT'], 11: ['data', 'FAT32'], 12: ['data', 'FAT32 (LBA)'],
  14: ['data', 'FAT16 (LBA)'], 39: ['recovery', 'Odzyskiwanie Windows'], 130: ['linux', 'Linux swap'], 131: ['linux', 'Linux (dane)'], 238: ['other', 'Ochronny GPT']
};
const EXTENDED = new Set([5, 15, 133]);

const norm = (g) => String(g || '').replace(/[{}]/g, '').toLowerCase();

function typeOf(p, style) {
  if (style === 'GPT') return GPT_TYPES[norm(p.gptType)] || ['other', p.type || 'Inna'];
  return MBR_TYPES[p.mbrType] || ['other', p.type || `Typ 0x${Number(p.mbrType || 0).toString(16)}`];
}

/** Partycje w kolejności na dysku + nieprzydzielone obszary między nimi. */
function buildSegments(disk) {
  const all = [...(disk.partitions || [])].sort((a, b) => a.offset - b.offset);
  const extended = disk.style === 'MBR' ? all.filter((p) => EXTENDED.has(p.mbrType)) : [];
  const parts = all.filter((p) => !extended.includes(p));
  const out = [];
  let end = 0;
  const gap = (from, to) => { if (to - from > 2 * MiB) out.push({ free: true, offset: from, size: to - from }); };   // mniejsze to wyrównanie
  for (const p of parts) {
    gap(end, p.offset);
    const [kind, typeName] = typeOf(p, disk.style);
    const logical = extended.some((e) => p.offset >= e.offset && p.offset < e.offset + e.size);
    out.push({ ...p, free: false, kind, typeName, logical });
    end = Math.max(end, p.offset + p.size);
  }
  if (disk.style !== 'RAW') gap(end, disk.size);
  else if (!parts.length) out.push({ free: true, offset: 0, size: disk.size });
  return out;
}

function fmtBytes(n) {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = Number(n), i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(i < 2 ? 0 : 2).replace('.', ',')} ${u[i]}`;
}

const nameOf = (s) => s.free ? 'Nieprzydzielone' : s.letter ? `${s.letter}:` : (s.volume && s.volume.label) || { efi: 'EFI', msr: 'MSR', recovery: 'Odzyskiwanie' }[s.kind] || `Partycja ${s.number}`;

/** Co stoi na przeszkodzie powiększeniu partycji (tylko informacja). */
function extendHint(segments, i) {
  const s = segments[i];
  if (!s || s.free) return null;
  const fsName = s.volume && s.volume.fs;
  if (fsName !== 'NTFS') return 'Windows potrafi zmieniać rozmiar tylko partycji NTFS i partycji bez systemu plików.';
  const next = segments[i + 1];
  if (next && next.free) return `Można ją powiększyć o ${fmtBytes(next.size)} – wolne miejsce leży zaraz za nią.`;
  const freeAfter = segments.slice(i + 1).filter((x) => x.free).reduce((a, x) => a + x.size, 0);
  if (!next) return 'Za tą partycją nie ma już miejsca na dysku.';
  return `Zaraz za nią leży „${nameOf(next)}” (${fmtBytes(next.size)}), więc Windows jej nie powiększy. ` +
    (freeAfter ? `Dalej jest ${fmtBytes(freeAfter)} wolnego – trzeba by najpierw przesunąć partycje.` : 'Trzeba by najpierw zmniejszyć lub przesunąć partycje za nią.');
}

function diskNotes(disk) {
  const n = [];
  if (disk.health && disk.health !== 'Healthy') n.push(`Windows zgłasza stan dysku: ${disk.health}. Przed jakąkolwiek zmianą zrób kopię danych.`);
  if (disk.style === 'RAW') n.push('Dysk nie ma tablicy partycji (nie został zainicjowany).');
  if (disk.style === 'MBR' && disk.size > 2 * 1024 ** 4) n.push('MBR nie obsłuży miejsca powyżej 2 TB.');
  if (disk.readOnly) n.push('Dysk jest tylko do odczytu.');
  return n;
}

function textReport(data) {
  const L = [`Partition Tools by Paker – układ dysków (${new Date().toLocaleString('pl-PL')})`, data.os || '', ''];
  for (const d of data.disks) {
    L.push(`Dysk ${d.number}: ${d.model} – ${fmtBytes(d.size)}, ${d.style}, ${d.bus}`);
    for (const s of d.segments) {
      const v = s.volume || {};
      L.push(`  ${nameOf(s).padEnd(18)} ${fmtBytes(s.size).padStart(11)}  ${(v.fs || '—').padEnd(6)} ${s.free ? '' : s.typeName}${v.free != null ? `, wolne ${fmtBytes(v.free)}` : ''}  [od bajtu ${s.offset}]`);
    }
    L.push('');
  }
  return L.join('\r\n');
}

module.exports = { buildSegments, fmtBytes, nameOf, extendHint, diskNotes, textReport };
