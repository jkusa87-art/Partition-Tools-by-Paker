'use strict';
// RAW image inspection is deliberately separated from physical disk APIs. All handles are read-only.
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const {performance}=require('node:perf_hooks');
const table=require('./table');
const {CHUNK}=require('./image');
const MAX_REPORT=64*1024, HEX_BYTES=512;
const same=(a,b)=>a.isFile()&&b.isFile()&&a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs;
const cancelled=()=>Object.assign(Error('Weryfikacja przerwana.'),{code:'PAKER_CANCEL'});
const check=signal=>{if(signal?.aborted)throw cancelled();};
async function openImage(file,expected){
  if(typeof file!=='string'||!path.isAbsolute(file)||!file.toLowerCase().endsWith('.img'))throw Error('Wybierz ukończony plik RAW .img.');
  const before=await fs.lstat(file,{bigint:true});
  if(!before.isFile()||before.size<512n||before.size>BigInt(Number.MAX_SAFE_INTEGER)||expected&&!same(expected,before))throw Error('Plik obrazu jest niedostępny, zmieniony albo nieobsługiwany.');
  const handle=await fs.open(file,'r');
  try {const stat=await handle.stat({bigint:true});if(!same(before,stat))throw Error('Plik obrazu zmienił się.');return {handle,stat};}
  catch(e){await handle.close();throw e;}
}
async function stable(file,handle,stat){if(!same(stat,await handle.stat({bigint:true}))||!same(stat,await fs.lstat(file,{bigint:true})))throw Error('Plik obrazu zmienił się podczas odczytu.');}
async function exact(handle,offset,length){
  const buf=Buffer.alloc(length);let pos=0;
  while(pos<length){const {bytesRead}=await handle.read(buf,pos,length-pos,offset+pos);if(!bytesRead)throw Error('Niepełny odczyt obrazu.');pos+=bytesRead;}
  return buf;
}
async function readReport(file,size){
  const report=file+'.sha256.json';let h;
  try {
    const st=await fs.lstat(report,{bigint:true});
    if(!st.isFile()||st.size<2n||st.size>BigInt(MAX_REPORT))return {state:'invalid'};
    h=await fs.open(report,'r');if(!same(st,await h.stat({bigint:true})))return {state:'invalid'};
    const raw=await exact(h,0,Number(st.size));if(!same(st,await h.stat({bigint:true}))||!same(st,await fs.lstat(report,{bigint:true})))return {state:'invalid'};
    const m=JSON.parse(raw.toString('utf8'));
    if(!m||m.format!=='paker-raw-image-v1'||m.verified!==true||m.size!==size||![512,4096].includes(m.sector)||size%m.sector||typeof m.sha256!=='string'||!(/^[a-f0-9]{64}$/i.test(m.sha256)))return {state:'invalid'};
    return {state:'valid',hash:m.sha256.toLowerCase(),sector:m.sector,reportDigest:crypto.createHash('sha256').update(raw).digest('hex')};
  }catch(e){return {state:e.code==='ENOENT'?'missing':'invalid'};}finally{if(h)await h.close();}
}
// Adapt the existing synchronous bounded partition parser to async file reads without blocking Electron's event loop.
class NeedRead extends Error{constructor(lba,count){super();this.lba=lba;this.count=count;}}
async function readLayout(handle,size,sector,signal){
  if(size%sector||size/sector<2)throw Error('Rozmiar obrazu nie pasuje do sektora logicznego.');
  const total=size/sector,cache=new Map();let parsed;
  for(let n=0;n<140;n++){
    check(signal);
    try {parsed=table.parse((lba,count)=>{
      if(!Number.isSafeInteger(lba)||!Number.isSafeInteger(count)||lba<0||count<1||count*sector>4*1024*1024||lba>total-count)throw Error('Tablica wskazuje sektory poza obrazem.');
      const key=`${lba}:${count}`;if(!cache.has(key))throw new NeedRead(lba,count);return cache.get(key);
    },sector,total);break;}
    catch(e){if(!(e instanceof NeedRead))throw e;cache.set(`${e.lba}:${e.count}`,await exact(handle,e.lba*sector,e.count*sector));}
  }
  if(!parsed)throw Error('Przekroczono limit odczytu tablicy partycji.');
  let end=0;
  const parts=parsed.parts.map(p=>{
    if(!Number.isSafeInteger(p.start)||!Number.isSafeInteger(p.sectors)||p.start<1||p.sectors<1||p.start<end||p.start>total-p.sectors)throw Error('Nieprawidłowe granice lub nakładające się partycje.');
    end=p.start+p.sectors;
    return {offset:p.start*sector,size:p.sectors*sector,lba:p.start,type:typeof p.type==='number'?'0x'+p.type.toString(16).padStart(2,'0').toUpperCase():p.type,logical:!!p.logical,active:!!p.active};
  });
  return {style:parsed.style,parts};
}
async function inspectImage(file,{sectorChoice='auto',verify=true,signal,progress=()=>{}}={}){
  if(!['auto',512,4096].includes(sectorChoice)||typeof verify!=='boolean')throw Error('Nieprawidłowe ustawienia obrazu.');
  const {handle,stat}=await openImage(file);const size=Number(stat.size);let readBytes=0;
  try {
    check(signal);const report=await readReport(file,size);
    const sector=sectorChoice==='auto'?(report.sector||512):sectorChoice;
    // An external image without a manifest has no trusted geometry; user may select 512/4096 explicitly.
    let layout=null,layoutError=null;
    try{layout=await readLayout(handle,size,sector,signal);}catch(e){if(e.code==='PAKER_CANCEL')throw e;layoutError=String(e.message||e);}
    let sha256=null,hashStatus='not-checked',last=-Infinity;
    const emit=(force=false)=>{const now=performance.now();if(force||now-last>=200){last=now;progress({readBytes,size});}};
    if(verify){
      const digest=crypto.createHash('sha256');emit(true);
      while(readBytes<size){check(signal);const chunk=await exact(handle,readBytes,Math.min(CHUNK,size-readBytes));check(signal);digest.update(chunk);readBytes+=chunk.length;emit();}
      sha256=digest.digest('hex');
      const current=await readReport(file,size);
      if(report.state==='valid'&&current.state==='valid'&&report.reportDigest===current.reportDigest)hashStatus=sha256===report.hash?'match':'mismatch';
      else hashStatus=report.state==='missing'&&current.state==='missing'?'no-reference':'invalid-report';
      emit(true);
    }
    check(signal);await stable(file,handle,stat);check(signal);
    const preview=await exact(handle,0,Math.min(HEX_BYTES,size));await stable(file,handle,stat);check(signal);
    return {status:'completed',file,size,sector,sectorSource:sectorChoice==='auto'?(report.sector?'report':'assumed'):'manual',geometryConflict:report.state==='valid'&&sector!==report.sector,reportState:report.state,hashStatus,sha256,expectedHash:report.hash||null,layout,layoutError,hex:formatHex(preview,0),fingerprint:stat};
  }catch(e){if(e.code==='PAKER_CANCEL')return {status:'cancelled',size,readBytes};throw e;}finally{await handle.close();}
}
function formatHex(buffer,offset){
  const rows=[];for(let i=0;i<buffer.length;i+=16){const b=buffer.subarray(i,i+16);rows.push((offset+i).toString(16).toUpperCase().padStart(12,'0')+'  '+Array.from(b,v=>v.toString(16).toUpperCase().padStart(2,'0')).join(' ').padEnd(47,' ')+'  '+Array.from(b,v=>v>=32&&v<=126?String.fromCharCode(v):'.').join(''));}return rows.join('\n');
}
async function readHex(file,fingerprint,offset){
  if(!Number.isSafeInteger(offset)||offset<0||!fingerprint)throw Error('Nieprawidłowy offset.');
  const {handle,stat}=await openImage(file,fingerprint);const size=Number(stat.size);
  try {if(offset>=size)throw Error('Offset poza obrazem.');const bytes=await exact(handle,offset,Math.min(HEX_BYTES,size-offset));await stable(file,handle,stat);return {offset,length:bytes.length,hex:formatHex(bytes,offset)};}
  finally{await handle.close();}
}
module.exports={inspectImage,readHex,formatHex,openImage,stable,exact,readReport,same};
