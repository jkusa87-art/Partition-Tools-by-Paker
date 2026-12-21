'use strict';
// Generate and independently validate the two GPT tables of a NEW data disk file.
// Reuse the existing sector constructor, but never call native disk conversion.
const crypto=require('node:crypto'), table=require('./table');
const SECTOR=512, ENTRY_BYTES=128*128, TABLE_SECTORS=ENTRY_BYTES/SECTOR, GPT_TAIL=(TABLE_SECTORS+1)*SECTOR;
const BASIC=table.GUID.basic, ZERO='00000000-0000-0000-0000-000000000000';
const nonzeroGuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s)&&s!==ZERO;
const guid=b=>{const h=Buffer.from([b[3],b[2],b[1],b[0],b[5],b[4],b[7],b[6],...b.subarray(8,16)]).toString('hex');return [h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-');};
const fail=()=>{throw Error('Nieprawidłowa tablica GPT nowego VHD.');};
function buildRegions(p){
  const total=p.virtualSize/SECTOR;
  const used=new Set([p.sourceGuid,p.sourceDiskGuid,ZERO]);
  const random={randomUUID(){let id;do{id=crypto.randomUUID();}while(used.has(id));used.add(id);return id;}};
  const regions=table.build('GPT',[{type:BASIC,start:p.offset/SECTOR,sectors:p.size/SECTOR}],SECTOR,total,random).map(x=>({offset:x.lba*SECTOR,data:x.data})).sort((a,b)=>a.offset-b.offset);
  let last=0;
  for(const r of regions){if(r.offset<last||r.offset+r.data.length>p.virtualSize||r.offset<p.offset+p.size&&r.offset+r.data.length>p.offset)fail();last=r.offset+r.data.length;}
  return regions;
}
function validate(p,mbr,primary,entries,backupEntries,backup){
  const total=p.virtualSize/SECTOR, last=total-1, firstUsable=2+TABLE_SECTORS,lastUsable=last-TABLE_SECTORS-1;
  if(![mbr,primary,backup].every(b=>Buffer.isBuffer(b)&&b.length===SECTOR)||![entries,backupEntries].every(b=>Buffer.isBuffer(b)&&b.length===ENTRY_BYTES))fail();
  // Protective MBR has no code, no boot flag, precisely one EE entry.
  if(mbr.subarray(0,446).some(x=>x)||mbr[446]!==0||mbr[450]!==0xee||mbr.readUInt32LE(454)!==1||mbr.readUInt32LE(458)!==Math.min(last,0xffffffff)||mbr.subarray(462,510).some(x=>x)||mbr.readUInt16LE(510)!==0xaa55)fail();
  function header(h,own,other,at,entriesAt){
    if(h.toString('ascii',0,8)!=='EFI PART'||h.readUInt32LE(8)!==0x10000||h.readUInt32LE(12)!==92||h.readUInt32LE(20)!==0||h.readBigUInt64LE(24)!==BigInt(own)||h.readBigUInt64LE(32)!==BigInt(other)||h.readBigUInt64LE(40)!==BigInt(firstUsable)||h.readBigUInt64LE(48)!==BigInt(lastUsable)||h.readBigUInt64LE(72)!==BigInt(at)||h.readUInt32LE(80)!==128||h.readUInt32LE(84)!==128||h.readUInt32LE(88)!==table.crc32(entriesAt)||h.subarray(92).some(x=>x))fail();
    const raw=Buffer.from(h.subarray(0,92));const crc=raw.readUInt32LE(16);raw.writeUInt32LE(0,16);if(table.crc32(raw)!==crc)fail();
    return guid(h.subarray(56,72));
  }
  const diskGuid=header(primary,1,last,2,entries);
  if(!nonzeroGuid(diskGuid)||diskGuid===p.sourceGuid||diskGuid===p.sourceDiskGuid||header(backup,last,1,last-TABLE_SECTORS,backupEntries)!==diskGuid||!entries.equals(backupEntries))fail();
  const e=entries.subarray(0,128),partitionGuid=guid(e.subarray(16,32)), first=BigInt(p.offset/SECTOR),end=first+BigInt(p.size/SECTOR)-1n;
  if(guid(e.subarray(0,16))!==BASIC||!nonzeroGuid(partitionGuid)||partitionGuid===diskGuid||partitionGuid===p.sourceGuid||partitionGuid===p.sourceDiskGuid||e.readBigUInt64LE(32)!==first||e.readBigUInt64LE(40)!==end||first<BigInt(firstUsable)||end>BigInt(lastUsable)||e.readBigUInt64LE(48)!==0n||entries.subarray(128).some(x=>x))fail();
  return {diskGuid,partitionGuid};
}
module.exports={BASIC,ZERO,nonzeroGuid,GPT_TAIL,buildRegions,validate};
