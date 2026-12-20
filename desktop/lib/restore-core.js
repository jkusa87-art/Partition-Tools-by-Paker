'use strict';
// Sector-copy engine. No OS/device paths or native writes in this module.
// A future native adapter must hold stable source/target handles and implement guards.
const crypto=require('node:crypto');
const {performance}=require('node:perf_hooks');
const {CHUNK}=require('./image');
async function restoreVerified({size,sector,sha256,readSource,readTarget,writeTarget,flushTarget,guardSource,guardTarget,journal,signal,progress=()=>{}}){
  if(!Number.isSafeInteger(size)||size<=0||![512,4096].includes(sector)||size%sector||typeof sha256!=='string'||!(/^[a-f0-9]{64}$/i.test(sha256))||[readSource,readTarget,writeTarget,flushTarget,guardSource,guardTarget,journal,progress].some(f=>typeof f!=='function'))throw Error('Nieprawidłowy plan przywracania.');
  sha256=sha256.toLowerCase();const start=performance.now();let prechecked=0,written=0,verified=0,phase='source',last=-Infinity,writeAttempted=false,beforeLogged=false;
  const state=(status,extra={})=>({status,phase,size,prechecked,written,verified,writeAttempted,elapsedMs:Math.round(performance.now()-start),...extra});
  const emit=(force=false)=>{const t=performance.now();if(force||t-last>=200){last=t;progress(state('running'));}};
  const check=()=>{if(signal?.aborted)throw Object.assign(Error('Przerwano na żądanie.'),{code:'PAKER_CANCEL'});};
  const exact=async(read,offset,length)=>{const b=await read(offset,length);if(!Buffer.isBuffer(b)||b.length!==length)throw Error(`Niepełny odczyt przy bajcie ${offset}.`);return b;};
  try {
    check();await guardSource();await guardTarget();check();emit(true);
    // Full pre-verification: a bad or incomplete image cannot cause even the first write.
    const pre=crypto.createHash('sha256');while(prechecked<size){check();const buf=await exact(readSource,prechecked,Math.min(CHUNK,size-prechecked));pre.update(buf);prechecked+=buf.length;emit();}
    if(pre.digest('hex')!==sha256)throw Error('Suma SHA-256 źródła nie zgadza się z raportem.');
    check();await guardSource();await guardTarget();check();await journal({event:'restore-before-write',size,sector,sha256});beforeLogged=true;
    phase='write';emit(true);const copied=crypto.createHash('sha256');
    while(written<size){check();await guardSource();await guardTarget();const data=await exact(readSource,written,Math.min(CHUNK,size-written));check();await guardSource();await guardTarget();check();
      copied.update(data);writeAttempted=true;const n=await writeTarget(written,data);if(n!==data.length)throw Error(`Niepełny zapis przy bajcie ${written}.`);written+=n;emit();}
    if(copied.digest('hex')!==sha256)throw Error('Źródło zmieniło się podczas przywracania.');
    check();await guardSource();await guardTarget();await flushTarget();await guardTarget();check();
    phase='verify';emit(true);const digest=crypto.createHash('sha256');while(verified<size){check();await guardTarget();const b=await exact(readTarget,verified,Math.min(CHUNK,size-verified));digest.update(b);verified+=b.length;emit();}
    if(digest.digest('hex')!==sha256)throw Error('SHA-256 dysku docelowego nie zgadza się.');
    check();await guardSource();await guardTarget();check();await journal({event:'restore-verified',size,sha256});emit(true);
    return state('completed',{sha256});
  }catch(e){
    const status=writeAttempted?'uncertain':e.code==='PAKER_CANCEL'?'cancelled':'failed';const error=String(e.message||e).slice(0,600);
    let journalError=false;if(beforeLogged){try{await journal({event:'restore-stopped',status,written,verified,writeAttempted,error});}catch{journalError=true;}}
    return state(status,{error,journalError});
  }
}
module.exports={restoreVerified};
