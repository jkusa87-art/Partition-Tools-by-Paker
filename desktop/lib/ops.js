'use strict';
// Operacje na partycjach: sprawdzenie, podgląd (symulacja) i skrypt PowerShell. Partycję wskazuje numer dysku + początek w bajtach,
// bo numery partycji zmieniają się po tworzeniu i usuwaniu.
const { buildSegments, fmtBytes } = require('./layout');

const MiB = 1024 * 1024, GiB = 1024 * MiB;
const BASIC_GPT = '{ebd0a0a2-b9e5-4433-87c0-68b6b72699c7}';
const FS = { NTFS: { label: 32, min: 16 * MiB }, exFAT: { label: 11, min: 16 * MiB }, FAT32: { label: 11, min: 100 * MiB, max: 32 * GiB } };
const PROTECTED_KINDS = new Set(['efi', 'msr', 'recovery', 'ldm', 'spaces']);
const DESTRUCTIVE = new Set(['delete', 'format', 'init', 'convert']);

const fail = (m) => { throw new Error(m); };
const int = (x) => (Number.isSafeInteger(x) && x >= 0 ? x : fail('Nieprawidłowa liczba.'));

function checkLabel(fs, label) {
  const f = (Object.hasOwn(FS, fs) && FS[fs]) || fail('Nieobsługiwany system plików.');
  const l = String(label || '').trim();
  if (l.length > f.label) fail(`Etykieta ${fs} może mieć najwyżej ${f.label} znaków.`);
  if (!/^[\p{L}\p{N} _.()-]*$/u.test(l)) fail('W etykiecie dozwolone są litery, cyfry, spacje oraz _ . - ( ).');
  return l;
}

function checkFs(fs, label, size) {
  const l = checkLabel(fs, label);
  const f = FS[fs];
  if (size < f.min) fail(`Partycja ${fs} musi mieć co najmniej ${fmtBytes(f.min)}.`);
  if (f.max && size > f.max) fail(`Windows formatuje FAT32 tylko do ${fmtBytes(f.max)}.`);
  return l;
}

function lettersInUse(snap) {
  const used = new Set((snap.letters || []).map((x) => x.toUpperCase()));
  for (const d of snap.disks) for (const p of d.partitions) if (p.letter) used.add(p.letter.toUpperCase());
  for (const l of snap.freed || []) used.delete(l);
  return used;
}

function checkLetter(snap, letter) {
  if (!/^[D-Z]$/.test(letter)) fail('Litera dysku musi być z zakresu D–Z.');
  if (lettersInUse(snap).has(letter)) fail(`Litera ${letter}: jest już zajęta.`);
  return letter;
}

/** Dlaczego tej partycji nie wolno ruszać (null = wolno). */
function lockReason(part, action) {
  const seg = part.kind ? part : null;
  if (PROTECTED_KINDS.has(seg && seg.kind)) return 'To partycja potrzebna Windows (EFI, MSR, odzyskiwanie lub dysk dynamiczny) – program jej nie zmienia.';
  if (part.bitlocker === 'On') return 'BitLocker: partycja jest chroniona. Zmiany zablokowane.';
  if (action === 'label' && (!part.volume || !Object.hasOwn(FS, part.volume.fs))) return 'Nieobsługiwany system plików lub brak woluminu.';
  if (action === 'resize') {
    if (part.system) return 'Partycji systemowej nie można zmieniać.';
    const fs = part.volume && part.volume.fs;
    return fs && fs !== 'NTFS' ? 'Windows zmienia rozmiar tylko partycji NTFS i bez systemu plików.' : null;
  }
  if (part.boot || part.system || part.letter === 'C') return 'To partycja, z której działa Windows.';
  return null;
}

function view(disk) { return buildSegments(disk); }

/** Sprawdza operację i nanosi ją na kopię obrazu dysków. Zwraca { snap, op, text }. */
function apply(source, raw) {
  const snap = structuredClone(source);
  const disk = snap.disks.find((d) => d.number === raw.disk) || fail('Nie ma takiego dysku. Odśwież listę.');
  if (disk.offline || disk.readOnly) fail('Dysk jest offline albo tylko do odczytu.');
  if (disk.partitions.some((p) => /5808c8aa|af9b60a0/i.test(p.gptType || '') || p.mbrType === 66)) fail('Dyski dynamiczne nie są obsługiwane.');
  const base = { type: raw.type, disk: disk.number, diskSize: disk.size, serial: String(disk.serial || '').trim(), uniqueId: String(disk.uniqueId || '').trim() };
  const where = `dysk ${disk.number}`;

  if (snap.converting) fail('Konwersja musi być jedyną operacją w kolejce.');
  if (raw.type === 'convert') return convert(snap, disk, raw, base);
  snap.dirty = true;

  if (disk.initPending) fail('Najpierw zastosuj zainicjowanie tego dysku, potem twórz partycje.');

  if (raw.type === 'init') {
    if (disk.style !== 'RAW') fail('Zainicjować można tylko dysk bez tablicy partycji.');
    const style = ['GPT', 'MBR'].includes(raw.style) ? raw.style : fail('Wybierz GPT albo MBR.');
    disk.style = style; disk.initPending = true;
    return { snap, op: { ...base, style }, text: `Zainicjuj ${where} jako ${style}` };
  }
  if (disk.style === 'RAW') fail('Najpierw zainicjuj dysk.');

  if (raw.type === 'create') {
    const offset = Math.max(MiB, Math.ceil(int(raw.offset) / MiB) * MiB), size = Math.floor(int(raw.size) / MiB) * MiB;
    const gap = view(disk).find((s) => s.free && offset >= s.offset && offset < s.offset + s.size) || fail('W tym miejscu nie ma wolnej przestrzeni.');
    if (offset < MiB || offset + size > Math.min(gap.offset + gap.size, disk.size - MiB)) fail('Partycja nie mieści się w wolnym miejscu.');
    const label = checkFs(raw.fs, raw.label, size);
    const letter = raw.letter ? checkLetter(snap, raw.letter) : null;
    const mbrType = raw.fs === 'FAT32' ? 12 : 7;
    disk.partitions.push({ number: null, offset, size, letter, pending: true, ...(disk.style === 'GPT' ? { gptType: BASIC_GPT } : { mbrType }), volume: { fs: raw.fs, label, size, free: size } });
    return { snap, op: { ...base, offset, size, fs: raw.fs, label, letter }, text: `Utwórz partycję ${raw.fs} ${fmtBytes(size)}${letter ? ` (${letter}:)` : ''} – ${where}` };
  }

  const offset = int(raw.offset);
  const seg = view(disk).find((s) => !s.free && s.offset === offset) || fail('Nie ma takiej partycji. Odśwież listę.');
  const part = disk.partitions.find((p) => p.offset === offset);
  const who = `${seg.letter ? seg.letter + ':' : (seg.volume && seg.volume.label) || 'partycja ' + fmtBytes(seg.size)} – ${where}`;
  const locked = lockReason(seg, raw.type);
  if (locked) fail(locked);
  const op = { ...base, offset, size: seg.size, guid: String(part.guid || '').trim() };

  if (raw.type === 'delete') {
    disk.partitions = disk.partitions.filter((p) => p !== part);
    if (part.letter) (snap.freed ||= []).push(part.letter);
    return { snap, op, text: `Usuń ${who} (${fmtBytes(seg.size)})` };
  }
  if (raw.type === 'format') {
    const label = checkFs(raw.fs, raw.label, seg.size);
    part.volume = { fs: raw.fs, label, size: seg.size, free: seg.size };
    part.pending = true;
    return { snap, op: { ...op, fs: raw.fs, label }, text: `Formatuj ${who} jako ${raw.fs}` };
  }
  if (raw.type === 'label') {
    const label = checkLabel(part.volume.fs, raw.label);
    if (label === (part.volume.label || '')) fail('Etykieta się nie zmienia.');
    const oldLabel = part.volume.label || '';
    part.volume.label = label; part.pending = true;
    return { snap, op: { ...op, fs: part.volume.fs, label, oldLabel }, text: `Zmień etykietę: ${who} → ${label || '(bez etykiety)'}` };
  }
  if (raw.type === 'letter') {
    const letter = raw.letter ? checkLetter(snap, raw.letter) : null;
    if (!letter && !part.letter) fail('Ta partycja nie ma litery.');
    if (part.letter) (snap.freed ||= []).push(part.letter);
    if (letter) snap.freed = (snap.freed || []).filter((l) => l !== letter);
    const old = part.letter;
    part.letter = letter; part.pending = true;
    return { snap, op: { ...op, letter, old }, text: letter ? `Nadaj literę ${letter}: – ${who}` : `Usuń literę ${old}: – ${where}` };
  }
  if (raw.type === 'resize') {
    const newSize = Math.floor(int(raw.newSize) / MiB) * MiB;
    const segs = view(disk), i = segs.findIndex((s) => !s.free && s.offset === offset);
    const next = segs[i + 1];
    const max = next && next.free ? Math.min(next.offset + next.size, disk.size - MiB) - offset : seg.size;
    const used = seg.volume && seg.volume.size ? seg.volume.size - seg.volume.free : 0;
    if (newSize > max) fail(`Najwięcej, ile się zmieści: ${fmtBytes(max)}.`);
    if (newSize < Math.max(used, 16 * MiB)) fail(`Za mały rozmiar – zajęte jest ${fmtBytes(used)}.`);
    if (Math.abs(newSize - seg.size) < MiB) fail('Rozmiar się nie zmienia.');
    part.size = newSize; part.pending = true;
    if (part.volume) { part.volume.size = newSize; part.volume.free = newSize - used; }
    return { snap, op: { ...op, newSize }, text: `${newSize > seg.size ? 'Powiększ' : 'Zmniejsz'} ${who}: ${fmtBytes(seg.size)} → ${fmtBytes(newSize)}` };
  }
  return fail('Nieznana operacja.');
}

function convert(snap, disk, raw, base) {
  if (snap.dirty) fail('Konwersja musi być jedyną operacją w kolejce. Najpierw zastosuj lub wyczyść pozostałe.');
  const style = ['GPT', 'MBR'].includes(raw.style) ? raw.style : fail('Wybierz GPT albo MBR.');
  if (disk.style === 'RAW') fail('Ten dysk nie ma tablicy partycji – zainicjuj go.');
  if (disk.style === style) fail(`Dysk ma już tablicę ${style}.`);
  const mode = disk.system || disk.boot || disk.partitions.some((p) => p.boot || p.system || p.letter === 'C') ? 'system' : 'data';
  if (mode === 'system' && style !== 'GPT') fail('Dysku, z którego działa Windows, nie można przerobić na MBR.');
  if (disk.partitions.some((p) => p.bitlocker === 'On')) fail('Na dysku działa BitLocker. Zawieś go (Panel sterowania → BitLocker → Zawieś ochronę) i spróbuj ponownie.');
  const partitions = view(disk).filter((s) => !s.free).map((s) => ({ offset: s.offset, size: s.size, letter: s.letter || null, fs: (s.volume && s.volume.fs) || '', msr: s.kind === 'msr' }));
  const from = disk.style;
  disk.style = style; snap.converting = true;
  const op = { ...base, style, mode, sector: disk.sector || 512, model: disk.model || '', partitions };
  return { snap, op, text: `Konwertuj dysk ${disk.number} z ${from} na ${style}${mode === 'system' ? ' (dysk z Windows, MBR2GPT)' : ' bez kasowania danych'}` };
}

/** Skrypt dla jednej sprawdzonej operacji. Wszystkie wartości przeszły przez apply(). */
function script(op) {
  const q = (s) => `'${String(s).replace(/['‘’‚‛]/g, "$&$&")}'`;
  const d = int(op.disk);
  const head = [
    `$ErrorActionPreference='Stop'`, `$ProgressPreference='SilentlyContinue'`, `[Console]::OutputEncoding=[System.Text.Encoding]::UTF8`,
    `try {`,
    `$d = Get-Disk -Number ${d}`,
    `if ($d.Size -ne ${int(op.diskSize)} -or ([string]$d.SerialNumber).Trim() -ne ${q(op.serial)}${op.uniqueId ? " -or ([string]$d.UniqueId).Trim() -ne " + q(op.uniqueId) : ""}) { throw 'Pod tym numerem jest teraz inny dysk. Odśwież listę.' }`,
    `if ($d.IsOffline -or $d.IsReadOnly) { throw 'Dysk jest offline albo tylko do odczytu.' }`
  ];
  const find = [
    `$p = Get-Partition -DiskNumber ${d} | Where-Object { $_.Offset -eq ${op.type === 'create' || op.type === 'init' ? 0 : int(op.offset)} }`,
    `if (-not $p) { throw 'Nie ma już tej partycji. Odśwież listę.' }`,
    `if ([math]::Abs([int64]$p.Size - [int64]${op.type === 'create' || op.type === 'init' ? 0 : int(op.size)}) -gt 2MB) { throw 'Partycja ma inny rozmiar niż przed chwilą. Odśwież listę.' }`,
    ...(op.guid ? [`if (([string]$p.Guid).Trim() -ne ${q(op.guid)}) { throw 'To już inna partycja. Odśwież listę.' }`] : []),
    `if ($p.IsSystem${op.type === 'resize' ? '' : ' -or $p.IsBoot'}) { throw 'Windows oznacza tę partycję jako systemową.' }`
  ];
  const format = (target) => `${target} | Format-Volume -FileSystem ${FS[op.fs] ? op.fs : fail('System plików.')} -NewFileSystemLabel ${q(op.label)} -Force -Confirm:$false | Out-Null`;
  let body;
  if (op.type === 'init') body = [`if ($d.PartitionStyle -ne 'RAW') { throw 'Dysk ma już tablicę partycji.' }`, `Initialize-Disk -Number ${d} -PartitionStyle ${op.style === 'MBR' ? 'MBR' : 'GPT'}`];
  else if (op.type === 'create') body = [
    `$type = if ($d.PartitionStyle -eq 'MBR') { @{ MbrType = '${op.fs === 'FAT32' ? 'FAT32' : 'IFS'}' } } else { @{} }`,
    `$p = New-Partition -DiskNumber ${d} -Offset ${int(op.offset)} -Size ${int(op.size)} @type`,
    `Start-Sleep -Milliseconds 800`,
    format(`(Get-Partition -DiskNumber ${d} -PartitionNumber $p.PartitionNumber)`),
    ...(op.letter ? [`Set-Partition -DiskNumber ${d} -PartitionNumber $p.PartitionNumber -NewDriveLetter ${op.letter}`] : [])
  ];
  else if (op.type === 'delete') body = [...find, `Remove-Partition -DiskNumber ${d} -PartitionNumber $p.PartitionNumber -Confirm:$false`];
  else if (op.type === 'format') body = [...find, format('$p')];
  else if (op.type === 'label') body = [...find,
    `$v = @($p | Get-Volume -ErrorAction Stop)`,
    `if ($v.Count -ne 1 -or $v[0].FileSystem -ne ${q(op.fs)} -or [string]$v[0].FileSystemLabel -cne ${q(op.oldLabel)}) { throw 'Wolumin się zmienił. Odśwież listę.' }`,
    `$v[0] | Set-Volume -NewFileSystemLabel ${q(op.label)} -ErrorAction Stop`,
    `if ([string]($p | Get-Volume -ErrorAction Stop).FileSystemLabel -cne ${q(op.label)}) { throw 'Nie udało się potwierdzić nowej etykiety.' }`];
  else if (op.type === 'letter') body = [...find, op.letter
    ? `Set-Partition -DiskNumber ${d} -PartitionNumber $p.PartitionNumber -NewDriveLetter ${op.letter}`
    : `Remove-PartitionAccessPath -DiskNumber ${d} -PartitionNumber $p.PartitionNumber -AccessPath '${op.old}:\\'`];
  else if (op.type === 'resize') body = [...find,
    `$s = Get-PartitionSupportedSize -DiskNumber ${d} -PartitionNumber $p.PartitionNumber`,
    `$n = [uint64]${int(op.newSize)}`,
    `if ($n -gt $s.SizeMax) { if ($n - $s.SizeMax -gt 2MB) { throw ('Windows pozwala najwyżej na ' + $s.SizeMax + ' B.') }; $n = $s.SizeMax }`,
    `if ($n -lt $s.SizeMin) { throw ('Windows pozwala zmniejszyć najwyżej do ' + $s.SizeMin + ' B (pliki, których nie da się przenieść).') }`,
    `Resize-Partition -DiskNumber ${d} -PartitionNumber $p.PartitionNumber -Size $n`];
  else fail('Nieznana operacja.');
  return [...head, ...body, `'OK'`, `} catch { 'BLAD: ' + $_.Exception.Message }`].join('\n');
}

module.exports = { apply, script, lockReason, lettersInUse, DESTRUCTIVE, FS };

