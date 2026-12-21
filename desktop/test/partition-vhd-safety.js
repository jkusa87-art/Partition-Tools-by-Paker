'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {plan,prepareSource,createPartitionVhd}=require('../lib/partition-vhd'),fixed=require('../lib/fixed-vhd'),reader=require('../lib/image-reader');
const M=1024**2,sha=b=>crypto.createHash('sha256').update(b).digest('hex');
(async()=>{
const root=await fs.mkdtemp(path.join(os.tmpdir(),'pimg-vhd-test-'));
try{
 const source=path.join(root,'test.pimg'),bytes=Buffer.alloc(2*M,0x71),boot=bytes.subarray(0,512);boot.fill(0);boot.write('NTFS    ',3);boot.writeUInt16LE(512,11);boot[13]=8;boot.writeUInt32LE(2048,28);boot.writeBigUInt64LE(4095n,40);boot.writeUInt16LE(0xaa55,510);
 const sourceHash=sha(bytes),meta={format:'paker-raw-partition-v1',name:'test.pimg',size:bytes.length,sector:512,sha256:sourceHash,verified:true,source:{style:'MBR',diskSize:8*M,partition:{number:1,offset:M,size:2*M,mbrType:7,guid:'',gptType:'',firstLba:2048,lastLba:6143}}};
 const writeMeta=()=>fs.writeFile(source+'.sha256.json',JSON.stringify(meta));await fs.writeFile(source,bytes);await writeMeta();
 const planned=await prepareSource(source);assert.strictEqual(planned.virtualSize,3*M);
 await assert.rejects(reader.openImage(source));await assert.rejects(fixed.prepareSource(source));
 for(const mod of [m=>m.sector=4096,m=>m.verified=false,m=>m.format='paker-raw-image-v1',m=>m.source.style='GPT',m=>m.source.partition.mbrType=66,m=>m.source.partition.number=5,m=>m.source.partition.offset=512,m=>m.source.partition.firstLba=0,m=>m.source.partition.lastLba=0,m=>m.source.diskSize=2*M,m=>m.source.partition.size=M,m=>m.sha256='bad']){
   const x=JSON.parse(JSON.stringify(meta));mod(x);assert.throws(()=>plan(x,bytes.length,boot));
 }
 for(const s of ['-FVE-FS-','EXFAT   ','INVALID!']){const b=Buffer.from(boot);b.write(s,3);assert.throws(()=>plan(meta,bytes.length,b));}
 const mismatch=Buffer.from(boot);mismatch.writeUInt32LE(0,28);assert.throws(()=>plan(meta,bytes.length,mismatch));
 const out=path.join(root,'valid.vhd'),obs=[];const a=await createPartitionVhd({source,output:out,expected:planned,progress:p=>obs.push(p)});assert.equal(a.status,'completed',JSON.stringify(a));assert.ok(obs.some(p=>p.phase==='verify'));assert.equal(a.payloadSha256,sourceHash);
 const restored=await fs.readFile(out);assert.equal(restored.length,3*M+512);assert.equal(sha(restored),a.sha256);assert.ok(restored.subarray(M,3*M).equals(bytes));assert.ok(restored.subarray(512,M).every(x=>x===0));
 assert.ok(restored.subarray(0,440).every(x=>x===0));assert.notEqual(restored.readUInt32LE(440),0);assert.equal(restored[446],0);assert.equal(restored[450],7);assert.equal(restored.readUInt32LE(454),2048);assert.equal(restored.readUInt32LE(458),4096);assert.ok(fixed.validateFooter(restored.subarray(3*M),3*M));
 const report=JSON.parse(await fs.readFile(out+'.sha256.json'));assert.equal(report.format,'paker-partition-vhd-v1');assert.equal(report.bootable,false);assert.equal(report.sha256,sha(restored));
 await assert.rejects(createPartitionVhd({source,output:out}),/istnieje/);assert.ok((await fs.readFile(out)).equals(restored));
 const aborted=new AbortController();aborted.abort();const cancelled=path.join(root,'cancel.vhd');assert.equal((await createPartitionVhd({source,output:cancelled,signal:aborted.signal})).status,'cancelled');await assert.rejects(fs.stat(cancelled));
 const cancel2=new AbortController(),partial=path.join(root,'cancel2.vhd');const b=await createPartitionVhd({source,output:partial,signal:cancel2.signal,progress:p=>{if(p.phase==='verify')cancel2.abort();}});assert.equal(b.status,'cancelled');await assert.rejects(fs.stat(partial));assert.ok((await fs.stat(partial+'.partial')).isFile());
 const failing=path.join(root,'fail.vhd');const c=await createPartitionVhd({source,output:failing,beforePublish:async()=>{throw Error('I/O destination removed')}});assert.equal(c.status,'failed');await assert.rejects(fs.stat(failing));assert.ok((await fs.stat(failing+'.partial')).isFile());
 const reportPath=source+'.sha256.json';const changed=path.join(root,'changed.vhd');const d=await createPartitionVhd({source,output:changed,beforePublish:async()=>fs.appendFile(reportPath,' ')});assert.equal(d.status,'failed');await assert.rejects(fs.stat(changed));await writeMeta();
 const bad=path.join(root,'bad.vhd'),corrupt=Buffer.from(bytes);corrupt[10000]^=1;await fs.writeFile(source,corrupt);const e=await createPartitionVhd({source,output:bad});assert.equal(e.status,'failed');assert.match(e.error,/SHA-256/);await assert.rejects(fs.stat(bad));await fs.writeFile(source,bytes);
 const collide=path.join(root,'collide.vhd');const f=await createPartitionVhd({source,output:collide,beforePublish:()=>fs.writeFile(collide,'preserve')});assert.equal(f.status,'failed');assert.equal(await fs.readFile(collide,'utf8'),'preserve');
 assert.equal(sha(await fs.readFile(source)),sourceHash);
 console.log('partition VHD isolation: manifest/geometry/NTFS, exact byte reconstruction, readback, cancellation, I/O refusal, changed report, collision, original immutable: OK');
}finally{await fs.rm(root,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
