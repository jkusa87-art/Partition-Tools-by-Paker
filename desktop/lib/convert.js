'use strict';
// Konwersja MBR/GPT. Dysk z Windows: tylko MBR → GPT przez MBR2GPT. Dysk z danymi: nowa tablica partycji,
// partycje zostają w tych samych sektorach. Przed zapisem kopia starej tablicy; przy błędzie wraca sama.
const fs = require('fs');
const os = require('os');
const path = require('path');
const table = require('./table');

const fail = (m) => { throw new Error(m); };
const int = (x) => (Number.isSafeInteger(x) && x >= 0 ? x : fail('Nieprawidłowa liczba.'));
let backupDir = path.join(os.tmpdir(), 'PartitionTools-kopie');
const setBackupDir = (d) => { backupDir = d; };

const q = (s) => `'${String(s).replace(/['‘’‚‛]/g, '$&$&')}'`;
const wrap = (op, body) => [
  `$ErrorActionPreference='Stop'`, `$ProgressPreference='SilentlyContinue'`, `[Console]::OutputEncoding=[System.Text.Encoding]::UTF8`,
  `try {`,
  `$d = Get-Disk -Number ${int(op.disk)}`,
  `if ($d.Size -ne ${int(op.diskSize)} -or ([string]$d.SerialNumber).Trim() -ne ${q(op.serial)}${op.uniqueId ? " -or ([string]$d.UniqueId).Trim() -ne " + q(op.uniqueId) : ""}) { throw 'Pod tym numerem jest teraz inny dysk. Odśwież listę.' }`,
  ...body, `'OK'`, `} catch { 'BLAD: ' + $_.Exception.Message }`
].join('\n');

function mbr2gptScript(op, mode) {
  const n = int(op.disk);
  return wrap(op, [
    `if ($d.PartitionStyle -ne 'MBR') { throw 'Dysk nie jest w układzie MBR.' }`,
    `$exe = Join-Path $env:SystemRoot 'System32\\mbr2gpt.exe'`,
    `if (-not (Test-Path $exe)) { throw 'W tym Windows nie ma narzędzia MBR2GPT.' }`,
    `$logs = Join-Path $env:TEMP 'paker-mbr2gpt'; New-Item -ItemType Directory -Force -Path $logs | Out-Null`,
    `Remove-Item (Join-Path $logs 'setuperr.log') -ErrorAction SilentlyContinue`,
    `function Run($what) {`,
    `  $ErrorActionPreference = 'Continue'`,
    `  & $exe $what /disk:${n} /allowFullOS /logs:$logs | Out-Null`,
    `  if ($LASTEXITCODE -ne 0) {`,
    `    $why = (Get-Content (Join-Path $logs 'setuperr.log') -Tail 3 -ErrorAction SilentlyContinue) -join ' '`,
    `    throw ('MBR2GPT odmówił (' + $what + ', kod ' + $LASTEXITCODE + '). ' + $why)`,
    `  }`,
    `}`,
    `Run '/validate'`,
    ...(mode === 'convert' ? [`Run '/convert'`] : [])
  ]);
}

const offlineScript = (op, off) => wrap(op, off
  ? [`Set-Disk -Number ${int(op.disk)} -IsOffline $true`, `Start-Sleep -Milliseconds 800`]
  : [`Set-Disk -Number ${int(op.disk)} -IsOffline $false`, `Set-Disk -Number ${int(op.disk)} -IsReadOnly $false`, `Update-Disk -Number ${int(op.disk)}`, `Start-Sleep -Seconds 3`]);

/** Sprawdza, że Windows widzi wszystkie partycje w tych samych miejscach, i przywraca litery. */
function verifyScript(op, style, parts, letters) {
  const n = int(op.disk);
  return wrap(op, [
    `$want = @(${parts.map((p) => int(p.offset)).join(',')})`,
    `$have = @()`,
    `for ($i = 0; $i -lt 10; $i++) { $d = Get-Disk -Number ${n}; $have = @(Get-Partition -DiskNumber ${n} -ErrorAction SilentlyContinue | ForEach-Object { [int64]$_.Offset }); if ($d.PartitionStyle -eq '${style === 'MBR' ? 'MBR' : 'GPT'}' -and -not @($want | Where-Object { $have -notcontains $_ }).Count) { break }; Update-Disk -Number ${n}; Start-Sleep -Seconds 1 }`,
    `if ($d.PartitionStyle -ne '${style === 'MBR' ? 'MBR' : 'GPT'}') { throw 'Windows nie widzi nowej tablicy partycji.' }`,
    `if (@($want | Where-Object { $have -notcontains $_ }).Count) { throw 'Po zmianie Windows nie widzi wszystkich partycji.' }`,
    // najpierw zwalniamy litery nadane automatycznie, potem przywracamy poprzednie
    `foreach ($p in @(Get-Partition -DiskNumber ${n} | Where-Object { $_.DriveLetter -and [int][char]$_.DriveLetter -ne 0 })) { Remove-PartitionAccessPath -DiskNumber ${n} -PartitionNumber $p.PartitionNumber -AccessPath ($p.DriveLetter + ':\\') -ErrorAction SilentlyContinue }`,
    ...letters.map((l) => `$p = Get-Partition -DiskNumber ${n} | Where-Object { $_.Offset -eq ${int(l.offset)} }; if ($p) { Set-Partition -DiskNumber ${n} -PartitionNumber $p.PartitionNumber -NewDriveLetter ${/^[A-Z]$/.test(l.letter) ? l.letter : fail('Litera.')} }`)
  ]);
}

// ───────── dostęp do sektorów ─────────
function openDisk(file, sector, flags) {
  const fd = fs.openSync(file, flags);
  return {
    read(lba, count) {
      const b = Buffer.alloc(count * sector);
      if (fs.readSync(fd, b, 0, b.length, lba * sector) !== b.length) fail('Nie udało się odczytać dysku.');
      return b;
    },
    write(lba, data) { if (fs.writeSync(fd, data, 0, data.length, lba * sector) !== data.length) fail('Nie udało się zapisać na dysku.'); },
    flush() { fs.fsyncSync(fd); },
    close() { fs.closeSync(fd); }
  };
}

const defaults = { open: (disk, sector, flags) => openDisk(`\\\\.\\PhysicalDrive${int(disk)}`, sector, flags) };
const geometry = (op) => {
  const sector = [512, 4096].includes(op.sector) ? op.sector : fail('Nietypowy rozmiar sektora.');
  return { sector, total: int(op.diskSize) / sector };
};

/** Odczyt tablicy z dysku i porównanie z tym, co pokazuje Windows. Niczego nie zapisuje. */
function inspect(op, open = defaults.open) {
  const { sector, total } = geometry(op);
  const d = open(op.disk, sector, 'r');
  try {
    const current = table.parse((l, c) => d.read(l, c), sector, total);
    const seen = current.parts.filter((p) => p.type !== table.GUID.msr).map((p) => `${p.start * sector}:${p.sectors * sector}`).sort();
    const win = op.partitions.filter((p) => !p.msr).map((p) => `${p.offset}:${p.size}`).sort();
    if (seen.join() !== win.join()) fail('Tablica na dysku nie zgadza się z tym, co pokazuje Windows. Nic nie zmieniam.');
    const parts = table.plan(current, op.style, sector, total, (start) => (op.partitions.find((p) => p.offset === start * sector) || {}).fs || '');
    return { sector, total, parts };
  } finally { d.close(); }
}

function saveBackup(op, d, sector, total) {
  fs.mkdirSync(backupDir, { recursive: true });
  const file = path.join(backupDir, `dysk-${new Date().toISOString().replace(/[:.]/g, '-')}.ptbak`);
  const areas = table.backupAreas(sector, total).map((a) => ({ lba: a.lba, data: d.read(a.lba, a.count).toString('base64') }));
  const letters = op.partitions.filter((p) => p.letter).map((p) => ({ offset: p.offset, letter: p.letter }));
  const body = { app: 'Partition Tools by Paker', version: 1, model: op.model || '', serial: op.serial, uniqueId: op.uniqueId || '', diskSize: op.diskSize, sector, style: op.style === 'GPT' ? 'MBR' : 'GPT', offsets: op.partitions.map((p) => p.offset), letters, areas };
  fs.writeFileSync(file, JSON.stringify(body), { flag: 'wx' });
  return file;
}

function readBackup(text) {
  let b;
  try { b = JSON.parse(text); } catch { fail('To nie jest kopia tablicy partycji.'); }
  const ok = b && b.app === 'Partition Tools by Paker' && b.version === 1 && [512, 4096].includes(b.sector) && ['MBR', 'GPT'].includes(b.style) &&
    Number.isSafeInteger(b.diskSize) && Array.isArray(b.areas) && Array.isArray(b.offsets) && Array.isArray(b.letters);
  if (!ok) fail('To nie jest kopia tablicy partycji.');
  // tylko obszary, które konwersja mogła nadpisać – nic poza nimi nie wolno zapisać
  const allowed = table.backupAreas(b.sector, b.diskSize / b.sector);
  const areas = b.areas.map((a, i) => {
    const data = Buffer.from(String(a.data), 'base64');
    if (!allowed[i] || a.lba !== allowed[i].lba || data.length !== allowed[i].count * b.sector) fail('Kopia jest uszkodzona.');
    return { lba: a.lba, data };
  });
  if (areas.length !== allowed.length) fail('Kopia jest uszkodzona.');
  return { ...b, areas };
}

/** Zapis sektorów przy dysku odłączonym (offline), potem ponowne podłączenie. */
async function writeOffline(op, writes, ps, open, sector, before) {
  await ps(offlineScript(op, true));
  try {
    const d = open(op.disk, sector, 'r+');
    try {
      if (before) before(d);
      for (const w of writes) d.write(w.lba, w.data);
      d.flush();
    } finally { d.close(); }
  } finally { await ps(offlineScript(op, false)); }
}

/** Konwersja dysku z danymi. ps(skrypt) uruchamia PowerShell i rzuca błędem, gdy skrypt zawiedzie. */
async function convertData(op, ps, open = defaults.open) {
  const { sector, total, parts } = inspect(op, open);
  const writes = table.build(op.style, parts, sector, total);
  let backup = null;
  try {
    await writeOffline(op, writes, ps, open, sector, (d) => { backup = saveBackup(op, d, sector, total); });
    const offsets = parts.map((p) => ({ offset: p.start * sector }));
    await ps(verifyScript(op, op.style, offsets, op.partitions.filter((p) => p.letter && offsets.some((o) => o.offset === p.offset))));
  } catch (e) {
    if (!backup) throw e;
    try { await restore(op, fs.readFileSync(backup, 'utf8'), ps, open); }
    catch (r) { fail(`${e.message} Nie udało się też przywrócić starej tablicy (${r.message}). NIE formatuj dysku. Kopia: ${backup}`); }
    fail(`${e.message} Przywrócona została poprzednia tablica partycji.`);
  }
  return backup;
}

/** Przywraca tablicę z kopii na wskazany dysk (musi się zgadzać rozmiar, numer seryjny i sektor). */
async function restore(op, text, ps, open = defaults.open) {
  const b = readBackup(text);
  if (b.diskSize !== op.diskSize || b.serial !== op.serial || b.sector !== op.sector || (b.uniqueId && b.uniqueId !== op.uniqueId)) fail('Ta kopia pochodzi z innego dysku.');
  await writeOffline(op, b.areas, ps, open, b.sector);
  await ps(verifyScript(op, b.style, b.offsets.map((offset) => ({ offset })), b.letters));
}

module.exports = { convertData, restore, inspect, readBackup, mbr2gptScript, offlineScript, verifyScript, openDisk, setBackupDir };
