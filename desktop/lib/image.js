'use strict';
const fs=require('node:fs/promises');
const crypto=require('node:crypto');
const path=require('node:path');
const {performance}=require('node:perf_hooks');
const CHUNK=1024*1024;
const sameFile=(a,b)=>a.isFile()&&b.isFile()&&a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeNs===b.mtimeNs;
const exists=async p=>{try{await fs.lstat(p);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}};
// Copy a stable source to a NEW image. The source interface exposes reads only.
// A partial file is deliberately retained on failure/cancellation, never published as .img.
// Final hard-link is atomic and refuses to overwrite an existing destination (NTFS).
async function createImage({size,sector,read,output,signal,progress=()=>{},beforePublish=async()=>{},metadata={},scope='disk'}) {
  if(!Number.isSafeInteger(size)||size<=0||![512,4096].includes(sector)||size%sector||typeof read!=='function')throw Error('Nieobsługiwana geometria źródła.');
  if(!['disk','partition'].includes(scope))throw Error('Nieprawidłowy zakres obrazu.');
  const extension=scope==='partition'?'.pimg':'.img';
  if(typeof output!=='string'||!path.isAbsolute(output)||!output.toLowerCase().endsWith(extension))throw Error('Wybierz nowy plik '+extension+'.');
  const partial=output+'.partial',manifest=output+'.sha256.json';
  for(const p of [output,partial,manifest])if(await exists(p))throw Error('Plik obrazu, plik częściowy lub raport już istnieje. Wybierz inną nazwę.');
  const start=performance.now();let copied=0,verified=0,last=-Infinity,phase='copy',hash=null;
  const status=(state,extra={})=>({status:state,phase,copied,verified,size,elapsedMs:Math.round(performance.now()-start),...extra});
  const emit=(force=false)=>{const t=performance.now();if(force||t-last>=200){last=t;progress(status('running'));}};
  const check=()=>{if(signal?.aborted)throw Object.assign(Error('Przerwano na żądanie.'),{code:'PAKER_CANCEL'});};
  if(signal?.aborted)return status('cancelled');
  const h=await fs.open(partial,'wx');
  let published=false,wroteStat,verifiedStat;
  try {
    try {
      const digest=crypto.createHash('sha256');
      while(copied<size){check();const length=Math.min(CHUNK,size-copied);const chunk=await read(copied,length);if(!Buffer.isBuffer(chunk)||chunk.length!==length)throw Error(`Niepełny odczyt źródła przy bajcie ${copied}.`);check();digest.update(chunk);let written=0;while(written<length){const r=await h.write(chunk,written,length-written,copied+written);if(!r.bytesWritten)throw Error('Niepełny zapis obrazu.');written+=r.bytesWritten;}copied+=length;emit();}
      await h.sync();wroteStat=await h.stat({bigint:true});hash=digest.digest('hex');
    } finally {await h.close();}
    check();phase='verify';emit(true);
    const vh=await fs.open(partial,'r');
    try {
      const digest=crypto.createHash('sha256'),buf=Buffer.alloc(CHUNK);
      const opened=await vh.stat({bigint:true});if(opened.size!==BigInt(size)||!sameFile(wroteStat,opened))throw Error('Plik obrazu zmienił się przed weryfikacją.');
      while(verified<size){check();const length=Math.min(CHUNK,size-verified);const r=await vh.read(buf,0,length,verified);if(r.bytesRead!==length)throw Error('Niepełny odczyt weryfikacyjny obrazu.');digest.update(buf.subarray(0,length));verified+=length;emit();}
      if(digest.digest('hex')!==hash)throw Error('Suma SHA-256 obrazu nie zgadza się.');
      verifiedStat=await vh.stat({bigint:true});if(!sameFile(opened,verifiedStat))throw Error('Plik obrazu zmienił się podczas weryfikacji.');
    } finally {await vh.close();}
    check();await beforePublish();check();
    if(!sameFile(verifiedStat,await fs.lstat(partial,{bigint:true})))throw Error('Plik obrazu zmienił się po weryfikacji.');
    // link() is exclusive; rename() could overwrite a pre-existing file on some systems.
    await fs.link(partial,output);published=true;
    const warnings=[];
    try{await fs.unlink(partial);}catch(e){warnings.push('Nie usunięto nazwy pliku częściowego: '+partial);}
    const record={format:scope==='partition'?'paker-raw-partition-v1':'paker-raw-image-v1',name:path.basename(output),size,sector,sha256:hash,createdAt:new Date().toISOString(),source:metadata,verified:true};
    let manifestPath=null;
    try{await fs.writeFile(manifest,JSON.stringify(record,null,2)+'\n',{flag:'wx',encoding:'utf8'});manifestPath=manifest;}catch(e){warnings.push('Nie zapisano raportu SHA-256: '+String(e.message||e));}
    emit(true);return status('completed',{file:output,sha256:hash,manifest:manifestPath,warnings});
  } catch(e) {
    if(published)throw e; // Never call a published image partial.
    return status(e.code==='PAKER_CANCEL'?'cancelled':'failed',{partial,error:String(e.message||e).slice(0,600)});
  }
}
module.exports={createImage,CHUNK};
