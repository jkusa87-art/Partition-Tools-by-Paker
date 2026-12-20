'use strict';
// Stage 1 of direct restoration: conservative read-only planning, not authorisation to write.
const normalize=v=>String(v||'').trim().toUpperCase();
function diskReasons(d){
  const reasons=[];
  if(d.boot||d.system||d.partitions?.some(p=>p.boot||p.system))reasons.push('SYSTEM');
  if(!d.offline)reasons.push('ONLINE');
  if(d.readOnly)reasons.push('READONLY');
  if(d.style!=='RAW'||!Array.isArray(d.partitions)||d.partitions.length)reasons.push('NOT_RAW');
  if(!Number.isSafeInteger(d.size)||d.size<=0||![512,4096].includes(d.sector)||d.size%d.sector)reasons.push('GEOMETRY');
  return reasons;
}
function evaluate(d,image,native,probeError){
  const reasons=diskReasons(d);
  if(image){
    if(image.size!==d.size)reasons.push('SIZE');
    if(image.sector!==d.sector||image.sectorSource!=='report')reasons.push('SECTOR');
    if(image.hashStatus!=='match')reasons.push(image.hashStatus==='mismatch'?'HASH_MISMATCH':'HASH_UNVERIFIED');
    if(!image.layout||image.layoutError)reasons.push('TABLE');
  }else reasons.push('NO_IMAGE');
  if(!native)reasons.push('NATIVE_UNAVAILABLE');
  else {
    if(native.number!==d.number||native.size!==d.size||native.sector!==d.sector||native.offline!==d.offline||native.readOnly!==d.readOnly)reasons.push('NATIVE_MISMATCH');
    // Windows' device number alone may be reused after unplugging. No serial match and
    // no native GUID means a future write handle cannot be bound with sufficient assurance.
    if(!normalize(d.serial)||!normalize(native.nativeSerial)||normalize(d.serial)!==normalize(native.nativeSerial)||!native.deviceGuid)reasons.push('IDENTITY');
  }
  return {status:reasons.length?'blocked':'checked',writeEnabled:false,reasons,probeError:probeError||null, disk:{number:d.number,model:d.model,serial:d.serial,uniqueId:d.uniqueId,size:d.size,sector:d.sector,style:d.style,offline:d.offline,readOnly:d.readOnly},source:image?{file:image.file,size:image.size,sector:image.sector,sha256:image.sha256,hashStatus:image.hashStatus,style:image.layout?.style||null}:null,native:native||null};
}
module.exports={diskReasons,evaluate};
