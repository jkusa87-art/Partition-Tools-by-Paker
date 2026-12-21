'use strict';
// A .pimg is partition payload, not a disk. Build a NEW nonbootable MBR/GPT NTFS data
// disk file only. Never mount, open physical device handles, or alter source bytes.
const fs=require('node:fs/promises'), path=require('node:path'), crypto=require('node:crypto');
const {performance}=require('node:perf_hooks');
const {CHUNK}=require('./image'), {same,stable,exact}=require('./image-reader');
const {assertGeometry,buildFooter,validateFooter,FOOTER}=require('./fixed-vhd');
const gpt=require('./partition-gpt');
const M=1024*1024, exists=async p=>{try{await fs.lstat(p);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}};
const unsupported=()=>Error('Wymagany jest obraz .pimg zwykłej partycji MBR/GPT (NTFS) z sektorem 512 B.');
async function openPartition(file,expected){
  if(typeof file!=='string'||!path.isAbsolute(file)||!file.toLowerCase().endsWith('.pimg'))throw unsupported();
  const before=await fs.lstat(file,{bigint:true});if(!before.isFile()||before.size<512n||before.size>BigInt(Number.MAX_SAFE_INTEGER)||expected&&!same(expected,before))throw Error('Plik obrazu zmienił się.');
  const handle=await fs.open(file,'r');try{const stat=await handle.stat({bigint:true});if(!same(before,stat))throw Error('Plik obrazu zmienił się.');return {handle,stat};}catch(e){await handle.close();throw e;}
}
function plan(m,size,boot){
  const p=m?.source?.partition,s=m?.source;
  if(m?.format!=='paker-raw-partition-v1'||m.verified!==true||m.size!==size||m.sector!==512||!['MBR','GPT'].includes(s?.style)||!p||!Number.isSafeInteger(p.number)||p.number<1||!Number.isSafeInteger(size)||size<M||size%512||p.size!==size||!Number.isSafeInteger(p.offset)||p.offset<M||p.offset%512||!Number.isSafeInteger(s.diskSize)||s.diskSize%512||p.offset>s.diskSize-size||p.firstLba!==p.offset/512||p.lastLba!==(p.offset+size)/512-1||typeof m.sha256!=='string'||!(/^[a-f0-9]{64}$/i.test(m.sha256)))throw unsupported();
  if(s.style==='MBR'){
    if(p.mbrType!==7||!['',gpt.ZERO].includes(p.gptType)||!['',gpt.ZERO].includes(p.guid)||p.number>4)throw unsupported();
  }else if(![null,0].includes(p.mbrType)||p.gptType!==gpt.BASIC||!gpt.nonzeroGuid(p.guid)||p.number>128||p.lastLba>s.diskSize/512-34)throw unsupported();
  // Refuse BitLocker, exFAT, unknown FS, inconsistent BPB; preserve original offset.
  // Only metadata is recognised; this is not a filesystem consistency checker.
  if(!Buffer.isBuffer(boot)||boot.length!==512||boot.toString('ascii',3,11)!=='NTFS    '||boot.readUInt16LE(11)!==512||!([1,2,4,8,16,32,64,128].includes(boot[13]))||boot.readUInt32LE(28)!==p.firstLba||boot.readBigUInt64LE(40)<1n||boot.readBigUInt64LE(40)>BigInt(size/512)||boot.readUInt16LE(510)!==0xaa55)throw unsupported();
  const virtualSize=Math.ceil(Math.max(3*M,p.offset+size+(s.style==='GPT'?gpt.GPT_TAIL:0))/M)*M;
  assertGeometry(virtualSize,512);
  if(p.firstLba>0xffffffff||size/512>0xffffffff||p.lastLba>0xffffffff)throw unsupported();
  const diskGuid=String(s.uniqueId||'').replace(/[{}]/g,'').trim().toLowerCase();
  return {size,offset:p.offset,virtualSize,hash:m.sha256.toLowerCase(),style:s.style,sourceGuid:s.style==='GPT'?p.guid:undefined,sourceDiskGuid:s.style==='GPT'&&gpt.nonzeroGuid(diskGuid)?diskGuid:undefined};
}
async function readManifest(file,size,boot){
  const report=file+'.sha256.json',st=await fs.lstat(report,{bigint:true});
  if(!st.isFile()||st.size<2n||st.size>65536n)throw Error('Wymagany jest prawidłowy raport SHA-256 obrazu Paker.');
  const h=await fs.open(report,'r');try {
    if(!same(st,await h.stat({bigint:true})))throw Error('Raport SHA-256 obrazu zmienił się.');
    const raw=await exact(h,0,Number(st.size));await stable(report,h,st);
    let manifest;try{manifest=JSON.parse(raw.toString('utf8'));}catch{throw Error('Wymagany jest prawidłowy raport SHA-256 obrazu Paker.');}
    if(manifest?.name!==path.basename(file))throw Error('Wymagany jest prawidłowy raport SHA-256 obrazu Paker.');
    return {...plan(manifest,size,boot),reportDigest:crypto.createHash('sha256').update(raw).digest('hex')};
  }finally{await h.close();}
}
async function prepareSource(file){const {handle,stat}=await openPartition(file);try{const p=await readManifest(file,Number(stat.size),await exact(handle,0,512));await stable(file,handle,stat);return {...p,fingerprint:stat};}finally{await handle.close();}}
function makeMbr(p,signature=crypto.randomBytes(4).readUInt32LE(0)||1){
  if(!Number.isInteger(signature)||signature<1||signature>0xffffffff)throw Error('Nieprawidłowa sygnatura dysku.');
  const b=Buffer.alloc(512);b.writeUInt32LE(signature,440); // nonbootable: no executable code, no active flag
  b.set([0,0xfe,0xff,0xff,7,0xfe,0xff,0xff],446);b.writeUInt32LE(p.offset/512,454);b.writeUInt32LE(p.size/512,458);b.writeUInt16LE(0xaa55,510);return b;
}
async function writeExact(h,b,offset){let n=0;while(n<b.length){const r=await h.write(b,n,b.length-n,offset+n);if(!r.bytesWritten)throw Error('Niepełny zapis VHD.');n+=r.bytesWritten;}}
async function createPartitionVhd({source,output,expected,signal,progress=()=>{},beforePublish=async()=>{}}){
  if(typeof output!=='string'||!path.isAbsolute(output)||!output.toLowerCase().endsWith('.vhd'))throw Error('Wybierz nowy plik .vhd.');
  const prepared=expected||await prepareSource(source),partial=output+'.partial',report=output+'.sha256.json';
  assertGeometry(prepared.virtualSize,512);if(!prepared.fingerprint||!['MBR','GPT'].includes(prepared.style))throw Error('Nieprawidłowe źródło VHD.');
  for(const f of [output,partial,report])if(await exists(f))throw Error('Plik VHD, plik częściowy lub raport już istnieje. Wybierz inną nazwę.');
  let phase='copy',copied=0,verified=0,last=-Infinity,created=false,published=false,out=null;
  const start=performance.now(),size=prepared.virtualSize;
  const result=(status,extra={})=>({status,phase,copied,verified,size,elapsedMs:Math.round(performance.now()-start),...extra});
  const emit=(force=false)=>{const t=performance.now();if(force||t-last>=200){last=t;progress(result('running'));}};
  const check=()=>{if(signal?.aborted)throw Object.assign(Error('Przerwano na żądanie.'),{code:'PAKER_CANCEL'});};
  if(signal?.aborted)return result('cancelled');
  const {handle,stat}=await openPartition(source,prepared.fingerprint);
  try{
    const m=await readManifest(source,Number(stat.size),await exact(handle,0,512));
    if(m.reportDigest!==prepared.reportDigest||m.hash!==prepared.hash||m.size!==prepared.size||m.offset!==prepared.offset||m.virtualSize!==size||m.style!==prepared.style||m.sourceGuid!==prepared.sourceGuid||m.sourceDiskGuid!==prepared.sourceDiskGuid)throw Error('Raport SHA-256 obrazu zmienił się.');
    const regions=m.style==='GPT'?gpt.buildRegions(m):[{offset:0,data:makeMbr(m)}],footer=buildFooter(size),end=m.offset+m.size,whole=crypto.createHash('sha256'),payload=crypto.createHash('sha256');
    let identities;
    check();out=await fs.open(partial,'wx');created=true;if(!(await out.stat()).isFile())throw Error('Cel nie jest zwykłym plikiem.');emit(true);
    // Explicitly write zeros in unallocated areas, avoiding sparse file assumptions.
    while(copied<size){check();let b;
      const region=regions.find(r=>r.offset===copied);
      if(region)b=region.data;
      else if(copied>=m.offset&&copied<end){b=await exact(handle,copied-m.offset,Math.min(CHUNK,end-copied));payload.update(b);}
      else{const next=regions.find(r=>r.offset>copied)?.offset??size;const stop=copied<m.offset?Math.min(next,m.offset):next;b=Buffer.alloc(Math.min(CHUNK,stop-copied));}
      if(!b.length)throw unsupported();
      check();await writeExact(out,b,copied);whole.update(b);copied+=b.length;emit();
    }
    if(payload.digest('hex')!==m.hash)throw Error('Suma SHA-256 obrazu nie zgadza się z raportem.');
    check();await stable(source,handle,stat);await writeExact(out,footer,size);whole.update(footer);const expectedVhdHash=whole.digest('hex');
    await out.sync();const wrote=await out.stat({bigint:true});await out.close();out=null;
    check();phase='verify';emit(true);const vh=await fs.open(partial,'r');let readStat;
    try{
      const initial=await vh.stat({bigint:true});if(!same(initial,wrote)||initial.size!==BigInt(size+FOOTER))throw Error('Plik VHD zmienił się przed weryfikacją.');
      const all=crypto.createHash('sha256'),range=crypto.createHash('sha256');
      while(verified<size){check();const buf=await exact(vh,verified,Math.min(CHUNK,size-verified));all.update(buf);const a=Math.max(verified,m.offset),b=Math.min(verified+buf.length,end);if(a<b)range.update(buf.subarray(a-verified,b-verified));verified+=buf.length;emit();}
      if(m.style==='GPT'){
        const [pmbr,primary,entries,backupEntries,backup]=await Promise.all(regions.map(r=>exact(vh,r.offset,r.data.length)));
        identities=gpt.validate(m,pmbr,primary,entries,backupEntries,backup);
      }
      const lastFooter=await exact(vh,size,FOOTER);validateFooter(lastFooter,size);all.update(lastFooter);
      if(range.digest('hex')!==m.hash||all.digest('hex')!==expectedVhdHash)throw Error('Suma SHA-256 danych VHD nie zgadza się.');
      readStat=await vh.stat({bigint:true});if(!same(initial,readStat))throw Error('Plik VHD zmienił się podczas weryfikacji.');
    }finally{await vh.close();}
    check();await beforePublish();check();await stable(source,handle,stat);
    const again=await readManifest(source,Number(stat.size),await exact(handle,0,512));if(again.reportDigest!==m.reportDigest)throw Error('Raport SHA-256 obrazu zmienił się.');
    if(!same(readStat,await fs.lstat(partial,{bigint:true})))throw Error('Plik VHD zmienił się po weryfikacji.');
    // Atomic no-overwrite publication. Retain the partial name if sidecar creation fails.
    await fs.link(partial,output);published=true;
    const linked=await fs.lstat(output,{bigint:true});if(!linked.isFile()||linked.dev!==readStat.dev||linked.ino!==readStat.ino||linked.size!==readStat.size||linked.mtimeNs!==readStat.mtimeNs)throw Error('Końcowa ścieżka VHD zmieniła się. Sprawdź pliki ręcznie.');
    await fs.writeFile(report,JSON.stringify({format:'paker-partition-vhd-v1',name:path.basename(output),size:size+FOOTER,virtualSize:size,sector:512,style:m.style,...identities,partitionOffset:m.offset,partitionSize:m.size,sha256:expectedVhdHash,payloadSha256:m.hash,verified:true,bootable:false,createdAt:new Date().toISOString()},null,2)+'\n',{flag:'wx',encoding:'utf8'});
    const warnings=[];try{await fs.unlink(partial);}catch{warnings.push('Nie usunięto nazwy pliku częściowego: '+partial);}
    emit(true);return result('completed',{file:output,manifest:report,sha256:expectedVhdHash,payloadSha256:m.hash,warnings});
  }catch(e){return result(e.code==='PAKER_CANCEL'?'cancelled':'failed',{...(created?{partial}:{}),...(published?{uncertainFile:output}:{}),error:String(e.message||e).slice(0,600)});}finally{try{if(out)await out.close();}finally{await handle.close();}}
}
module.exports={plan,prepareSource,createPartitionVhd,makeMbr};
