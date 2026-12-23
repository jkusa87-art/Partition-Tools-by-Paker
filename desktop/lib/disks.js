'use strict';
// Odczyt dysków przez moduł Storage w PowerShellu. Tu tylko polecenia Get-*; zapisy są w ops.js.
const { execFile } = require('child_process');
const { buildSegments, extendHint, diskNotes } = require('./layout');

const WIN_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$vols = @(Get-Volume)
$bl = @{}; foreach ($b in @(Get-BitLockerVolume)) { $bl[[string]$b.MountPoint] = [string]$b.ProtectionStatus }
$disks = @(); $errors = @()
$list = @(Get-Disk -ErrorVariable ge)
if ($ge) { $errors += [string]$ge[0] }
$allPartitions = @(Get-Partition -ErrorVariable pe)
if ($pe) { $errors += [string]$pe[0] }
foreach ($d in ($list | Sort-Object Number)) {
  $parts = @()
  foreach ($p in @($allPartitions | Where-Object { $_.DiskNumber -eq $d.Number })) {
    $v = $null
    foreach ($path in @($p.AccessPaths)) { if ($path) { $v = $vols | Where-Object { $_.Path -eq $path } | Select-Object -First 1; if ($v) { break } } }
    $letter = if ($p.DriveLetter -and [int][char]$p.DriveLetter -ne 0) { [string]$p.DriveLetter } else { $null }
    $parts += [ordered]@{
      number = $p.PartitionNumber; offset = $p.Offset; size = $p.Size; letter = $letter; type = [string]$p.Type
      gptType = [string]$p.GptType; mbrType = $p.MbrType; guid = [string]$p.Guid
      boot = [bool]$p.IsBoot; system = [bool]$p.IsSystem; active = [bool]$p.IsActive; hidden = [bool]$p.IsHidden
      bitlocker = if ($letter) { $bl["$($letter):"] } else { $null }
      volume = if ($v) { [ordered]@{ label = $v.FileSystemLabel; fs = [string]$v.FileSystem; size = $v.Size; free = $v.SizeRemaining; cluster = $v.AllocationUnitSize; health = [string]$v.HealthStatus } } else { $null }
    }
  }
  $disks += [ordered]@{
    number = $d.Number; model = [string]$d.FriendlyName; serial = ([string]$d.SerialNumber).Trim(); uniqueId = ([string]$d.UniqueId).Trim(); size = $d.Size
    style = [string]$d.PartitionStyle; bus = [string]$d.BusType; health = [string]$d.HealthStatus
    boot = [bool]$d.IsBoot; system = [bool]$d.IsSystem; readOnly = [bool]$d.IsReadOnly; offline = [bool]$d.IsOffline
    sector = $d.LogicalSectorSize; physicalSector = $d.PhysicalSectorSize; partitions = @($parts)
  }
}
$letters = @(Get-PSDrive -PSProvider FileSystem | Where-Object { $_.Name.Length -eq 1 } | ForEach-Object { $_.Name })
[ordered]@{ os = (Get-CimInstance Win32_OperatingSystem).Caption; disks = @($disks); errors = @($errors); letters = $letters } | ConvertTo-Json -Depth 6 -Compress
`;

function powershell(script, timeout = 60000) {
  const args = ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', args, { windowsHide: true, timeout, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8' }, (err, stdout) => {
      const out = String(stdout || '').trim();
      if (out) resolve(out);
      else reject(new Error(err && err.killed ? 'Windows zbyt długo nie odpowiadał.' : 'PowerShell nie zwrócił danych.'));
    });
  });
}

const arr = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);

function enrich(raw) {
  const disks = arr(raw.disks).map((d) => {
    const disk = { ...d, partitions: arr(d.partitions) };
    disk.segments = buildSegments(disk);
    disk.segments.forEach((s, i) => { if (!s.free) s.hint = extendHint(disk.segments, i); });
    disk.notes = diskNotes(disk);
    return disk;
  });
  return { os: raw.os || '', disks, errors: arr(raw.errors), letters: arr(raw.letters) };
}

async function listDisks() {
  if (process.platform !== 'win32' || process.env.PAKER_DEMO) return { ...enrich(require('./demo')), demo: true };
  const r = enrich(JSON.parse(await powershell(WIN_SCRIPT)));
  if (!r.disks.length) throw new Error(r.errors[0] || 'Windows nie zwrócił żadnego dysku. Uruchom program jako administrator.');
  return r;
}

/** Zakres rozmiarów, na jaki Windows pozwala zmienić partycję (samo zapytanie, bez zmian). */
async function supportedSize(disk, partition) {
  const d = disk, p = partition;
  if (!Number.isSafeInteger(d) || !Number.isSafeInteger(p) || d < 0 || p < 1) throw new Error('Nieprawidłowy numer partycji.');
  if (process.platform !== 'win32' || process.env.PAKER_DEMO) {
    const disk = (await listDisks()).disks.find(x => x.number === d);
    const i = disk?.segments.findIndex(x => x.number === p) ?? -1;
    if (i < 0) throw new Error('Nie ma takiej partycji.');
    const part = disk.segments[i], next = disk.segments[i + 1];
    return { min: Math.max(16 * 1024 ** 2, (part.volume?.size || 0) - (part.volume?.free || 0)), max: part.size + (next?.free ? Math.max(0, next.size - 1024 ** 2) : 0) };
  }
  const out = await powershell(`$ProgressPreference='SilentlyContinue'; try { $r = Get-PartitionSupportedSize -DiskNumber ${d} -PartitionNumber ${p} -ErrorAction Stop; @{min=$r.SizeMin;max=$r.SizeMax} | ConvertTo-Json -Compress } catch { @{error=[string]$_} | ConvertTo-Json -Compress }`, 180000);
  const r = JSON.parse(out);
  if (r.error) throw new Error(r.error);
  return r;
}

/** Wykonuje jedną sprawdzoną operację. */
async function execute(op) {
  if (process.platform !== 'win32' || process.env.PAKER_DEMO) return;
  if (op.type === 'convert') {
    const convert = require('./convert');
    if (op.mode === 'system') await runScript(convert.mbr2gptScript(op, 'convert'));
    else await convert.convertData(op, runScript);
    return;
  }
  await runScript(require('./ops').script(op));
}

/** Skrypt, który kończy się „OK” albo „BLAD: powód”. Zmniejszanie dużej partycji trwa długo. */
async function runScript(script) {
  const out = await powershell(script, 4 * 3600 * 1000);
  const last = out.split(/\r?\n/).pop();
  if (last !== 'OK') throw new Error(out.replace(/^[\s\S]*BLAD: /, ''));
}

/** Czy konwersja przejdzie – tylko odczyt. */
async function checkConvert(op) {
  if (process.platform !== 'win32' || process.env.PAKER_DEMO) return;
  const convert = require('./convert');
  if (op.mode === 'system') await runScript(convert.mbr2gptScript(op, 'validate'));
  else convert.inspect(op);
}

/** Przywrócenie tablicy partycji z pliku kopii na dysk, z którego pochodzi. */
async function restoreBackup(text) {
  const convert = require('./convert');
  const b = convert.readBackup(text);
  if (process.platform !== 'win32' || process.env.PAKER_DEMO) throw new Error('W trybie demo nie ma czego przywracać.');
  if (!String(b.serial || '').trim() && !String(b.uniqueId || '').trim()) throw new Error('Kopia nie zawiera jednoznacznego identyfikatora dysku.');
  const snapshot = await listDisks();
  if (snapshot.errors.length) throw new Error('Odczyt dysków jest niekompletny.');
  const found = snapshot.disks.filter((d) => d.size === b.diskSize && d.serial === b.serial && d.sector === b.sector && (!b.uniqueId || d.uniqueId === b.uniqueId));
  if (found.length !== 1) throw new Error(found.length ? 'Pasuje więcej niż jeden dysk – odłącz pozostałe.' : 'Nie ma podłączonego dysku, z którego pochodzi ta kopia.');
  const d = found[0];
  if (d.boot || d.system) throw new Error('To dysk z Windows – tu kopii nie przywracam.');
  await convert.restore({ disk: d.number, diskSize: d.size, serial: d.serial, uniqueId: d.uniqueId || '', sector: d.sector }, text, runScript);
  return d.number;
}

// A diagnostic target is always re-resolved from fresh Windows inventory, never from a caller-supplied path.
function resolveTarget(snapshot, target) {
  if (snapshot.errors.length) throw new Error('Odczyt dysków jest niekompletny.');
  if (snapshot.demo) throw new Error('Tryb demo: nie odczytuję sektorów prawdziwego dysku.');
  if (!Number.isSafeInteger(target?.disk) || target.disk < 0 || !Number.isSafeInteger(target?.size)) throw new Error('Nieprawidłowy dysk.');
  const d = snapshot.disks.find(x => x.number === target.disk);
  const key = target.uniqueId ? 'uniqueId' : 'serial';
  if (!d || typeof target[key] !== 'string' || !target[key].trim() || d[key] !== target[key] || d.size !== target.size || snapshot.disks.filter(x => x[key] === target[key]).length !== 1) throw new Error('Nie można potwierdzić tożsamości dysku.');
  return d;
}
async function checkHealth(target) {
  const d=resolveTarget(await listDisks(),target);
  const health=require('./health');
  try { return health.parseResult(JSON.parse(await powershell(health.makeScript(d),45000))); }
  catch(e) { return {available:false,counters:{},reason:String(e.message||e).slice(0,500)}; }
}
async function scanDisk(target,mode,signal,progress) {
  const d=resolveTarget(await listDisks(),target);
  if(d.offline) throw new Error('Dysk jest offline.');
  const surface=require('./surface'); surface.plan(d.size,d.sector,mode);
  if(signal?.aborted) return {mode,status:'cancelled',diskSize:d.size,readBytes:0,plannedBytes:surface.plan(d.size,d.sector,mode).bytes,blocksRead:0,elapsedMs:0};
  const file=await require('node:fs/promises').open(`\\\\.\\PhysicalDrive${d.number}`,'r');
  let result;
  try {
    const buffer=Buffer.alloc(surface.BLOCK);
    result=await surface.scanSurface({size:d.size,sector:d.sector,mode,signal,progress,read:async(offset,length)=>(await file.read(buffer,0,length,offset)).bytesRead});
  } finally { await file.close(); }
  if(result.status==='completed') { try { resolveTarget(await listDisks(),target); } catch(e) { result={...result,status:'identity-changed',error:String(e.message||e)}; } }
  return result;
}
// Allow only a local, regular directory on a mounted drive letter. Reject reparse
// points/junctions (including mounted volumes) instead of guessing the backing disk.
async function imageDirectory(output,extension='img') {
  const path=require('node:path').win32, fs=require('node:fs/promises');
  if(typeof output!=='string'||! /^[A-Za-z]:\\/.test(output)||!output.toLowerCase().endsWith('.'+extension)||/[<>"|?*:\x00-\x1f]/.test(output.slice(2)))throw Error('Wybierz lokalny plik .'+extension+'.');
  const full=path.resolve(output),parent=path.dirname(full),real=await fs.realpath(parent);
  if(/^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(path.basename(full)))throw Error('Niedozwolona nazwa pliku.');
  if(!/^[A-Za-z]:\\/.test(real)||path.normalize(parent).toUpperCase()!==path.normalize(real).toUpperCase())throw Error('Folder docelowy nie może być przekierowaniem ani punktem montowania.');
  for(let p=parent;;p=path.dirname(p)) {const st=await fs.lstat(p);if(!st.isDirectory()||st.isSymbolicLink())throw Error('Folder docelowy nie może być przekierowaniem ani punktem montowania.');if(path.dirname(p)===p)break;}
  return {file:full,letter:full[0].toUpperCase()};
}
async function imageDisk(target,output,signal,progress) {
  const policy=require('./image-target'),fs=require('node:fs/promises'),image=require('./image');
  const initial=await listDisks(),source=policy.assertSource(resolveTarget(initial,target));
  const dir=await imageDirectory(output),dest=policy.assertDestination(initial,source,dir.letter);
  const h=await fs.open(`\\\\.\\PhysicalDrive${source.number}`,'r');
  const buffer=Buffer.alloc(image.CHUNK);
  try {
    return await image.createImage({size:source.size,sector:source.sector,output:dir.file,signal,progress,metadata:{model:source.model||'',serial:source.serial||'',uniqueId:source.uniqueId||'',disk:source.number},
      read:async(offset,length)=>{const r=await h.read(buffer,0,length,offset);return buffer.subarray(0,r.bytesRead);},
      beforePublish:async()=>{
        const now=await listDisks();const current=policy.assertSource(resolveTarget(now,target));
        const again=await imageDirectory(dir.file),actual=policy.assertDestination(now,current,again.letter,false);
        if(!require('node:util').isDeepStrictEqual(dest,actual)||again.file!==dir.file)throw Error('Dysk docelowy lub źródłowy zmienił tożsamość.');
      }
    });
  } finally {await h.close();}
}
// A new folder contains independent, verified .pimg files; not a whole-disk RAW.
async function imagePartitions(target,selection,folder,signal,progress){
  const path=require('node:path').win32,fs=require('node:fs/promises');
  const policy=require('./image-target'),part=require('./partition-image'),same=require('node:util').isDeepStrictEqual;
  const initial=await listDisks(),source=resolveTarget(initial,target),layout=part.plan(source,selection);
  if(target.sector!==source.sector||target.style!==source.style)throw Error('Geometria dysku zmieniła się. Odśwież dyski.');
  if(typeof folder!=='string'||! /^[A-Za-z]:\\/.test(folder))throw Error('Wybierz folder lokalny.');
  const base=await imageDirectory(path.join(folder,'partition.pimg'),'pimg');
  const dest=policy.assertDestination(initial,source,base.letter,true,layout.size);
  if(signal?.aborted)return {status:'cancelled',results:[],pending:layout.ranges.map(x=>x.number),size:layout.size,copied:0,verified:0};
  const output=path.join(path.dirname(base.file),'paker-partitions-'+require('node:crypto').randomUUID());
  await fs.mkdir(output);
  const created=await fs.lstat(output,{bigint:true});
  const check=async()=>{
    const now=await listDisks(),current=resolveTarget(now,target);
    if(source.serial!==current.serial||source.uniqueId!==current.uniqueId||source.offline!==current.offline||source.readOnly!==current.readOnly||!same(layout,part.plan(current,selection)))throw Error('Dysk lub partycje zmieniły tożsamość.');
    const again=await imageDirectory(path.join(output,'partition.pimg'),'pimg');
    const actual=policy.assertDestination(now,current,again.letter,false,layout.size);
    const currentFolder=await fs.lstat(output,{bigint:true});
    if(!same(dest,actual)||path.dirname(again.file)!==output||!currentFolder.isDirectory()||created.dev!==currentFolder.dev||created.ino!==currentFolder.ino)throw Error('Dysk docelowy zmienił tożsamość.');
  };
  await check();
  // Only a read handle is opened, and every range is bounded to the confirmed layout.
  const h=await fs.open(`\\\\.\\PhysicalDrive${source.number}`,'r'),buf=Buffer.alloc(require('./image').CHUNK);
  try{
    await check();
    const result=await part.captureSet({source,selection,folder:output,signal,progress,check,read:async(offset,length)=>{const r=await h.read(buf,0,length,offset);return buf.subarray(0,r.bytesRead);}});
    return {...result,folder:output};
  }finally{await h.close();}
}
let copier=null;
const copyJob=()=>copier||(copier=require('./copy-job').create({listDisks,resolveTarget,imageDirectory,powershell,notes:require('node:path').join(process.env.PAKER_NOTES||require('node:os').tmpdir(),'paker-migawki.json')}));
const restoreJob=journal=>require('./restore-job').create({listDisks,resolveTarget,imageDirectory,runScript,journal});
async function convertToVhd(source,output,expected,signal,progress){
  const vhd=require('./fixed-vhd'),policy=require('./vhd-target');
  const dir=await imageDirectory(output,'vhd');const initial=await listDisks(),dest=policy.assertVhdDestination(initial,dir.letter,expected.size+vhd.FOOTER);
  return vhd.createFixedVhd({source,output:dir.file,expected,signal,progress,beforePublish:async()=>{
    const again=await imageDirectory(dir.file,'vhd'),now=await listDisks(),actual=policy.assertVhdDestination(now,again.letter,expected.size+vhd.FOOTER,false);
    if(again.file!==dir.file||!require('node:util').isDeepStrictEqual(dest,actual))throw Error('Dysk docelowy zmienił tożsamość.');
  }});
}
async function restorePartitionToVhd(source,output,expected,signal,progress){
  const part=require('./partition-vhd'),policy=require('./vhd-target');
  const dir=await imageDirectory(output,'vhd');const initial=await listDisks(),bytes=expected.virtualSize+512,dest=policy.assertVhdDestination(initial,dir.letter,bytes);
  return part.createPartitionVhd({source,output:dir.file,expected,signal,progress,beforePublish:async()=>{
    const again=await imageDirectory(dir.file,'vhd'),now=await listDisks(),actual=policy.assertVhdDestination(now,again.letter,bytes,false);
    if(again.file!==dir.file||!require('node:util').isDeepStrictEqual(dest,actual))throw Error('Dysk docelowy zmienił tożsamość.');
  }});
}
async function nativeProbeDisk(target){
  const before=resolveTarget(await listDisks(),target),probe=require('./native-disk-probe');
  const raw=JSON.parse(await powershell(probe.makeScript(before.number),45000));const result=probe.validateProbe(raw,before.number);
  const after=resolveTarget(await listDisks(),target);
  if(before.sector!==after.sector||before.style!==after.style||before.offline!==after.offline||before.readOnly!==after.readOnly||before.boot!==after.boot||before.system!==after.system||before.serial!==after.serial||before.uniqueId!==after.uniqueId||!require('node:util').isDeepStrictEqual(before.partitions,after.partitions))throw Error('Dysk zmienił się podczas odczytu uchwytu.');
  return result;
}
async function inspectRestorePlan(target,source,signal,progress){
  const plan=require('./restore-plan'),reader=require('./image-reader');const d=resolveTarget(await listDisks(),target);
  if(d.boot||d.system||d.partitions?.some(p=>p.boot||p.system))return plan.evaluate(d,null,null,null);
  const expected=plan.diskReasons(d);const image=await reader.inspectImage(source,{sectorChoice:'auto',verify:expected.length===0,signal,progress});
  if(image.status==='cancelled')return {status:'cancelled',writeEnabled:false};
  let native=null,probeError=null;
  try{native=await nativeProbeDisk(target);}catch(e){probeError=String(e.message||e).slice(0,500);}
  if(signal?.aborted)return {status:'cancelled',writeEnabled:false};
  const now=resolveTarget(await listDisks(),target);
  if(d.serial!==now.serial||d.uniqueId!==now.uniqueId||d.size!==now.size||d.sector!==now.sector||d.style!==now.style||d.offline!==now.offline||d.readOnly!==now.readOnly||d.boot!==now.boot||d.system!==now.system||!require('node:util').isDeepStrictEqual(d.partitions,now.partitions))throw Error('Dysk zmienił się podczas sprawdzania planu.');
  // Recheck the file fingerprint without changing it after the potentially slow native probe.
  const held=await reader.openImage(source,image.fingerprint);try{await reader.stable(source,held.handle,held.stat);}finally{await held.handle.close();}
  return plan.evaluate(now,image,native,probeError);
}
async function browseVolume(target) {
  const d=resolveTarget(await listDisks(), target);
  const p=d.partitions.find(p=>p.offset===target.offset && p.letter===target.letter);
  if(d.offline || !p || !/^[A-Z]$/.test(p.letter||'') || p.hidden) throw new Error('Wolumin nie jest dostępny.');
  return `${p.letter}:\\`;
}
async function checkTable(target) {
  const d = resolveTarget(await listDisks(), target);
  if (d.offline || !['GPT','MBR'].includes(d.style)) throw new Error('Dysk jest offline lub nie ma obsługiwanej tablicy.');
  const file = require('./convert').openDisk(`\\\\.\\PhysicalDrive${d.number}`, d.sector, 'r');
  try { return require('./diagnostics').inspectTable(d, (lba, count) => file.read(lba, count)); }
  finally { file.close(); }
}

module.exports = { copyJob, restoreJob, listDisks, supportedSize, checkTable, checkHealth, scanDisk, imageDisk, imagePartitions, convertToVhd, restorePartitionToVhd, nativeProbeDisk, inspectRestorePlan, browseVolume, resolveTarget, execute, checkConvert, restoreBackup, enrich, WIN_SCRIPT };

