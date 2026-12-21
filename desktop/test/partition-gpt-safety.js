'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const vhd=require('../lib/partition-vhd'),gpt=require('../lib/partition-gpt'),table=require('../lib/table'),fixed=require('../lib/fixed-vhd');
const M=1024**2, sha=b=>crypto.createHash('sha256').update(b).digest('hex');
(async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pimg-gpt-test-'));
 try{
  const source=path.join(root,'gpt.pimg'),bytes=Buffer.alloc(2*M,0x71),boot=bytes.subarray(0,512);boot.fill(0);boot.write('NTFS    ',3);boot.writeUInt16LE(512,11);boot[13]=8;boot.writeUInt32LE(2048,28);boot.writeBigUInt64LE(4095n,40);boot.writeUInt16LE(0xaa55,510);
  const oldDisk=crypto.randomUUID(),oldPart=crypto.randomUUID(),meta={format:'paker-raw-partition-v1',name:'gpt.pimg',size:bytes.length,sector:512,sha256:sha(bytes),verified:true,source:{style:'GPT',diskSize:8*M,uniqueId:'{'+oldDisk.toUpperCase()+'}',partition:{number:2,offset:M,size:2*M,mbrType:null,guid:oldPart,gptType:gpt.BASIC,firstLba:2048,lastLba:6143}}};
  await fs.writeFile(source,bytes);await fs.writeFile(source+'.sha256.json',JSON.stringify(meta));
  const planned=await vhd.prepareSource(source);assert.equal(planned.style,'GPT');assert.equal(planned.virtualSize,4*M);assert.equal(planned.sourceDiskGuid,oldDisk);
  for(const mutate of [m=>m.sector=4096,m=>m.verified=false,m=>m.source.partition.gptType=table.GUID.msr,m=>m.source.partition.gptType=table.GUID.recovery,m=>m.source.partition.gptType='c12a7328-f81f-11d2-ba4b-00a0c93ec93b',m=>m.source.partition.gptType='af9b60a0-1431-4f62-bc68-3311714a69ad',m=>m.source.partition.guid=gpt.ZERO,m=>m.source.partition.guid='invalid',m=>m.source.partition.mbrType=7,m=>m.source.partition.number=129,m=>m.source.diskSize=3*M,m=>m.source.partition.firstLba=2049,m=>m.source.partition.lastLba=6142]){
   const m=structuredClone(meta);mutate(m);assert.throws(()=>vhd.plan(m,bytes.length,boot));
  }
  for(const fsId of ['-FVE-FS-','EXFAT   ','INVALID!']){const b=Buffer.from(boot);b.write(fsId,3);assert.throws(()=>vhd.plan(meta,bytes.length,b));}
  const create=async name=>{const output=path.join(root,name+'.vhd'),r=await vhd.createPartitionVhd({source,output,expected:planned});assert.equal(r.status,'completed',JSON.stringify(r));const restored=await fs.readFile(output),report=JSON.parse(await fs.readFile(r.manifest,'utf8'));assert.equal(sha(restored),r.sha256);assert.equal(r.payloadSha256,sha(bytes));assert.equal(report.style,'GPT');assert.equal(report.bootable,false);assert.equal(report.sha256,sha(restored));assert.equal(restored.length,planned.virtualSize+512);assert.ok(restored.subarray(planned.offset,planned.offset+planned.size).equals(bytes));assert.ok(fixed.validateFooter(restored.subarray(planned.virtualSize),planned.virtualSize));return {restored,report,output};};
  const a=await create('a'),b=await create('b');for(const id of [a.report.diskGuid,a.report.partitionGuid,b.report.diskGuid,b.report.partitionGuid])assert.ok(id!==oldDisk&&id!==oldPart&&gpt.nonzeroGuid(id));
  assert.equal(new Set([a.report.diskGuid,a.report.partitionGuid,b.report.diskGuid,b.report.partitionGuid]).size,4);
  const read=(lba,count)=>a.restored.subarray(lba*512,(lba+count)*512);
  assert.deepEqual(table.parse(read,512,planned.virtualSize/512),{style:'GPT',parts:[{start:2048,sectors:4096,type:gpt.BASIC,active:false}]});
  const args=[read(0,1),read(1,1),read(2,32),read(planned.virtualSize/512-33,32),read(planned.virtualSize/512-1,1)];
  assert.deepEqual(gpt.validate(planned,...args),{diskGuid:a.report.diskGuid,partitionGuid:a.report.partitionGuid});
  for(const [index,off] of [[0,450],[1,16],[2,16],[3,40],[4,32]]){const changed=args.map(b=>Buffer.from(b));changed[index][off]^=1;assert.throws(()=>gpt.validate(planned,...changed),/GPT/);}
  // Geometry padding must leave all unused regions as zeros; GPT tables never touch the copied partition.
  assert.ok(a.restored.subarray(34*512,M).every(x=>x===0));assert.ok(a.restored.subarray(3*M,planned.virtualSize-33*512).every(x=>x===0));
  const cancel=new AbortController();const stopped=path.join(root,'stopped.vhd');const r=await vhd.createPartitionVhd({source,output:stopped,signal:cancel.signal,progress:p=>{if(p.phase==='verify')cancel.abort();}});assert.equal(r.status,'cancelled');await assert.rejects(fs.stat(stopped));assert.ok((await fs.stat(stopped+'.partial')).isFile());
  const tampered=path.join(root,'tamper.vhd');const failed=await vhd.createPartitionVhd({source,output:tampered,beforePublish:async()=>{const f=await fs.open(tampered+'.partial','r+');try{await f.write(Buffer.from([0]),0,1,512);}finally{await f.close();}}});assert.equal(failed.status,'failed');await assert.rejects(fs.stat(tampered));
  await assert.rejects(vhd.createPartitionVhd({source,output:a.output}),/istnieje/);assert.equal(sha(await fs.readFile(a.output)),a.report.sha256);assert.equal(sha(await fs.readFile(source)),meta.sha256);
  console.log('partition GPT VHD: new GUIDs, both tables/CRC, exact NTFS payload, bounds, rejection, cancellation, tamper, no overwrite: OK');
 }finally{await fs.rm(root,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
