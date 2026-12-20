'use strict';
// Conversion creates a new ordinary NTFS file. It may be on the same volume as the RAW,
// unlike a physical disk backup, because neither source nor existing destination is overwritten.
function assertVhdDestination(snapshot,letter,bytes,checkFree=true){
  if(snapshot.demo||snapshot.errors?.length||!(/^[A-Z]$/.test(letter))||!Number.isSafeInteger(bytes)||bytes<=0)throw Error('Nie można potwierdzić dysku docelowego.');
  const found=[];for(const d of snapshot.disks)for(const p of d.partitions||[])if(p.letter===letter)found.push({d,p});
  if(found.length!==1)throw Error('Nie można jednoznacznie ustalić dysku docelowego.');
  const {d,p}=found[0];
  if(d.offline||d.readOnly||p.hidden||p.volume?.fs!=='NTFS'||d.partitions.some(x=>/5808c8aa|af9b60a0/i.test(x.gptType||'')||x.mbrType===66))throw Error('Wybierz dostępny wolumin NTFS na dysku podstawowym.');
  const key=d.uniqueId?'uniqueId':'serial';if(!d[key]||snapshot.disks.filter(x=>x[key]===d[key]).length!==1)throw Error('Brak jednoznacznego identyfikatora dysku docelowego.');
  if(checkFree&&(!Number.isSafeInteger(p.volume.free)||p.volume.free<bytes+1024*1024))throw Error('Za mało wolnego miejsca na VHD.');
  return {disk:d.number,serial:d.serial,uniqueId:d.uniqueId,size:d.size,offset:p.offset,letter};
}
module.exports={assertVhdDestination};
