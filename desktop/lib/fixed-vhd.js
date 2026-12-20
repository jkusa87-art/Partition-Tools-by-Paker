'use strict';
// Microsoft VHD format v1: fixed-disk payload followed by a single 512-byte footer.
// This operation only creates a new file, never opens a physical disk for writing.
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const {performance}=require('node:perf_hooks');
const {CHUNK}=require('./image');
const {openImage,stable,exact,readReport,same}=require('./image-reader');
const MIN=3*1024*1024,MAX=2040*1024**3,FOOTER=512;
const epoch2000=Date.UTC(2000,0,1)/1000;
function assertGeometry(size,sector){if(sector!==512||!Number.isSafeInteger(size)||size<MIN||size>MAX||size%512)throw Error('VHD wymaga sektora 512 B i rozmiaru od 3 MiB do 2040 GiB.');}
function geometry(size){
  const sectors=Math.min(size/512,65535*16*255);let heads,track;
  if(sectors>=65535*16*63){heads=16;track=255;}
  else {
    track=17;heads=Math.max(4,Math.ceil(Math.floor(sectors/track)/1024));
    if(heads>16||Math.floor(sectors/track)>=heads*1024){heads=16;track=31;}
    if(Math.floor(sectors/track)>=heads*1024){heads=16;track=63;}
  }
  return {cylinders:Math.floor(sectors/(heads*track)),heads,track};
}
function checksum(buf){let sum=0;for(let i=0;i<buf.length;i++)if(i<64||i>=68)sum+=buf[i];return (~sum)>>>0;}
function buildFooter(size,{now=Date.now(),id=crypto.randomBytes(16)}={}){
  assertGeometry(size,512);const seconds=Math.floor(now/1000)-epoch2000;if(!Number.isSafeInteger(seconds)||seconds<0||seconds>0xffffffff||!Buffer.isBuffer(id)||id.length!==16)throw Error('Nieprawidłowe metadane VHD.');
  const b=Buffer.alloc(FOOTER),g=geometry(size);
  b.write('conectix',0,'ascii');b.writeUInt32BE(2,8);b.writeUInt32BE(0x00010000,12);b.writeBigUInt64BE(0xffffffffffffffffn,16);b.writeUInt32BE(seconds,24);
  b.write('PAKR',28,'ascii');b.writeUInt32BE(0x00010000,32);b.write('Wi2k',36,'ascii');b.writeBigUInt64BE(BigInt(size),40);b.writeBigUInt64BE(BigInt(size),48);
  b.writeUInt16BE(g.cylinders,56);b[58]=g.heads;b[59]=g.track;b.writeUInt32BE(2,60);
  const uuid=Buffer.from(id);uuid[6]=(uuid[6]&0x0f)|0x40;uuid[8]=(uuid[8]&0x3f)|0x80;uuid.copy(b,68);
  b.writeUInt32BE(checksum(b),64);return b;
}
function validateFooter(b,size){
  assertGeometry(size,512);
  if(!Buffer.isBuffer(b)||b.length!==FOOTER||b.toString('ascii',0,8)!=='conectix'||b.readUInt32BE(8)!==2||b.readUInt32BE(12)!==0x10000||b.readBigUInt64BE(16)!==0xffffffffffffffffn||b.readBigUInt64BE(40)!==BigInt(size)||b.readBigUInt64BE(48)!==BigInt(size)||b.readUInt32BE(60)!==2||b.readUInt32BE(64)!==checksum(b)||b[84]!==0)throw Error('Nieprawidłowa stopka VHD.');
  return true;
}
async function prepareSource(file){
  const {handle,stat}=await openImage(file);const size=Number(stat.size);
  try {const report=await readReport(file,size);if(report.state!=='valid')throw Error('Wymagany jest prawidłowy raport SHA-256 obrazu Paker.');assertGeometry(size,report.sector);await stable(file,handle,stat);return {size,sector:report.sector,hash:report.hash,reportDigest:report.reportDigest,fingerprint:stat};}
  finally{await handle.close();}
}
const exists=async file=>{try{await fs.lstat(file);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}};
async function writeExact(handle,data,offset){let at=0;while(at<data.length){const {bytesWritten}=await handle.write(data,at,data.length-at,offset+at);if(!bytesWritten)throw Error('Niepełny zapis VHD.');at+=bytesWritten;}}
const sameLinked=(a,b)=>a.isFile()&&b.isFile()&&a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeNs===b.mtimeNs;
async function createFixedVhd({source,output,expected,signal,progress=()=>{},beforePublish=async()=>{}}){
  if(typeof output!=='string'||!path.isAbsolute(output)||!output.toLowerCase().endsWith('.vhd'))throw Error('Wybierz nowy plik .vhd.');
  const prepared=expected||await prepareSource(source);assertGeometry(prepared.size,prepared.sector);
  if(typeof prepared.hash!=='string'||!(/^[a-f0-9]{64}$/.test(prepared.hash))||!prepared.fingerprint)throw Error('Nieprawidłowe źródło VHD.');
  const size=prepared.size,partial=output+'.partial',manifest=output+'.sha256.json';
  for(const p of [output,partial,manifest])if(await exists(p))throw Error('Plik VHD, plik częściowy lub raport już istnieje. Wybierz inną nazwę.');
  const start=performance.now();let copied=0,verified=0,last=-Infinity,phase='copy',out=null,published=false;
  const result=(status,extra={})=>({status,phase,copied,verified,size,elapsedMs:Math.round(performance.now()-start),...extra});
  const emit=(force=false)=>{const t=performance.now();if(force||t-last>=200){last=t;progress(result('running'));}};
  const check=()=>{if(signal?.aborted)throw Object.assign(Error('Przerwano na żądanie.'),{code:'PAKER_CANCEL'});};
  if(signal?.aborted)return result('cancelled');
  const {handle,stat}=await openImage(source,prepared.fingerprint);
  let created=false;
  try {
    const report=await readReport(source,size);if(report.state!=='valid'||report.reportDigest!==prepared.reportDigest||report.hash!==prepared.hash||report.sector!==512)throw Error('Raport SHA-256 obrazu zmienił się.');
    check();out=await fs.open(partial,'wx');created=true;const createdStat=await out.stat({bigint:true});if(!createdStat.isFile())throw Error('Cel nie jest zwykłym plikiem.');
    const input=crypto.createHash('sha256');emit(true);
    while(copied<size){check();const buf=await exact(handle,copied,Math.min(CHUNK,size-copied));check();input.update(buf);await writeExact(out,buf,copied);copied+=buf.length;emit();}
    const payloadSha256=input.digest('hex');if(payloadSha256!==prepared.hash)throw Error('Suma SHA-256 obrazu nie zgadza się z raportem.');
    check();await stable(source,handle,stat);
    const footer=buildFooter(size);await writeExact(out,footer,size);await out.sync();const wrote=await out.stat({bigint:true});await out.close();out=null;
    check();phase='verify';emit(true);
    const vh=await fs.open(partial,'r');let verifiedStat,vhdSha256;
    try {
      const opened=await vh.stat({bigint:true});if(opened.size!==BigInt(size+FOOTER)||!same(wrote,opened))throw Error('Plik VHD zmienił się przed weryfikacją.');
      const payload=crypto.createHash('sha256'),whole=crypto.createHash('sha256');
      while(verified<size){check();const buf=await exact(vh,verified,Math.min(CHUNK,size-verified));payload.update(buf);whole.update(buf);verified+=buf.length;emit();}
      if(payload.digest('hex')!==payloadSha256)throw Error('Suma SHA-256 danych VHD nie zgadza się.');
      const saved=await exact(vh,size,FOOTER);validateFooter(saved,size);if(!saved.equals(footer))throw Error('Stopka VHD zmieniła się.');whole.update(saved);vhdSha256=whole.digest('hex');
      verifiedStat=await vh.stat({bigint:true});if(!same(opened,verifiedStat))throw Error('Plik VHD zmienił się podczas weryfikacji.');
    }finally{await vh.close();}
    check();await beforePublish();check();await stable(source,handle,stat);
    const again=await readReport(source,size);if(again.state!=='valid'||again.reportDigest!==prepared.reportDigest)throw Error('Raport SHA-256 obrazu zmienił się.');
    if(!same(verifiedStat,await fs.lstat(partial,{bigint:true})))throw Error('Plik VHD zmienił się po weryfikacji.');
    // Exclusive final publication; unlike rename, link does not replace existing files.
    await fs.link(partial,output);published=true;
    if(!sameLinked(verifiedStat,await fs.lstat(output,{bigint:true})))throw Error('Końcowa ścieżka VHD zmieniła się. Sprawdź pliki ręcznie.');
    const warnings=[];try{await fs.unlink(partial);}catch{warnings.push('Nie usunięto nazwy pliku częściowego: '+partial);}
    let manifestPath=null;try{await fs.writeFile(manifest,JSON.stringify({format:'paker-fixed-vhd-v1',name:path.basename(output),size:size+FOOTER,virtualSize:size,sector:512,sha256:vhdSha256,payloadSha256,verified:true,createdAt:new Date().toISOString()},null,2)+'\n',{flag:'wx',encoding:'utf8'});manifestPath=manifest;}catch(e){warnings.push('Nie zapisano raportu SHA-256: '+String(e.message||e));}
    emit(true);return result('completed',{file:output,manifest:manifestPath,payloadSha256,sha256:vhdSha256,warnings});
  }catch(e){
    // Keep an incomplete file clearly identified. Never claim successful publication on uncertainty.
    return result(e.code==='PAKER_CANCEL'?'cancelled':'failed',{...(created?{partial}:{}),...(published?{uncertainFile:output}:{}),error:String(e.message||e).slice(0,600)});
  }finally{try{if(out)await out.close();}finally{await handle.close();}}
}
module.exports={MIN,MAX,FOOTER,assertGeometry,prepareSource,buildFooter,validateFooter,createFixedVhd};
