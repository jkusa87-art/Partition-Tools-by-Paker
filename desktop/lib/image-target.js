'use strict';
// Pure source/destination policy. An offline or OS read-only data disk is required;
// live system snapshots and writes to raw devices are intentionally not supported.
function assertSource(d) {
  if(!d || d.boot||d.system||d.partitions?.some(p=>p.boot||p.system))throw Error('Nie można tworzyć obrazu aktywnego dysku systemowego.');
  if(!d.offline&&!d.readOnly)throw Error('Źródło musi być offline lub tylko do odczytu.');
  if(!Number.isSafeInteger(d.size)||d.size<=0||![512,4096].includes(d.sector)||d.size%d.sector)throw Error('Nieobsługiwana geometria źródła.');
  return d;
}
function assertDestination(snapshot,source,letter,checkFree=true,requiredBytes=source.size) {
  if(snapshot.errors?.length||snapshot.demo||!(/^[A-Z]$/.test(letter)))throw Error('Nie można potwierdzić dysku docelowego.');
  const found=[];for(const d of snapshot.disks)for(const p of d.partitions||[])if(p.letter===letter)found.push({d,p});
  if(found.length!==1)throw Error('Nie można jednoznacznie ustalić dysku docelowego.');
  const {d,p}=found[0];
  if(d.number===source.number||(d.uniqueId&&source.uniqueId&&d.uniqueId===source.uniqueId)||(d.serial&&source.serial&&d.serial===source.serial))throw Error('Obraz musi trafić na inny dysk fizyczny.');
  if(d.offline||d.readOnly||p.hidden||p.volume?.fs!=='NTFS'||d.partitions.some(x=>/5808c8aa|af9b60a0/i.test(x.gptType||'')||x.mbrType===66))throw Error('Wybierz dostępny wolumin NTFS na innym dysku podstawowym.');
  const key=d.uniqueId?'uniqueId':'serial';if(!d[key]||snapshot.disks.filter(x=>x[key]===d[key]).length!==1)throw Error('Brak jednoznacznego identyfikatora dysku docelowego.');
  if(checkFree&&(!Number.isSafeInteger(p.volume.free)||p.volume.free<requiredBytes+1024*1024))throw Error('Za mało wolnego miejsca na obraz.');
  return {disk:d.number,serial:d.serial,uniqueId:d.uniqueId,size:d.size,offset:p.offset,letter};
}
module.exports={assertSource,assertDestination};
