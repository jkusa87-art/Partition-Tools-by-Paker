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
const convert = require('../desktop/lib/convert');
const backups = path.join(os.tmpdir(), 'paker-kopie');
fs.rmSync(backups, { recursive: true, force: true });
convert.setBackupDir(backups);

const M = 1024 * 1024;
const SIZES = [3111, 2222, 1777, 1333, 93, 107];
const testDir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'paker-vhd-'));
const files = SIZES.map((s) => path.join(testDir, `paker-${s}.vhd`));
const attached = new Map();
const quote = v => `'${String(v).replace(/'/g, "''")}'`;
const ps = body => execFileSync('powershell.exe', ['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from("$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; "+body,'utf16le').toString('base64')],{encoding:'utf8',timeout:120000}).trim();
const mount = (f,readOnly=false) => {
  const real=fs.realpathSync.native(f);const out=ps(`$p=${quote(real)}; $i=Mount-DiskImage -ImagePath $p -StorageType VHD -Access ${readOnly?'ReadOnly':'ReadWrite'} -NoDriveLetter -PassThru; $d=@($i | Get-Disk); if($d.Count -ne 1 -or [string]$d[0].BusType -ne 'File Backed Virtual'){throw 'Nie można jednoznacznie ustalić zamontowanego VHD'}; @{number=[int]$d[0].Number;size=[int64]$d[0].Size;readOnly=[bool]$d[0].IsReadOnly} | ConvertTo-Json -Compress`);
  const info=JSON.parse(out);attached.set(f,info.number);if(readOnly)assert.ok(info.readOnly);return info;
};
const unmount = f => {
  if(!fs.existsSync(f))return;const real=fs.realpathSync.native(f);
  ps(`$p=${quote(real)}; $i=Get-DiskImage -ImagePath $p -StorageType VHD; if($i.Attached){Dismount-DiskImage -InputObject $i}; $after=Get-DiskImage -ImagePath $p -StorageType VHD; if($after.Attached){throw 'VHD nadal jest dołączony'}`);attached.delete(f);
};
const diskpart = (lines) => {
  const f = path.join(testDir, 'diskpart.txt');
  fs.writeFileSync(f, lines.join('\r\n'));
  try { return execFileSync('diskpart.exe', ['/s', f], { encoding: 'utf8' }); }
  catch (e) { console.log(lines.join(' | '), '\n', e.stdout); throw e; }
};

(async () => {
  files.forEach((f,i)=>{diskpart([`create vdisk file="${f}" maximum=${SIZES[i]} type=expandable`]);const d=mount(f);assert.strictEqual(d.size,SIZES[i]*M);});
  const q = createQueue({ read: disks.listDisks, execute: disks.execute });
  let state = await q.load();
  const testDisk = (mb) => {
    const number=attached.get(files[SIZES.indexOf(mb)]);
    const d = state.disks.find((x) => x.number===number && x.bus === 'File Backed Virtual' && x.size === mb * M);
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

  console.log('zmiana etykiety, zachowanie danych i weryfikacja tablicy');
  await apply(SIZES[0], [{ type: 'label', offset: start, label: 'Dane testowe' }]);
  assert.strictEqual(byLetter('T').volume.label, 'Dane testowe'); same('T');
  const gd = testDisk(SIZES[0]);
  const inspected = await disks.checkTable({disk:gd.number, serial:gd.serial,uniqueId:gd.uniqueId,size:gd.size});
  assert.strictEqual(inspected.style, 'GPT'); same('T');
  console.log('liczniki kondycji i test odczytu VHD');
  const target={disk:gd.number,serial:gd.serial,uniqueId:gd.uniqueId,size:gd.size};
  const health=await disks.checkHealth(target);
  assert.strictEqual(typeof health.available,'boolean'); assert.ok(health.counters && typeof health.counters==='object');
  // Virtual disks often do not expose SMART; that must be reported honestly.
  const scan=await disks.scanDisk(target,'quick',new AbortController().signal);
  assert.strictEqual(scan.status,'completed',JSON.stringify(scan)); assert.strictEqual(scan.blocksRead,32); assert.ok(scan.readBytes<gd.size); same('T');
  const stopped=new AbortController(); stopped.abort();
  assert.strictEqual((await disks.scanDisk(target,'full',stopped.signal)).status,'cancelled');
  assert.strictEqual(await disks.browseVolume({...target,offset:start,letter:'T'}),'T:\\');
  same('T');


  console.log('obraz i weryfikacja małego VHD na innym testowym VHD');
  await apply(SIZES[4],[{type:'init',style:'MBR'}]);
  await apply(SIZES[4],[{type:'create',offset:M,size:64*M,fs:'NTFS',label:'IMAGE',letter:'R'}]);
  fs.writeFileSync('R:\\image-test.bin',Buffer.alloc(1024*1024,0x71));
  const srcDisk=testDisk(SIZES[4]);
  diskpart([`select disk ${srcDisk.number}`,'attributes disk set readonly']);state=await q.load();
  const stable=testDisk(SIZES[4]);assert.ok(stable.readOnly);
  const imagePath='T:\\paker-test.img';const sourceTarget={disk:stable.number,serial:stable.serial,uniqueId:stable.uniqueId,size:stable.size};
  const im=await disks.imageDisk(sourceTarget,imagePath,new AbortController().signal);
  assert.strictEqual(im.status,'completed',JSON.stringify(im));assert.strictEqual(fs.statSync(imagePath).size,stable.size);
  assert.strictEqual(require('crypto').createHash('sha256').update(fs.readFileSync(imagePath)).digest('hex'),im.sha256);
  assert.ok(fs.readFileSync('R:\\image-test.bin').equals(Buffer.alloc(1024*1024,0x71)));same('T');
  const reader=require('../desktop/lib/image-reader');const info=await reader.inspectImage(imagePath);
  assert.strictEqual(info.hashStatus,'match');assert.strictEqual(info.sha256,im.sha256);assert.strictEqual(info.sector,stable.sector);
  assert.strictEqual(info.layout.style,stable.style);assert.strictEqual(info.layout.parts.length,stable.segments.filter(s=>!s.free).length);
  const preview=await reader.readHex(imagePath,info.fingerprint,0);assert.strictEqual(preview.length,512);assert.ok(preview.hex.includes('000000000000'));
  console.log('obrazy wybranych partycji MBR z oddzielnego VHD tylko do odczytu');
  const range=stable.segments.find(p=>p.letter==='R');
  assert.ok(range);
  const scope={...sourceTarget,sector:stable.sector,style:stable.style};
  // Explicitly check that only a different virtual test disk is used as the output.
  await assert.rejects(disks.imagePartitions(scope,[range],'R:\\',new AbortController().signal),/inny dysk/);
  const batch=await disks.imagePartitions(scope,[range],'T:\\',new AbortController().signal);
  const partitionVhdPath='T:\\paker-partition-restored.vhd';let partitionVhdResult;
  try{
    assert.strictEqual(batch.status,'completed',JSON.stringify(batch));assert.strictEqual(batch.results.length,1);
    const item=batch.results[0],manifest=JSON.parse(fs.readFileSync(item.manifest,'utf8'));
    assert.strictEqual(manifest.format,'paker-raw-partition-v1');assert.strictEqual(manifest.source.partition.offset,range.offset);
    assert.strictEqual(manifest.source.partition.size,range.size);
    const partition=fs.readFileSync(item.file),raw=fs.readFileSync(imagePath);
    assert.ok(partition.equals(raw.subarray(range.offset,range.offset+range.size)));
    assert.strictEqual(require('crypto').createHash('sha256').update(partition).digest('hex'),item.sha256);
    const pv=require('../desktop/lib/partition-vhd');const preparedPartition=await pv.prepareSource(item.file);
    partitionVhdResult=await disks.restorePartitionToVhd(item.file,partitionVhdPath,preparedPartition,new AbortController().signal);
    assert.strictEqual(partitionVhdResult.status,'completed',JSON.stringify(partitionVhdResult));assert.strictEqual(partitionVhdResult.payloadSha256,item.sha256);
    assert.strictEqual(require('crypto').createHash('sha256').update(fs.readFileSync(partitionVhdPath)).digest('hex'),partitionVhdResult.sha256);
    assert.ok(fs.readFileSync('R:\\image-test.bin').equals(Buffer.alloc(M,0x71)));same('T');
  }finally{if(batch.folder)fs.rmSync(batch.folder,{recursive:true,force:true});}
  console.log('natywny odczyt uchwytu i plan przywracania na oddzielnym VHD offline');
  const probe=await disks.nativeProbeDisk(sourceTarget);assert.strictEqual(probe.number,stable.number);assert.strictEqual(probe.size,stable.size);assert.strictEqual(probe.sector,stable.sector);assert.strictEqual(probe.readOnly,true);
  const planFile=path.join(testDir,'restore-plan-target.vhd');
  try{
    diskpart([`create vdisk file="${planFile}" maximum=${SIZES[4]} type=expandable`]);const targetMount=mount(planFile);
    const real=fs.realpathSync.native(planFile);
    ps(`$d=@(Get-DiskImage -ImagePath ${quote(real)} -StorageType VHD | Get-Disk); if($d.Count -ne 1 -or $d[0].Number -ne ${targetMount.number} -or [string]$d[0].BusType -ne 'File Backed Virtual' -or $d[0].Size -ne ${SIZES[4]*M}){throw 'Niezgodny cel testowy'}; Set-Disk -Number $d[0].Number -IsOffline $true`);
    state=await q.load();const targetDisk=state.disks.find(d=>d.number===targetMount.number&&d.bus==='File Backed Virtual'&&d.size===SIZES[4]*M);assert.ok(targetDisk);assert.ok(targetDisk.offline);assert.strictEqual(targetDisk.style,'RAW');
    const targetPlan={disk:targetDisk.number,size:targetDisk.size,serial:targetDisk.serial,uniqueId:targetDisk.uniqueId};
    const checked=await disks.inspectRestorePlan(targetPlan,imagePath,new AbortController().signal);assert.strictEqual(checked.writeEnabled,false);assert.strictEqual(checked.source.hashStatus,'match');assert.ok(checked.native,JSON.stringify(checked));assert.strictEqual(checked.native.offline,true);assert.strictEqual(checked.native.readOnly,false);assert.strictEqual(checked.native.size,targetDisk.size);
    assert.ok(checked.status==='checked'||checked.status==='blocked');if(checked.status==='blocked')assert.ok(checked.reasons.every(x=>x==='IDENTITY'),JSON.stringify(checked));
    state=await q.load();assert.strictEqual(state.disks.find(d=>d.number===targetDisk.number).style,'RAW');assert.ok(state.disks.find(d=>d.number===targetDisk.number).offline);
    assert.ok(fs.readFileSync('R:\\image-test.bin').equals(Buffer.alloc(M,0x71)));same('T');
  }finally{unmount(planFile);if(fs.existsSync(planFile))fs.unlinkSync(planFile);state=await q.load();}
  console.log('przywrócenie RAW do nowego VHD i odczyt tylko do odczytu po dołączeniu przez Windows');
  const fixed=require('../desktop/lib/fixed-vhd'),vhdPath='T:\\paker-restored.vhd';
  const prepared=await fixed.prepareSource(imagePath);const clone=await disks.convertToVhd(imagePath,vhdPath,prepared,new AbortController().signal);
  assert.strictEqual(clone.status,'completed',JSON.stringify(clone));assert.strictEqual(clone.payloadSha256,im.sha256);assert.strictEqual(fs.statSync(vhdPath).size,stable.size+512);
  assert.strictEqual(require('crypto').createHash('sha256').update(fs.readFileSync(vhdPath)).digest('hex'),clone.sha256);
  // Detach the original test VHD first: the restored disk has its exact identifiers.
  unmount(files[4]);state=await q.load();
  assert.ok(!state.disks.some(x=>x.bus==='File Backed Virtual'&&x.size===SIZES[4]*M));
  console.log('przywrócenie zweryfikowanej partycji NTFS do nowego VHD i odczyt kontrolnego pliku');
  try{
    const mounted=mount(partitionVhdPath,true);state=await q.load();
    const restored=state.disks.find(d=>d.number===mounted.number&&d.bus==='File Backed Virtual');assert.ok(restored);assert.strictEqual(restored.readOnly,true);assert.strictEqual(restored.style,'MBR');assert.strictEqual(restored.sector,512);
    const p=restored.segments.find(p=>!p.free&&p.offset===range.offset);assert.ok(p);assert.strictEqual(p.size,range.size);
    const fd=fs.openSync(`\\\\.\\PhysicalDrive${restored.number}`,'r');
    try{const hash=require('crypto').createHash('sha256'),buf=Buffer.alloc(M);for(let pos=0;pos<range.size;pos+=M){const n=Math.min(M,range.size-pos);assert.strictEqual(fs.readSync(fd,buf,0,n,range.offset+pos),n);hash.update(buf.subarray(0,n));}assert.strictEqual(hash.digest('hex'),partitionVhdResult.payloadSha256);}
    finally{fs.closeSync(fd);}
    // Only the freshly created, path-bound test VHD may receive a temporary drive letter.
    ps(`$d=@(Get-DiskImage -ImagePath ${quote(fs.realpathSync.native(partitionVhdPath))} -StorageType VHD | Get-Disk);if($d.Count -ne 1 -or $d[0].Number -ne ${restored.number} -or [string]$d[0].BusType -ne 'File Backed Virtual' -or -not $d[0].IsReadOnly){throw 'Niezgodny cel testowy'};$p=@(Get-Partition -DiskNumber $d[0].Number | Where-Object Offset -eq ${range.offset});if($p.Count -ne 1 -or $p[0].Size -ne ${range.size}){throw 'Niezgodna partycja'};if($p[0].DriveLetter -ne 'R'){if(Get-Partition -DriveLetter R -ErrorAction SilentlyContinue){throw 'R jest zajęte'};Add-PartitionAccessPath -DiskNumber $d[0].Number -PartitionNumber $p[0].PartitionNumber -AccessPath 'R:\\'}; $r=@(Get-Partition -DriveLetter R);if($r.Count -ne 1 -or $r[0].DiskNumber -ne $d[0].Number){throw 'Niezgodny wolumin'};`);
    assert.ok(fs.readFileSync('R:\\image-test.bin').equals(Buffer.alloc(M,0x71)));same('T');
  }finally{unmount(partitionVhdPath);}
  fs.unlinkSync(partitionVhdPath);fs.unlinkSync(partitionVhdResult.manifest);

  try {
    const mounted=mount(vhdPath,true);state=await q.load();
    const restored=state.disks.find(d=>d.number===mounted.number&&d.bus==='File Backed Virtual');assert.ok(restored);assert.ok(restored.readOnly);assert.strictEqual(restored.size,stable.size);assert.strictEqual(restored.sector,stable.sector);
    const fd=fs.openSync(`\\\\.\\PhysicalDrive${restored.number}`,'r');
    try{const hash=require('crypto').createHash('sha256'),buf=Buffer.alloc(M);for(let pos=0;pos<restored.size;pos+=M){const n=Math.min(M,restored.size-pos);assert.strictEqual(fs.readSync(fd,buf,0,n,pos),n);hash.update(buf.subarray(0,n));}assert.strictEqual(hash.digest('hex'),im.sha256);}
    finally{fs.closeSync(fd);}
    same('T');
  }finally{unmount(vhdPath);}
  fs.unlinkSync(vhdPath);fs.unlinkSync(clone.manifest);fs.unlinkSync(imagePath);fs.unlinkSync(im.manifest);
  mount(files[4]);state=await q.load();
  const originalVhd=testDisk(SIZES[4]);if(originalVhd.readOnly)diskpart([`select disk ${originalVhd.number}`,'attributes disk clear readonly']);state=await q.load();

  console.log('GPT: .pimg zwykłej partycji danych do nowego GPT VHD, pełny odczyt tylko do odczytu');
  await apply(SIZES[5],[{type:'init',style:'GPT'}]);
  const gptStart=Math.ceil(free(SIZES[5]).offset/M)*M;
  await apply(SIZES[5],[{type:'create',offset:gptStart,size:48*M,fs:'NTFS',label:'GPT_DATA',letter:'Y'}]);
  const gptData=require('crypto').randomBytes(2*M);fs.writeFileSync('Y:\\gpt-control.bin',gptData);
  const gptSource=testDisk(SIZES[5]);
  ps(`$d=@(Get-DiskImage -ImagePath ${quote(fs.realpathSync.native(files[5]))} -StorageType VHD | Get-Disk);if($d.Count -ne 1 -or $d[0].Number -ne ${gptSource.number} -or [string]$d[0].BusType -ne 'File Backed Virtual' -or $d[0].Size -ne ${SIZES[5]*M}){throw 'Niezgodne źródło GPT testu'};Set-Disk -Number $d[0].Number -IsReadOnly $true`);
  state=await q.load();const gptStable=testDisk(SIZES[5]);assert.ok(gptStable.readOnly);assert.strictEqual(gptStable.style,'GPT');
  const gptRange=gptStable.segments.find(p=>p.letter==='Y');assert.ok(gptRange);const gptTarget={disk:gptStable.number,serial:gptStable.serial,uniqueId:gptStable.uniqueId,size:gptStable.size,sector:gptStable.sector,style:gptStable.style};
  const gptBatch=await disks.imagePartitions(gptTarget,[gptRange],'T:\\',new AbortController().signal),gptPath='T:\\paker-gpt-restored.vhd';
  try{
    assert.strictEqual(gptBatch.status,'completed',JSON.stringify(gptBatch));assert.strictEqual(gptBatch.results.length,1);
    const item=gptBatch.results[0],sourceReport=JSON.parse(fs.readFileSync(item.manifest,'utf8')),pv=require('../desktop/lib/partition-vhd');
    const prep=await pv.prepareSource(item.file);assert.strictEqual(prep.style,'GPT');
    const restored=await disks.restorePartitionToVhd(item.file,gptPath,prep,new AbortController().signal);assert.strictEqual(restored.status,'completed',JSON.stringify(restored));assert.strictEqual(restored.payloadSha256,item.sha256);
    const resultReport=JSON.parse(fs.readFileSync(restored.manifest,'utf8'));assert.strictEqual(resultReport.style,'GPT');assert.strictEqual(resultReport.bootable,false);
    assert.notStrictEqual(resultReport.partitionGuid,sourceReport.source.partition.guid);assert.notStrictEqual(resultReport.diskGuid,resultReport.partitionGuid);
    const imageBytes=fs.readFileSync(gptPath);assert.strictEqual(require('crypto').createHash('sha256').update(imageBytes).digest('hex'),restored.sha256);
    assert.ok(imageBytes.subarray(gptRange.offset,gptRange.offset+gptRange.size).equals(fs.readFileSync(item.file)));
    assert.ok(fs.readFileSync('Y:\\gpt-control.bin').equals(gptData));unmount(files[5]);state=await q.load();
    try{
      const mounted=mount(gptPath,true);state=await q.load();
      const disk=state.disks.find(d=>d.number===mounted.number&&d.bus==='File Backed Virtual');assert.ok(disk);assert.strictEqual(disk.readOnly,true);assert.strictEqual(disk.style,'GPT');assert.strictEqual(disk.sector,512);
      const part=disk.segments.filter(p=>!p.free);assert.strictEqual(part.length,1);assert.strictEqual(part[0].offset,gptRange.offset);assert.strictEqual(part[0].size,gptRange.size);assert.strictEqual(String(part[0].guid).replace(/[{}]/g,'').toLowerCase(),resultReport.partitionGuid);
      const raw=fs.openSync(`\\\\.\\PhysicalDrive${disk.number}`,'r');
      try{
        const read=(offset,count)=>{const b=Buffer.alloc(count);assert.strictEqual(fs.readSync(raw,b,0,count,offset),count);return b;};
        const hash=require('crypto').createHash('sha256');for(let pos=0;pos<disk.size;pos+=M)hash.update(read(pos,Math.min(M,disk.size-pos)));assert.strictEqual(hash.digest('hex'),require('crypto').createHash('sha256').update(imageBytes.subarray(0,disk.size)).digest('hex'));
        const layout=require('../desktop/lib/partition-gpt').validate(prep,read(0,512),read(512,512),read(1024,32*512),read(disk.size-33*512,32*512),read(disk.size-512,512));assert.deepStrictEqual(layout,{diskGuid:resultReport.diskGuid,partitionGuid:resultReport.partitionGuid});
      }finally{fs.closeSync(raw);}
      ps(`$d=@(Get-DiskImage -ImagePath ${quote(fs.realpathSync.native(gptPath))} -StorageType VHD | Get-Disk);if($d.Count -ne 1 -or $d[0].Number -ne ${disk.number} -or [string]$d[0].BusType -ne 'File Backed Virtual' -or -not $d[0].IsReadOnly){throw 'Niezgodny cel GPT testu'};$p=@(Get-Partition -DiskNumber $d[0].Number | Where-Object Offset -eq ${gptRange.offset});if($p.Count -ne 1 -or $p[0].Size -ne ${gptRange.size}){throw 'Niezgodna partycja GPT'};if($p[0].DriveLetter -ne 'Y'){if(Get-Partition -DriveLetter Y -ErrorAction SilentlyContinue){throw 'Y jest zajęte'};Add-PartitionAccessPath -DiskNumber $d[0].Number -PartitionNumber $p[0].PartitionNumber -AccessPath 'Y:\\'}; $r=@(Get-Partition -DriveLetter Y);if($r.Count -ne 1 -or $r[0].DiskNumber -ne $d[0].Number){throw 'Niezgodny wolumin GPT'};`);
      assert.ok(fs.readFileSync('Y:\\gpt-control.bin').equals(gptData));
    }finally{unmount(gptPath);}
    fs.unlinkSync(gptPath);fs.unlinkSync(restored.manifest);
    console.log('GPT VHD: obie tablice CRC, GUID, cały odczyt i plik kontrolny OK');
  }finally{if(gptBatch.folder)fs.rmSync(gptBatch.folder,{recursive:true,force:true});}
  state=await q.load();

  console.log('zmniejszanie i powiększanie');
  const visual=require('../desktop/renderer/resize-editor'), resizeDisk=testDisk(SIZES[0]), resizePart=byLetter('T');
  const resizeGeometry=visual.geometry(resizeDisk,resizePart,resizeDisk.segments[resizeDisk.segments.findIndex(p=>p.offset===start)+1]);
  const resizeRange=visual.limits(resizeGeometry,await disks.supportedSize(resizeDisk.number,resizePart.number));
  assert.ok(resizeRange && visual.proposed(resizeGeometry,resizeRange,300),JSON.stringify(resizeRange));
  assert.ok(!visual.proposed(resizeGeometry,resizeRange,resizeRange.min-1));
  assert.ok(!visual.proposed(resizeGeometry,resizeRange,resizeRange.max+1));
  await apply(SIZES[0], [{ type: 'resize', offset: start, newSize: 300 * M }]);
  assert.ok(Math.abs(byLetter('T').size - 300 * M) <= 2 * M); assert.strictEqual(byLetter('T').offset,start); same('T');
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
  console.log('konwersja: MBR z partycją logiczną');
  await apply(SIZES[2], [{ type: 'init', style: 'MBR' }]);
  await apply(SIZES[2], [
    { type: 'create', offset: M, size: 400 * M, fs: 'NTFS', label: 'K1', letter: 'K' },
    { type: 'create', offset: 401 * M, size: 300 * M, fs: 'FAT32', label: 'K2', letter: 'L' }
  ]);
  diskpart([`select disk ${testDisk(SIZES[2]).number}`, 'create partition extended', 'create partition logical size=500', 'format fs=ntfs label=LOG quick', 'assign letter=N']);
  state = await q.load();
  const payload = Buffer.alloc(30 * M, 0x3c);
  const letters = ['K', 'L', 'N'];
  letters.forEach((l) => fs.writeFileSync(`${l}:\\dane.bin`, payload));
  const intact = () => letters.forEach((l) => assert.ok(fs.readFileSync(`${l}:\\dane.bin`).equals(payload), `plik na ${l}: uszkodzony`));
  const layout = () => parts(SIZES[2]).map((s) => `${s.letter}:${s.offset}:${s.size}:${s.volume && s.volume.fs}`);
  const original = layout();
  assert.strictEqual(original.length, 3);

  await apply(SIZES[2], [{ type: 'convert', style: 'GPT' }]);
  assert.strictEqual(testDisk(SIZES[2]).style, 'GPT');
  assert.deepStrictEqual(layout(), original); intact();
  fs.writeFileSync('K:\\po.txt', 'zapis po konwersji');

  await apply(SIZES[2], [{ type: 'convert', style: 'MBR' }]);
  assert.strictEqual(testDisk(SIZES[2]).style, 'MBR');
  assert.deepStrictEqual(layout(), original); intact();

  console.log('konwersja: przywrócenie z kopii');
  const last = fs.readdirSync(backups).sort().pop();   // stan sprzed GPT -> MBR
  await disks.restoreBackup(fs.readFileSync(path.join(backups, last), 'utf8'));
  state = await q.load();
  assert.strictEqual(testDisk(SIZES[2]).style, 'GPT');
  assert.deepStrictEqual(layout(), original); intact();

  console.log('konwersja: GPT utworzony przez Windows (z MSR)');
  await apply(SIZES[3], [{ type: 'init', style: 'GPT' }]);
  await apply(SIZES[3], [{ type: 'create', offset: Math.ceil(free(SIZES[3]).offset / M) * M, size: 500 * M, fs: 'NTFS', label: 'G1', letter: 'P' }]);
  fs.writeFileSync('P:\\dane.bin', payload);
  await apply(SIZES[3], [{ type: 'convert', style: 'MBR' }]);
  assert.strictEqual(testDisk(SIZES[3]).style, 'MBR');
  assert.strictEqual(parts(SIZES[3]).length, 1);
  assert.ok(fs.readFileSync('P:\\dane.bin').equals(payload));

  console.log('MBR2GPT: na dysku bez Windows musi odmówić');
  const d = testDisk(SIZES[3]);
  await assert.rejects(disks.checkConvert({ type: 'convert', mode: 'system', disk: d.number, diskSize: d.size, serial: d.serial || '' }), (e) => { console.log('  ', e.message); return /MBR2GPT/.test(e.message); });
  console.log('kopia dysku w użyciu: migawka, cały dysk, wybrana partycja, ratowanie od końca');
  {
    process.env.PAKER_NOTES=testDir;const job=disks.copyJob(),signal=()=>new AbortController().signal,reader=require('../desktop/lib/image-reader');
    const shadows=()=>ps('@(Get-CimInstance Win32_ShadowCopy).Count'),before=shadows();
    const target={disk:d.number,serial:d.serial,uniqueId:d.uniqueId,size:d.size};assert.ok(!d.offline&&!d.readOnly);
    const p=d.partitions.find(x=>x.letter==='P'),selection=[{number:p.number,offset:p.offset,size:p.size,guid:p.guid,gptType:p.gptType,mbrType:p.mbrType}];
    const same=async(file,base)=>{const h=fs.openSync(file,'r');try{const b=Buffer.alloc(p.size);fs.readSync(h,b,0,p.size,base);assert.ok(b.includes(payload.subarray(0,4096)),'brak danych w kopii');}finally{fs.closeSync(h);}};
    const open=fs.openSync('P:\\w-uzyciu.txt','w');fs.writeSync(open,'otwarty plik');
    let r=await job.start(target,{scope:'partitions',mode:'normal',selection},testDir,signal());
    assert.strictEqual(r.status,'completed',JSON.stringify(r));assert.deepStrictEqual(r.warnings,[]);assert.strictEqual(fs.statSync(r.results[0].file).size,p.size);await same(r.results[0].file,0);
    await require('../desktop/lib/partition-vhd').prepareSource(r.results[0].file);
    const whole=path.join(testDir,'caly.img');r=await job.start(target,{scope:'disk',mode:'normal'},whole,signal());
    assert.strictEqual(r.status,'completed',JSON.stringify(r));await same(whole,p.offset);let i=await reader.inspectImage(whole);assert.strictEqual(i.hashStatus,'match');assert.strictEqual(i.layoutError,null);
    fs.closeSync(open);assert.strictEqual(shadows(),before,'migawki nie zostały usunięte');
    await assert.rejects(job.start(target,{scope:'disk',mode:'normal'},whole,signal()),/już istnieje/);
    const res=path.join(testDir,'ratunek.img'),stop=new AbortController();let first=null;
    r=await job.start(target,{scope:'disk',mode:'rescue',options:{back:true,skip:16}},res,stop.signal,x=>{if(first===null)first=x.at;if(x.copied>200*M)stop.abort();});
    assert.strictEqual(r.status,'cancelled',JSON.stringify(r));assert.ok(first>d.size/2,'kopia od końca');assert.ok(r.results[0].left>0);
    // wznowienie bez okna wyboru dysku, po numerze seryjnym
    r=await job.resume(res+'.map',null,signal());assert.strictEqual(r.status,'completed',JSON.stringify(r));assert.strictEqual(r.results[0].bad,0);
    await same(res,p.offset);i=await reader.inspectImage(res);assert.strictEqual(i.hashStatus,'match');
    for(const f of [whole,res])fs.unlinkSync(f);
  }
  console.log('Operacje na VHD: OK');
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => {
  for(const f of [...attached.keys(),...files]){try{unmount(f);if(files.includes(f)&&fs.existsSync(f))fs.unlinkSync(f);}catch(e){console.warn('Sprzątanie VHD:',f,e.message);}}
  try{fs.rmSync(testDir,{recursive:true,force:true});}catch{};
});

