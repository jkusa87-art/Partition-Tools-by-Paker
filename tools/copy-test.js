'use strict';
// Kopia dysku w użyciu na prawdziwym Windows: migawka VSS, cały dysk, wybrana partycja, ratowanie od końca i wznowienie.
// Dotyka wyłącznie wirtualnego dysku, który sam tworzy (konto administratora, GitHub Actions).
const assert=require('assert'),fs=require('fs'),os=require('os'),path=require('path'),{execFileSync}=require('child_process');
const disks=require('../desktop/lib/disks');
const M=1024*1024,MB=733,testDir=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'paker-kopia-')),file=path.join(testDir,'zrodlo.vhd');
const ps=body=>execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',"$ErrorActionPreference='Stop'; "+body],{encoding:'utf8',timeout:120000}).trim();
const diskpart=lines=>{const f=path.join(testDir,'dp.txt');fs.writeFileSync(f,lines.join('\r\n'));try{return execFileSync('diskpart.exe',['/s',f],{encoding:'utf8'});}catch(e){console.log(e.stdout);throw e;}};
const payload=require('crypto').randomBytes(3*M);
(async()=>{
  diskpart([`create vdisk file="${file}" maximum=${MB} type=expandable`,`select vdisk file="${file}"`,'attach vdisk','convert gpt','create partition primary size=500','format fs=ntfs quick label=ZRODLO','assign letter=P']);
  fs.writeFileSync('P:\\dane.bin',payload);
  const snapshot=await disks.listDisks(),d=snapshot.disks.find(x=>x.bus==='File Backed Virtual'&&x.size===MB*M);assert.ok(d,'brak wirtualnego dysku');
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
  const res=path.join(testDir,'ratunek.img'),stop=new AbortController();
  r=await job.start(target,{scope:'disk',mode:'rescue',options:{back:true,skip:16}},res,stop.signal,x=>{if(x.copied>200*M)stop.abort();});
  assert.strictEqual(r.status,'cancelled',JSON.stringify(r));const map=fs.readFileSync(res+'.map','utf8').trim().split('\n').slice(-2);assert.ok(map[0].endsWith('?')&&map[1].endsWith('+'),'kopia od końca: '+map);assert.ok(r.results[0].left>0);
  // wznowienie bez okna wyboru dysku, po numerze seryjnym
  r=await job.resume(res+'.map',null,signal());assert.strictEqual(r.status,'completed',JSON.stringify(r));assert.strictEqual(r.results[0].bad,0);
  await same(res,p.offset);i=await reader.inspectImage(res);assert.strictEqual(i.hashStatus,'match');
  fs.unlinkSync(res);
  // przywracanie na inne wirtualne dyski: większy, mniejszy (partycje się mieszczą) i jedna partycja
  diskpart([`select vdisk file="${file}"`,'detach vdisk']);const pimg=fs.readdirSync(testDir).filter(x=>x.startsWith('Kopia partycji')).map(x=>path.join(testDir,x,'Partycja-'+p.number+'.pimg'))[0];
  const entries=[],restore=disks.restoreJob(async e=>{entries.push(e.event);});
  const cel=async(mb,cmds)=>{const f=path.join(testDir,`cel${mb}.vhd`);diskpart([`create vdisk file="${f}" maximum=${mb} type=expandable`,`select vdisk file="${f}"`,'attach vdisk',...cmds]);const x=(await disks.listDisks()).disks.find(y=>y.bus==='File Backed Virtual'&&y.size===mb*M);assert.ok(x);return {f,d:x,t:{disk:x.number,serial:x.serial,uniqueId:x.uniqueId,size:x.size}};};
  const letterFor=(num,offset,l)=>ps(`$q=Get-Partition -DiskNumber ${num} | Where-Object Offset -eq ${offset}; if($q.DriveLetter -and [int][char]$q.DriveLetter){$q | Remove-PartitionAccessPath -AccessPath ($q.DriveLetter+':')}; $q | Set-Partition -NewDriveLetter ${l}`);
  for(const mb of [911,647]){
    const c=await cel(mb,['convert mbr','create partition primary size=300','format fs=ntfs quick label=STARA','assign letter=Q']);fs.writeFileSync('Q:\\stare.txt','x');
    const x=await restore.inspect(whole,signal());assert.strictEqual(x.info.style,'GPT');assert.ok(x.targets.find(y=>y.disk===0||y.letters.includes('C')).reason);assert.strictEqual(x.targets.find(y=>y.disk===c.d.number).reason,null);
    r=await restore.start(x.info,c.t,signal());assert.strictEqual(r.status,'completed',JSON.stringify(r));assert.deepStrictEqual(r.warnings,[]);
    const now=(await disks.listDisks()).disks.find(y=>y.number===c.d.number);assert.strictEqual(now.style,'GPT');assert.ok(!now.offline&&!now.readOnly);
    letterFor(c.d.number,p.offset,'Q');assert.ok(fs.readFileSync('Q:\\dane.bin').equals(payload),'dane po przywróceniu '+mb);
    console.log(ps(`Repair-Volume -DriveLetter Q -Scan`));diskpart([`select vdisk file="${c.f}"`,'detach vdisk']);
  }
  {
    const c=await cel(1201,['convert gpt','create partition primary size=300','format fs=ntfs quick label=SASIAD','assign letter=R','create partition primary size=700','format fs=ntfs quick label=STARA','assign letter=Q']);fs.writeFileSync('R:\\sasiad.bin',payload);
    const q=c.d.partitions.find(y=>y.letter==='Q');const x=await restore.inspect(pimg,signal()),t=x.targets.find(y=>y.disk===c.d.number&&y.letter==='Q');assert.strictEqual(t.reason,null);assert.ok(x.targets.find(y=>y.letter==='R').reason);
    r=await restore.start(x.info,{...c.t,offset:q.offset,partSize:q.size},signal());assert.strictEqual(r.status,'completed',JSON.stringify(r));console.log(r.warnings);
    const now=(await disks.listDisks()).disks.find(y=>y.number===c.d.number),back=now.partitions.find(y=>y.offset===q.offset);assert.ok(back.volume.size>690*M,'rozszerzony system plików: '+back.volume.size);
    if(back.letter!=='Q')letterFor(c.d.number,q.offset,'Q');assert.ok(fs.readFileSync('Q:\\dane.bin').equals(payload));assert.ok(fs.readFileSync('R:\\sasiad.bin').equals(payload),'sąsiednia partycja');console.log(ps(`Repair-Volume -DriveLetter Q -Scan`));
    diskpart([`select vdisk file="${c.f}"`,'detach vdisk']);
  }
  assert.ok(entries.includes('restore-before-write')&&entries.includes('restore-verified'));fs.unlinkSync(whole);

  console.log('Kopia dysku i partycji: OK');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{
  for(const f of fs.readdirSync(testDir).filter(x=>x.endsWith('.vhd')))try{diskpart([`select vdisk file="${path.join(testDir,f)}"`,'detach vdisk']);}catch{/* już odłączony */}
  try{fs.rmSync(testDir,{recursive:true,force:true});}catch{/* sprząta system */}
});
