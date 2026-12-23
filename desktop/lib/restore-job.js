'use strict';
// Przywracanie kopii na dysk: .img na cały dysk, .pimg na istniejącą partycję. Najpierw sprawdzamy całą kopię,
// potem dysk docelowy jest odłączany (offline), zapisywany, odczytywany ponownie i dopiero wtedy wraca do Windows.
const fs=require('node:fs/promises'),path=require('node:path');
const {restoreVerified}=require('./restore-core');
const reader=require('./image-reader');
const table=require('./table');
const {readFull,ntfsBytes}=require('./copy-job');
const M=1024*1024;
const fail=m=>{throw Error(m);};

/** Dopasowuje GPT z obrazu do dysku o innej pojemności: zapasowa kopia musi leżeć na końcu. read(lba,count) czyta z obrazu. */
function fitGpt(read,sector,total){
  const h=Buffer.from(read(1,1)),size=h.readUInt32LE(12);
  if(h.toString('latin1',0,8)!=='EFI PART'||size<92||size>sector)fail('Kopia nie ma prawidłowej tablicy GPT.');
  const crc=h.readUInt32LE(16);h.writeUInt32LE(0,16);if(table.crc32(h.subarray(0,size))!==crc)fail('Kopia nie ma prawidłowej tablicy GPT.');
  const count=h.readUInt32LE(80),each=h.readUInt32LE(84),at=Number(h.readBigUInt64LE(72)),n=Math.ceil(count*each/sector);
  if(!count||count>1024||each<128||each>4096||at!==2||n<1)fail('Kopia nie ma prawidłowej tablicy GPT.');
  const entries=Buffer.from(read(at,n));if(table.crc32(entries.subarray(0,count*each))!==h.readUInt32LE(88))fail('Kopia nie ma prawidłowej tablicy GPT.');
  const last=total-1,usable=last-n-1;
  for(let i=0;i<count;i++){const e=entries.subarray(i*each,(i+1)*each);if(!e.subarray(0,16).some(x=>x))continue;if(Number(e.readBigUInt64LE(40))>usable)fail('Partycje z kopii nie mieszczą się na tym dysku.');}
  const sign=b=>{b.writeUInt32LE(0,16);b.writeUInt32LE(table.crc32(b.subarray(0,size)),16);return b;};
  h.writeBigUInt64LE(BigInt(usable),48);
  const primary=Buffer.from(h);primary.writeBigUInt64LE(1n,24);primary.writeBigUInt64LE(BigInt(last),32);sign(primary);
  const backup=Buffer.from(h);backup.writeBigUInt64LE(BigInt(last),24);backup.writeBigUInt64LE(1n,32);backup.writeBigUInt64LE(BigInt(last-n),72);sign(backup);
  const mbr=Buffer.from(read(0,1));for(let i=446;i<510;i+=16)if(mbr[i+4]===0xEE)mbr.writeUInt32LE(Math.min(total-1,0xffffffff),i+12);
  return [{lba:last-n,data:entries},{lba:last,data:backup},{lba:1,data:primary},{lba:0,data:mbr}];
}
/** Powód, dla którego dysku nie można użyć, albo null. src: {kind,size,sector,end,style,sourceIds}; letter: dysk z plikiem kopii. */
function diskReason(snap,d,src,letter){
  if(d.boot||d.system||d.partitions.some(p=>p.boot||p.system||p.letter==='C'))return 'Na tym dysku działa Windows. Uruchom komputer z innego dysku albo podłącz ten do drugiego komputera.';
  if(d.partitions.some(p=>p.letter===letter))return 'Na tym dysku leży plik kopii.';
  if(!d.uniqueId&&!d.serial)return 'Brak jednoznacznego identyfikatora dysku.';
  const key=d.uniqueId?'uniqueId':'serial';if(snap.disks.filter(x=>x[key]===d[key]).length!==1)return 'Brak jednoznacznego identyfikatora dysku.';
  if(d.partitions.some(p=>/5808c8aa|af9b60a0|e75caf8f/i.test(p.gptType||'')||p.mbrType===66))return 'Dysk dynamiczny lub Storage Spaces.';
  if(![512,4096].includes(d.sector)||d.sector!==src.sector)return 'Inny rozmiar sektora niż w kopii.';
  if(src.kind==='disk'&&d.size<src.end)return 'Dysk jest za mały na partycje z tej kopii.';
  return null;
}
function partReason(snap,d,p,src,letter){
  const r=diskReason(snap,d,src,letter);if(r)return r;
  if(d.bus==='SD'||d.bus==='MMC')return 'Partycji na pendrivie i karcie pamięci nie da się podmienić. Przywróć cały nośnik.';
  if(!Number.isSafeInteger(p.offset)||p.offset%d.sector||p.size%d.sector||p.offset<d.sector||p.offset+p.size>d.size)return 'Nieobsługiwana geometria dysku.';
  if(p.bitlocker==='On')return 'BitLocker: partycja jest chroniona. Zmiany zablokowane.';
  if(/e3c9e316|c12a7328/i.test(p.gptType||''))return 'Partycja startowa komputera jest chroniona.';
  if(p.size<src.size)return 'Partycja jest mniejsza niż kopia.';
  return null;
}
/** Lista miejsc, na które można przywrócić kopię, razem z powodami odmowy. */
function targets(snap,src,letter){
  const out=[];
  for(const d of snap.disks){
    const base={disk:d.number,serial:d.serial||'',uniqueId:d.uniqueId||'',size:d.size,model:d.model||''};
    if(src.kind==='disk')out.push({...base,reason:diskReason(snap,d,src,letter),letters:d.partitions.map(p=>p.letter).filter(Boolean),used:d.partitions.reduce((s,p)=>s+(p.volume?.size?p.volume.size-p.volume.free:0),0)});
    else for(const p of d.partitions)out.push({...base,offset:p.offset,partSize:p.size,number:p.number,letter:p.letter||'',label:p.volume?.label||'',fs:p.volume?.fs||'',reason:partReason(snap,d,p,src,letter),letters:p.letter?[p.letter]:[],used:p.volume?.size?p.volume.size-p.volume.free:0});
  }
  return out;
}
const psq=s=>`'${String(s).replace(/['‘’‚‛]/g,'$&$&')}'`;
const wrap=(d,body)=>[`$ErrorActionPreference='Stop'`,`$ProgressPreference='SilentlyContinue'`,`[Console]::OutputEncoding=[System.Text.Encoding]::UTF8`,'try {',`$d = Get-Disk -Number ${d.number}`,
  `if ($d.Size -ne ${d.size} -or ([string]$d.SerialNumber).Trim() -ne ${psq(d.serial||'')}) { throw 'Pod tym numerem jest teraz inny dysk. Odśwież listę.' }`,...body,`'OK'`,`} catch { 'BLAD: ' + $_.Exception.Message }`].join('\n');
const detach=d=>wrap(d,[`if ($d.IsBoot -or $d.IsSystem) { throw 'Na tym dysku działa Windows.' }`,`if ($d.IsReadOnly) { Set-Disk -Number ${d.number} -IsReadOnly $false }`,`Set-Disk -Number ${d.number} -IsOffline $true`,`Start-Sleep -Milliseconds 800`,`if (-not (Get-Disk -Number ${d.number}).IsOffline) { throw 'Windows nie odłączył dysku.' }`,`Set-Disk -Number ${d.number} -IsReadOnly $false`]);
// Pendrive’ów Windows nie odłącza: usuwamy z nich partycje, żeby żaden wolumin nie blokował zapisu.
const wipe=d=>wrap(d,[`if ($d.IsBoot -or $d.IsSystem) { throw 'Na tym dysku działa Windows.' }`,`if ($d.PartitionStyle -ne 'RAW') { Clear-Disk -Number ${d.number} -RemoveData -RemoveOEM -Confirm:$false }`,`Start-Sleep -Milliseconds 800`]);
const attach=d=>wrap(d,[`Set-Disk -Number ${d.number} -IsOffline $false -ErrorAction SilentlyContinue`,`Set-Disk -Number ${d.number} -IsReadOnly $false -ErrorAction SilentlyContinue`,`Update-Disk -Number ${d.number} -ErrorAction SilentlyContinue`,`Start-Sleep -Seconds 3`]);
const extend=(d,p)=>wrap(d,[`$p = Get-Partition -DiskNumber ${d.number} | Where-Object { $_.Offset -eq ${p.offset} }`,`"select disk ${d.number}","select partition $($p.PartitionNumber)",'extend filesystem' | diskpart.exe | Out-Null`,`Start-Sleep -Seconds 1`]);

function create(deps){ // listDisks, resolveTarget, runScript, imageDirectory, journal, open (podmieniane w testach)
  const open=deps.open||(n=>fs.open(`\\\\.\\PhysicalDrive${n}`,'r+'));
  async function openSource(file){
    if(typeof file!=='string'||!path.isAbsolute(file)||! /\.p?img$/i.test(file))fail('Wybierz plik kopii .img albo .pimg.');
    const before=await fs.lstat(file,{bigint:true});if(!before.isFile()||before.size<512n||before.size>BigInt(Number.MAX_SAFE_INTEGER))fail('Plik kopii jest niedostępny.');
    const handle=await fs.open(file,'r'),stat=await handle.stat({bigint:true});if(!reader.same(before,stat)){await handle.close();fail('Plik kopii zmienił się.');}
    return {handle,stat,size:Number(stat.size)};
  }
  async function readInfo(file,signal,progress){
    const kind=/\.pimg$/i.test(file)?'partition':'disk',s=await openSource(file);
    try{
      let m=null;try{const st=await fs.stat(file+'.sha256.json');if(st.size<=8*M)m=JSON.parse(await fs.readFile(file+'.sha256.json','utf8'));}catch{/* kopia z innego programu */}
      if(m&&(m.format!==(kind==='disk'?'paker-raw-image-v1':'paker-raw-partition-v1')||m.verified!==true||m.size!==s.size||![512,4096].includes(m.sector)||! /^[a-f0-9]{64}$/i.test(m.sha256||'')))fail('Raport SHA-256 nie pasuje do tej kopii.');
      const sector=m?.sector||512;if(s.size%sector)fail('Rozmiar obrazu nie pasuje do sektora logicznego.');
      const info={file,kind,size:s.size,sector,sha256:m?.sha256.toLowerCase()||null,reported:!!m,createdAt:m?.createdAt||null,model:m?.source?.model||'',source:{serial:m?.source?.serial||'',uniqueId:m?.source?.uniqueId||''},start:kind==='partition'&&Number.isSafeInteger(m?.source?.partition?.offset)?m.source.partition.offset:null,unread:m?.rescue?.unreadBytes||0,end:s.size,style:null,parts:[],stat:s.stat};
      if(kind==='disk'){const x=await reader.inspectImage(file,{sectorChoice:sector,verify:false,signal});if(x.status==='cancelled')return null;if(x.layout){info.style=x.layout.style;info.parts=x.layout.parts;const last=x.layout.parts.reduce((e,p)=>Math.max(e,p.offset+p.size),0);info.end=x.layout.style==='GPT'?last+(Math.ceil(16384/sector)+1)*sector:Math.max(last,M);}}
      if(!info.sha256){ // bez raportu liczymy sumę sami: zapis nadal jest porównywany z plikiem
        const h=require('node:crypto').createHash('sha256'),buf=Buffer.alloc(M);let at=0,t=0;
        while(at<s.size){if(signal?.aborted)return null;const n=Math.min(M,s.size-at);await readFull(s.handle,at,n,buf,0);h.update(buf.subarray(0,n));at+=n;if(Date.now()-t>300){t=Date.now();progress({status:'running',phase:'hash',size:s.size,done:at});}}
        info.sha256=h.digest('hex');}
      await reader.stable(file,s.handle,s.stat);return info;
    }finally{await s.handle.close();}
  }
  const letterOf=async file=>{const ext=/\.pimg$/i.test(file)?'pimg':'img';return (await deps.imageDirectory(file,ext)).letter;};
  async function inspect(file,signal,progress=()=>{}){
    const info=await readInfo(file,signal,progress);if(!info)return {status:'cancelled'};
    const snap=await deps.listDisks();if(snap.errors?.length)fail('Odczyt dysków jest niekompletny. Odśwież listę.');
    return {status:'ready',info,targets:targets(snap,info,await letterOf(file))};
  }
  function pick(snap,info,target,letter){
    const d=deps.resolveTarget(snap,target);
    const p=info.kind==='partition'?d.partitions.find(x=>x.offset===target.offset&&x.size===target.partSize):null;
    if(info.kind==='partition'&&!p)fail('Wybrane partycje zmieniły się. Odśwież dyski.');
    const why=p?partReason(snap,d,p,info,letter):diskReason(snap,d,info,letter);if(why)fail(why);
    return {d,p};
  }
  async function start(info,target,signal,progress=()=>{}){
    const letter=await letterOf(info.file),first=pick(await deps.listDisks(),info,target,letter),{d,p}=first,warnings=[];
    const src=await openSource(info.file);let h=null,off=false,result=null;
    if(!reader.same(info.stat,src.stat)){await src.handle.close();fail('Plik kopii zmienił się.');}
    const base=p?p.offset:0,limit=p?info.size:Math.min(info.size,d.size),refit=!p&&info.style==='GPT'&&d.size!==info.size;
    try{
      const n0=Math.ceil(16384/info.sector)+2,readSource=async(o,n)=>{const b=Buffer.alloc(n);await readFull(src.handle,o,n,b,0);return b;};
      const fit=refit?await(async()=>{const top=await readSource(0,n0*info.sector);return fitGpt((l,c)=>top.subarray(l*info.sector,(l+c)*info.sector),info.sector,d.size/info.sector);})():[];
      // Początek nośnika zapisujemy na końcu: przerwane przywracanie nie zostawia tablicy, która udaje gotowy dysk.
      let head=null,ready=false;
      const put=async(o,b)=>{let n=0;while(n<b.length){const w=await h.write(b,n,b.length-n,base+o+n);if(!w.bytesWritten)fail('Niepełny zapis na dysku.');n+=w.bytesWritten;}};
      const prepare=async()=>{
        if(ready)return;
        pick(await deps.listDisks(),info,target,letter); // świeże sprawdzenie tuż przed odłączeniem
        try{await deps.runScript(detach(d));off=true;}
        catch(e){if(p||!/not supported|nie jest obsług|removable|wymienn|nicht unterst|pris en charge/i.test(e.message)&&d.bus!=='USB')throw e;await deps.runScript(wipe(d));}
        h=await open(d.number);ready=true;
      };
      result=await restoreVerified({size:info.size,sector:info.sector,sha256:info.sha256,signal,readSource,
        writeTarget:async(o,b)=>{await prepare();if(o===0){head=Buffer.from(b.subarray(0,Math.min(b.length,limit)));await put(0,Buffer.alloc(head.length));}else if(o<limit)await put(o,b.subarray(0,Math.min(b.length,limit-o)));return b.length;},
        flushTarget:async()=>{await h.sync();await put(0,head);await h.sync();},
        readTarget:async(o,n)=>{const b=Buffer.alloc(n),k=Math.max(0,Math.min(n,limit-o));if(k)await readFull(h,base+o,k,b,0);if(k<n)(await readSource(o+k,n-k)).copy(b,k);return b;}, // część, która się nie mieści, jest poza partycjami
        guardSource:()=>reader.stable(info.file,src.handle,src.stat),guardTarget:async()=>{},
        journal:deps.journal||(async()=>{}),progress});
      if(result.status==='completed'){
        if(refit){
          for(const w of fit){await put(w.lba*info.sector,w.data);const back=Buffer.alloc(w.data.length);await readFull(h,w.lba*info.sector,back.length,back,0);if(!back.equals(w.data))fail('Zapisana tablica partycji nie zgadza się po odczycie.');}
          await h.sync();
        }
        if(p&&p.offset!==info.start&&info.sector===512){ // NTFS pamięta, gdzie zaczyna się partycja; bez tego nie wystartuje z niej Windows
          const boot=await readSource(0,512),n=ntfsBytes(boot);
          if(n&&p.offset/512<=0xffffffff){boot.writeUInt32LE(p.offset/512,28);await put(0,boot);if(n.boot+512<=info.size)await put(n.boot,boot);await h.sync();}
        }
      }
    }finally{
      if(h)await h.close().catch(()=>{});await src.handle.close().catch(()=>{});
      if(off||h){
        const twin=!p&&result?.status==='completed'&&await original(info,d).catch(()=>false);
        if(twin)warnings.push('Oryginalny dysk jest nadal podłączony, więc nowy został odłączony, bo oba mają te same identyfikatory. Wyłącz komputer, wyjmij jeden z nich i uruchom ponownie.');
        else await deps.runScript(attach(d)).catch(()=>warnings.push('Dysk jest jeszcze odłączony (offline). Włącz go w Zarządzaniu dyskami.'));
      }
    }
    if(result.status==='completed'&&!warnings.length){
      const now=(await deps.listDisks()).disks.find(x=>x.number===d.number&&x.size===d.size);
      const want=p?[p.offset]:info.parts.filter(x=>!x.logical).map(x=>x.offset);
      if(now&&want.some(o=>!now.partitions.some(x=>x.offset===o)))warnings.push('Windows nie pokazuje jeszcze wszystkich partycji. Odłącz i podłącz dysk albo uruchom komputer ponownie.');
    }
    if(result.status==='completed'&&p&&p.size>info.size+M){ // NTFS z kopii powiększamy na całą partycję
      await deps.runScript(extend(d,p)).catch(()=>{});
      const v=(await deps.listDisks()).disks.find(x=>x.number===d.number)?.partitions.find(x=>x.offset===p.offset)?.volume;
      if(!v||v.size<p.size-16*M)warnings.push('Partycja jest większa niż kopia. Reszta miejsca czeka na rozszerzenie systemu plików.');
    }
    return {...result,warnings,disk:d.number};
  }
  // Czy podłączony jest dysk, z którego zrobiono kopię (inny niż docelowy)?
  async function original(info,d){const s=info.source;if(!s.serial&&!s.uniqueId)return false;return (await deps.listDisks()).disks.some(x=>x.number!==d.number&&(s.uniqueId?x.uniqueId===s.uniqueId:x.serial===s.serial));}
  return {inspect,start};
}
module.exports={create,targets,diskReason,partReason,fitGpt};
