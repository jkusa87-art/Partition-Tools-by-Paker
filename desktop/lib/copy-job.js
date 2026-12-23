'use strict';
// Kopia dysku albo wybranych partycji z prawdziwego nośnika. Źródło jest otwierane wyłącznie do odczytu.
// Działające woluminy NTFS czytamy z migawki Windows (VSS), resztę wprost z dysku.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const {execFile}=require('node:child_process');
const {isDeepStrictEqual:same}=require('node:util');
const {descriptor}=require('./partition-image');
const {createImage,CHUNK}=require('./image');
const R=require('./rescue');
const NO_SHADOW='Nie udało się utworzyć migawki Windows. Odznacz ją, aby kopiować bez niej. ';

/** Co kopiujemy: cały dysk albo sprawdzone zakresy partycji. */
function plan(d,job){
  if(!d||!Number.isSafeInteger(d.size)||d.size<=0||![512,4096].includes(d.sector)||d.size%d.sector)throw Error('Nieobsługiwana geometria źródła.');
  if(job.scope==='disk')return [{scope:'disk',offset:0,size:d.size,partition:null}];
  if(job.scope!=='partitions'||!Array.isArray(job.selection)||!job.selection.length||job.selection.length>128)throw Error('Wybierz partycje do skopiowania.');
  const parts=(d.partitions||[]).map(descriptor),seen=new Set(),out=[];
  for(const w of job.selection){
    const p=parts.find(x=>x.number===w?.number&&x.offset===w.offset);
    if(!p||seen.has(p.offset)||!same(descriptor(w),p))throw Error('Wybrane partycje zmieniły się. Odśwież dyski.');
    if(!Number.isSafeInteger(p.offset)||!Number.isSafeInteger(p.size)||p.offset<d.sector||p.size<d.sector||p.offset%d.sector||p.size%d.sector||p.offset>d.size-p.size)throw Error('Nieobsługiwany lub niejednoznaczny układ partycji.');
    seen.add(p.offset);out.push({scope:'partition',offset:p.offset,size:p.size,partition:{...p,firstLba:p.offset/d.sector,lastLba:(p.offset+p.size)/d.sector-1}});
  }
  return out.sort((a,b)=>a.offset-b.offset);
}
/** Miejsce na kopię: wolumin NTFS. Kopia całego dysku tylko na inny dysk, partycji także na inną partycję tego samego. */
function destination(snapshot,source,job,ranges,letter,free=true){
  if(snapshot.errors?.length||snapshot.demo||! /^[A-Z]$/.test(letter||''))throw Error('Nie można potwierdzić dysku docelowego.');
  const found=[];for(const d of snapshot.disks)for(const p of d.partitions||[])if(p.letter===letter)found.push({d,p});
  if(found.length!==1)throw Error('Nie można jednoznacznie ustalić dysku docelowego.');
  const {d,p}=found[0],own=d.number===source.number||(d.uniqueId&&d.uniqueId===source.uniqueId)||(d.serial&&d.serial===source.serial);
  if(own&&(job.scope==='disk'||job.mode==='rescue'))throw Error('Zapisz kopię na innym dysku niż ten, który kopiujesz.');
  if(own&&ranges.some(r=>r.offset<p.offset+p.size&&p.offset<r.offset+r.size))throw Error('Nie można zapisać kopii na partycji, którą właśnie kopiujesz.');
  if(d.offline||d.readOnly||p.hidden||p.volume?.fs!=='NTFS')throw Error('Zapisz kopię na dysku z systemem plików NTFS. Na FAT32 i exFAT się nie uda.');
  const need=ranges.reduce((s,r)=>s+r.size,0)+16*CHUNK;
  if(free&&!(p.volume.free>=need))throw Object.assign(Error('Za mało wolnego miejsca na kopię.'),{need,free:p.volume.free});
  return {disk:d.number,serial:d.serial,uniqueId:d.uniqueId,offset:p.offset,letter,own:!!own};
}
/** Które partycje czytać z migawki: zamontowane NTFS w kopiowanym zakresie. */
const shadowTargets=(d,ranges)=>d.offline?[]:(d.partitions||[]).filter(p=>/^[A-Z]$/.test(p.letter||'')&&p.volume?.fs==='NTFS'&&ranges.some(r=>p.offset>=r.offset&&p.offset+p.size<=r.offset+r.size));

/** Rozmiar NTFS z sektora startowego: dane w pełnych klastrach (tyle daje migawka) i miejsce kopii sektora startowego na końcu partycji. */
function ntfsBytes(boot){
  if(!Buffer.isBuffer(boot)||boot.length<512||boot.toString('latin1',3,7)!=='NTFS')return null;
  const bytes=boot.readUInt16LE(11),total=boot.readBigUInt64LE(40);const n=total*BigInt(bytes);
  const raw=boot[13],perCluster=raw>0x80?2**(256-raw):raw,cluster=bytes*perCluster;
  if(bytes<512||!cluster||n<=0n||n>BigInt(Number.MAX_SAFE_INTEGER))return null;
  return {data:Math.floor(Number(n)/cluster)*cluster,boot:Number(n)};
}
/** Jeden odczyt składany z dysku i migawek. shadows: [{offset,size,length,bootAt,encrypted,boot,read}] */
function reader({raw,shadows}){
  return async(offset,length)=>{
    const out=Buffer.alloc(length);let at=offset;const end=offset+length;
    while(at<end){
      const s=shadows.find(x=>at>=x.offset&&at<x.offset+x.size);
      let stop=s?s.offset+s.size:shadows.reduce((m,x)=>x.offset>at?Math.min(m,x.offset):m,end);stop=Math.min(stop,end);
      if(s&&at-s.offset<s.length){stop=Math.min(stop,s.offset+s.length);await s.read(at-s.offset,stop-at,out,at-offset);}
      else if(s&&s.encrypted){ // koniec zaszyfrowanej partycji: zera i kopia odszyfrowanego sektora startowego
        const b=s.offset+s.bootAt,from=Math.max(at,b),to=Math.min(stop,b+s.boot.length);if(from<to)s.boot.copy(out,from-offset,from-b,to-b);}
      else await raw(at,stop-at,out,at-offset);
      at=stop;
    }
    return out;
  };
}
async function readFull(h,pos,len,out,to){let n=0;while(n<len){const r=await h.read(out,to+n,len-n,pos+n);if(!r.bytesRead)throw Object.assign(Error('Niepełny odczyt źródła przy bajcie '+(pos+n)+'.'),{code:'SHORT'});n+=r.bytesRead;}}
const ID=/^\{[0-9A-Fa-f-]{36}\}$/;
const makeShadow=letter=>`$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; try { $r=Invoke-CimMethod -ClassName Win32_ShadowCopy -MethodName Create -Arguments @{Volume='${letter}:\\';Context='ClientAccessible'}; if($r.ReturnValue -ne 0){throw ('kod '+$r.ReturnValue)}; $s=Get-CimInstance Win32_ShadowCopy -Filter "ID='$($r.ShadowID)'"; @{id=[string]$r.ShadowID;device=[string]$s.DeviceObject} | ConvertTo-Json -Compress } catch { @{error=[string]$_.Exception.Message} | ConvertTo-Json -Compress }`;
const dropShadow=id=>`$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; try { Get-CimInstance Win32_ShadowCopy -Filter "ID='${id}'" | Remove-CimInstance; 'OK' } catch { 'BLAD: '+$_.Exception.Message }`;

/** deps: listDisks, resolveTarget, imageDirectory, powershell, notes (plik z listą naszych migawek) */
function create(deps){
  const listed=async()=>{try{return JSON.parse(await fs.readFile(deps.notes,'utf8')).filter(x=>ID.test(x));}catch{return [];}};
  const note=async list=>{try{await fs.writeFile(deps.notes,JSON.stringify(list));}catch{/* sprzątanie po awarii nie jest krytyczne */}};
  // Usuwamy wyłącznie migawki utworzone przez ten program (np. po zaniku zasilania w trakcie kopii).
  async function drop(id){if(!ID.test(id))return;const out=await deps.powershell(dropShadow(id),60000).catch(e=>String(e));if(out==='OK')await note((await listed()).filter(x=>x!==id));}
  async function openShadows(d,ranges,signal){
    const list=[];
    try{
      for(const p of shadowTargets(d,ranges)){
        if(signal?.aborted)break;
        const r=JSON.parse(await deps.powershell(makeShadow(p.letter),180000));
        if(r.error||!ID.test(r.id||'')||! /^\\\\\?\\GLOBALROOT\\Device\\HarddiskVolumeShadowCopy\d+$/.test(r.device||''))throw Error(NO_SHADOW+p.letter+': '+String(r.error||'').slice(0,300));
        await note([...await listed(),r.id]);
        const s={id:r.id,letter:p.letter,offset:p.offset,size:p.size,encrypted:p.bitlocker==='On',boot:Buffer.alloc(4096),h:null};list.push(s);
        s.h=await fs.open(r.device,'r');await readFull(s.h,0,4096,s.boot,0);
        const n=ntfsBytes(s.boot);s.boot=Buffer.from(s.boot.subarray(0,512));if(n){s.length=n.data;s.bootAt=n.boot;}
        if(!s.length||s.bootAt>p.size||s.length%d.sector)throw Error(NO_SHADOW+p.letter+':');
        s.read=(pos,len,out,to)=>readFull(s.h,pos,len,out,to);
      }
      return list;
    }catch(e){await closeShadows(list);throw e;}
  }
  async function closeShadows(list){for(const s of list){if(s.h)await s.h.close().catch(()=>{});await drop(s.id);}}
  async function hashFile(file,size,signal,progress){
    const h=await fs.open(file,'r');try{const dig=crypto.createHash('sha256'),buf=Buffer.alloc(CHUNK);let at=0,last=0;
      while(at<size){if(signal?.aborted)return null;const n=Math.min(CHUNK,size-at);await readFull(h,at,n,buf,0);dig.update(buf.subarray(0,n));at+=n;if(Date.now()-last>300){last=Date.now();progress(at);}}
      return dig.digest('hex');}finally{await h.close();}
  }
  const metadata=(d,r)=>({model:d.model||'',serial:d.serial||'',uniqueId:d.uniqueId||'',disk:d.number,...(r.partition?{diskSize:d.size,style:d.style,partition:r.partition}:{})});

  /** job: {scope,selection,mode:'normal'|'rescue',shadow,options}; output: plik .img albo folder */
  async function start(target,job,output,signal,progress=()=>{}){
    const snap=await deps.listDisks(),d=deps.resolveTarget(snap,target),ranges=plan(d,job),rescue=job.mode==='rescue';
    const files=[];let dest,folder=null;
    if(job.scope==='disk'){const dir=await deps.imageDirectory(output,'img');dest=destination(snap,d,job,ranges,dir.letter);files.push(dir.file);}
    else{
      const base=await deps.imageDirectory(path.join(output,'x.pimg'),'pimg');dest=destination(snap,d,job,ranges,base.letter);
      const stamp=new Date().toISOString().slice(0,19).replace(/[T:]/g,'-');folder=path.join(path.dirname(base.file),`Kopia partycji ${stamp}`);await fs.mkdir(folder);
      for(const r of ranges)files.push(path.join(folder,`Partycja-${r.partition.number}.pimg`));
    }
    for(const f of files)for(const x of [f,f+'.partial',f+'.map',f+'.kopia.json',f+'.sha256.json'])if(await fs.lstat(x).then(()=>true,()=>false))throw Error('Plik o tej nazwie już istnieje. Wybierz inną nazwę.');
    return rescue?rescueAll(d,target,job,ranges,files,folder,signal,progress):normal(d,target,job,ranges,files,folder,dest,signal,progress);
  }
  async function normal(d,target,job,ranges,files,folder,dest,signal,progress){
    const total=ranges.reduce((s,r)=>s+r.size,0),results=[],warnings=[];let done=0;
    for(const id of await listed())await drop(id);
    progress({status:'running',phase:'prepare',size:total,copied:0,verified:0});
    const shadows=job.shadow===false?[]:await openShadows(d,ranges,signal);
    if(!d.offline&&!d.readOnly&&(d.partitions||[]).some(p=>p.letter&&ranges.some(r=>p.offset>=r.offset&&p.offset<r.offset+r.size)&&!shadows.some(s=>s.offset===p.offset)))warnings.push('Część partycji skopiowano bez migawki. Jeśli w tym czasie coś się na nich zapisywało, kopia może być niespójna.');
    if(shadows.some(s=>s.encrypted))warnings.push('Partycja z BitLockerem jest w kopii odszyfrowana. Trzymaj plik w bezpiecznym miejscu.');
    if(dest.own)warnings.push('Kopia leży na tym samym dysku co oryginał. Przenieś ją na inny dysk, bo awaria zabierze jedno i drugie.');
    let h;
    try{
      h=await fs.open(`\\\\.\\PhysicalDrive${d.number}`,'r');
      const read=reader({raw:(p,l,o,t)=>readFull(h,p,l,o,t),shadows});
      const check=async()=>{const now=await deps.listDisks(),c=deps.resolveTarget(now,target);if(!same(plan(c,job),ranges))throw Error('Dysk lub partycje zmieniły się podczas kopiowania.');const {own,...a}=destination(now,c,job,ranges,dest.letter,false),{own:_,...b}=dest;if(!same(a,b))throw Error('Dysk docelowy zmienił tożsamość.');};
      for(let i=0;i<ranges.length;i++){
        const r=ranges[i];
        const x=await createImage({size:r.size,sector:d.sector,scope:r.scope==='disk'?'disk':'partition',output:files[i],signal,metadata:metadata(d,r),beforePublish:check,
          read:(o,l)=>read(r.offset+o,l),progress:p=>progress({...p,size:total,copied:done+p.copied,verified:done+p.verified,index:i+1,total:ranges.length,partition:r.partition?.number})});
        results.push({partition:r.partition?.number,...x});
        if(x.status!=='completed')return {status:x.status,mode:'normal',size:total,results,folder,warnings,error:x.error,readError:/odczyt|EIO|read/i.test(x.error||'')&&x.phase==='copy'};
        done+=r.size;
      }
      return {status:'completed',mode:'normal',size:total,results,folder,warnings};
    }finally{if(h)await h.close();await closeShadows(shadows);}
  }
  async function rescueAll(d,target,job,ranges,files,folder,signal,progress){
    const results=[];const total=ranges.length;
    for(let i=0;i<total;i++){
      const r=ranges[i],file=files[i];
      const info={format:'paker-kopia-v1',target:{disk:d.number,serial:d.serial||'',uniqueId:d.uniqueId||'',size:d.size},sector:d.sector,unit:d.physicalSector||d.sector,scope:r.scope,range:{offset:r.offset,size:r.size},metadata:metadata(d,r),options:job.options||{}};
      const out=await fs.open(file,'wx');
      try{ // plik rzadki: kopiowanie od końca nie wymusza zapisu zer przed danymi
        if(process.platform==='win32')await new Promise(ok=>execFile('fsutil.exe',['sparse','setflag',file],{windowsHide:true},()=>ok()));
        await out.truncate(r.size);
      }finally{await out.close();}
      await fs.writeFile(file+'.kopia.json',JSON.stringify(info,null,2)+'\n',{flag:'wx'});
      await R.saveMap(file+'.map',new R.SectorMap(r.size));
      const x=await rescueOne(d,target,info,file,signal,p=>progress({...p,index:i+1,total,partition:r.partition?.number}));
      results.push({partition:r.partition?.number,...x});
      if(x.status!=='completed')return {status:x.status,mode:'rescue',results,folder,error:x.error,pending:ranges.slice(i+1).map(q=>q.partition?.number)};
    }
    return {status:'completed',mode:'rescue',results,folder,warnings:[]};
  }
  async function rescueOne(d,target,info,file,signal,progress){
    const map=R.SectorMap.parse(await fs.readFile(file+'.map','utf8'),info.range.size),opts=R.options(info.options);
    const src=await fs.open(`\\\\.\\PhysicalDrive${d.number}`,'r'),out=await fs.open(file,'r+');let r;
    try{
      if((await out.stat()).size!==info.range.size)throw Error('Plik kopii ma zły rozmiar. Zacznij kopię od nowa.');
      r=await R.rescue({size:info.range.size,sector:d.sector,unit:info.unit,map,opts,signal,progress,
        read:async(o,l)=>{const b=Buffer.alloc(l);await readFull(src,info.range.offset+o,l,b,0);return b;},
        write:async(b,o)=>{let n=0;while(n<b.length){const w=await out.write(b,n,b.length-n,o+n);if(!w.bytesWritten)throw Error('Niepełny zapis obrazu.');n+=w.bytesWritten;}},
        save:async m=>{await out.sync();await R.saveMap(file+'.map',m);},
        alive:async()=>{try{deps.resolveTarget(await deps.listDisks(),target);return true;}catch{return false;}}});
      await out.sync();
    }finally{await src.close();await out.close();}
    delete r.map;r.file=file;r.mapFile=file+'.map';
    if(r.status!=='completed')return r;
    const hash=await hashFile(file,info.range.size,signal,at=>progress({status:'running',phase:'verify',size:info.range.size,copied:r.copied,bad:r.bad,left:0,verified:at,map:map.cells(600)}));
    if(!hash)return {...r,status:'cancelled'};
    const unread=map.unread(),disk=info.scope==='disk';
    const record={format:disk?'paker-raw-image-v1':'paker-raw-partition-v1',name:path.basename(file),size:info.range.size,sector:info.sector,sha256:hash,createdAt:new Date().toISOString(),source:info.metadata,verified:true,rescue:{unreadBytes:r.bad,unreadRanges:unread.length,unread:unread.slice(0,10000)}};
    const report=file+'.sha256.json';await fs.writeFile(report,JSON.stringify(record,null,2)+'\n');
    return {...r,sha256:hash,manifest:report,unreadRanges:unread.length};
  }
  /** Wznowienie: użytkownik wskazuje plik .map; dysk rozpoznajemy po numerze seryjnym, nie po numerze w Windows. */
  async function resume(mapFile,options,signal,progress=()=>{}){
    if(typeof mapFile!=='string'||! /\.p?img\.map$/i.test(mapFile))throw Error('Wskaż plik .map przerwanej kopii.');
    const file=mapFile.slice(0,-4);let info;
    try{info=JSON.parse(await fs.readFile(file+'.kopia.json','utf8'));}catch{throw Error('Brakuje pliku z opisem kopii (.kopia.json) obok mapy.');}
    const ok=info?.format==='paker-kopia-v1'&&Number.isSafeInteger(info.range?.offset)&&Number.isSafeInteger(info.range?.size)&&info.range.offset>=0&&info.range.size>0&&info.range.offset+info.range.size<=info.target?.size&&['disk','partition'].includes(info.scope);
    if(!ok)throw Error('Uszkodzony opis kopii.');
    const snap=await deps.listDisks(),key=info.target.uniqueId?'uniqueId':'serial',same1=snap.disks.filter(x=>info.target[key]&&x[key]===info.target[key]&&x.size===info.target.size);
    if(same1.length!==1)throw Error('Nie znaleziono dysku, z którego pochodzi ta kopia. Podłącz go i spróbuj ponownie.');
    const target={...info.target,disk:same1[0].number},d=deps.resolveTarget(snap,target);
    if(d.sector!==info.sector)throw Error('Geometria dysku zmieniła się. Odśwież dyski.');
    if(options)info.options=options;
    // nowe próby: wcześniejsze błędy wracają do doczytania
    const map=R.SectorMap.parse(await fs.readFile(mapFile,'utf8'),info.range.size);
    const x=await rescueOne(d,target,info,file,signal,p=>progress({...p,index:1,total:1,partition:info.metadata?.partition?.number}));
    return {status:x.status,mode:'rescue',results:[{partition:info.metadata?.partition?.number,...x}],folder:null,error:x.error,before:map.sums()};
  }
  return {start,resume};
}
module.exports={create,plan,destination,shadowTargets,reader,ntfsBytes,readFull};
