'use strict';
// Selected ranges only: partition images are not bootable disk images.
const {assertSource}=require('./image-target');
const {createImage,CHUNK}=require('./image');
const {isDeepStrictEqual}=require('node:util');
const path=require('node:path');
const norm=x=>String(x||'').replace(/[{}]/g,'').toLowerCase();
const supportedGpt=new Set(['ebd0a0a2-b9e5-4433-87c0-68b6b72699c7','c12a7328-f81f-11d2-ba4b-00a0c93ec93b','e3c9e316-0b5c-4db8-817d-f92df00215ae','de94bba4-06d1-4d40-a16a-bfd50179d6ac','0fc63daf-8483-4772-8e79-3d69d8477de4','0657fd6d-a4ab-43c4-84e5-0933c84b4f4f']);
const supportedMbr=new Set([1,4,6,7,11,12,14,39,130,131]);
const descriptor=p=>({number:p.number,offset:p.offset,size:p.size,guid:norm(p.guid),gptType:norm(p.gptType),mbrType:p.mbrType??null});
function plan(d,selection){
  assertSource(d);
  // Start with Windows-attached file backed virtual disks only. No raw physical source,
  // dynamic disks, extended/logical MBR partitions or unknown partition types in this stage.
  if(d.bus!=='File Backed Virtual'||!['GPT','MBR'].includes(d.style)||!Array.isArray(d.partitions)||!d.partitions.length)throw Error('Obrazy partycji: wymagany podstawowy dysk wirtualny GPT/MBR.');
  if(!Array.isArray(selection)||!selection.length||selection.length>128||selection.length>d.partitions.length)throw Error('Wybierz partycje do skopiowania.');
  const parts=d.partitions.map(descriptor).sort((a,b)=>a.offset-b.offset);
  const numbers=new Set();let end=0;
  for(const p of parts){
    const typeOK=d.style==='GPT'?supportedGpt.has(p.gptType):supportedMbr.has(p.mbrType);
    if(!typeOK||!Number.isSafeInteger(p.number)||p.number<1||numbers.has(p.number)||!Number.isSafeInteger(p.offset)||!Number.isSafeInteger(p.size)||p.offset<d.sector||p.size<d.sector||p.offset%d.sector||p.size%d.sector||p.offset<end||p.offset>d.size-p.size)throw Error('Nieobsługiwany lub niejednoznaczny układ partycji.');
    numbers.add(p.number);end=p.offset+p.size;
  }
  const picked=new Set();
  for(const wanted of selection){
    if(!wanted||!numbers.has(wanted.number)||picked.has(wanted.number)||!isDeepStrictEqual(descriptor(wanted),parts.find(p=>p.number===wanted.number)))throw Error('Wybrane partycje zmieniły się. Odśwież dyski.');
    picked.add(wanted.number);
  }
  const ranges=parts.filter(p=>picked.has(p.number)).map(p=>({...p,firstLba:p.offset/d.sector,lastLba:(p.offset+p.size)/d.sector-1}));
  return {sector:d.sector,diskSize:d.size,style:d.style,topology:parts,ranges,size:ranges.reduce((s,p)=>s+p.size,0)};
}
async function captureSet({source,selection,folder,read,check=async()=>{},signal,progress=()=>{}}){
  const layout=plan(source,selection),results=[];let done=0,attempted=0;
  const result=(status,extra={})=>({status,size:layout.size,copied:done,verified:done,phase:'verify',results:[...results],pending:layout.ranges.slice(attempted).map(x=>x.number),...extra});
  // The caller must pass a newly created, validated local folder on another disk.
  if(!path.isAbsolute(folder)||typeof read!=='function')throw Error('Nieprawidłowy cel obrazu.');
  for(let i=0;i<layout.ranges.length;i++){
    const range=layout.ranges[i];
    if(signal?.aborted)return result('cancelled');
    try{
      await check();
      if(signal?.aborted)return result('cancelled');
      const output=path.join(folder,'partition-'+range.number+'.pimg');
      attempted=i+1;
      const r=await createImage({size:range.size,sector:layout.sector,scope:'partition',output,signal,
        metadata:{model:source.model||'',serial:source.serial||'',uniqueId:source.uniqueId||'',disk:source.number,diskSize:source.size,style:source.style,partition:range},
        read:async(offset,length)=>{
          if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(length)||length<1||length>CHUNK||offset>range.size-length)throw Error('Odczyt poza partycją.');
          return read(range.offset+offset,length);
        },beforePublish:check,
        progress:p=>progress({...p,size:layout.size,copied:done+p.copied,verified:done+p.verified,partition:range.number,index:i+1,total:layout.ranges.length})});
      results.push({partition:range.number,...r});
      if(r.status!=='completed'||!r.manifest)return result(r.status==='cancelled'?'cancelled':'failed',{phase:r.phase,copied:done+r.copied,verified:done+r.verified,error:r.error||(!r.manifest&&r.status==='completed'?'Nie zapisano raportu SHA-256.':undefined)});
      done+=range.size;
    }catch(e){return result('failed',{error:String(e.message||e).slice(0,600),failedPartition:range.number});}
  }
  return result('completed');
}
module.exports={plan,captureSet,descriptor};
