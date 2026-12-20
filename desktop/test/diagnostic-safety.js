'use strict';
const assert=require('node:assert/strict');
const {scanSurface,plan,BLOCK}=require('../lib/surface');
const {makeScript,parseResult}=require('../lib/health');
const {resolveTarget}=require('../lib/disks');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
(async()=>{
  const size=64*BLOCK+4096,sector=4096;
  const sample=plan(size,sector,'quick'); assert.equal(sample.count,32);assert.equal(sample.at(0).offset,0);assert.equal(sample.at(31).offset,64*BLOCK);assert.equal(sample.at(31).length,4096);
  for(let i=1;i<sample.count;i++)assert.ok(sample.at(i).offset>sample.at(i-1).offset);
  assert.equal(plan(size,sector,'full').bytes,size);assert.throws(()=>plan(size+1,sector,'full'));assert.throws(()=>plan(size,sector,'write'));
  assert.equal(plan(512,512,'quick').count,1);assert.equal(plan(512,512,'quick').at(0).length,512);
  const file=await fs.mkdtemp(path.join(os.tmpdir(),'paker-diagnostic-'));
  try {
    const p=path.join(file,'disk.bin'),data=crypto.randomBytes(2*BLOCK+4096), before=crypto.createHash('sha256').update(data).digest('hex');
    await fs.writeFile(p,data); const handle=await fs.open(p,'r');const buffer=Buffer.alloc(BLOCK);
    try {
      let calls=[];const read=async(offset,length)=>{calls.push([offset,length]);return (await handle.read(buffer,0,length,offset)).bytesRead};
      const updates=[]; const full=await scanSurface({size:data.length,sector,mode:'full',read,progress:x=>updates.push(x)});
      assert.deepEqual(calls,[[0,BLOCK],[BLOCK,BLOCK],[2*BLOCK,4096]]); assert.equal(full.status,'completed');assert.equal(full.readBytes,data.length);assert.equal(updates.at(-1).readBytes,data.length);
      calls=[];const ac=new AbortController();const cancelled=await scanSurface({size:data.length,sector,mode:'full',signal:ac.signal,read:async(o,l)=>{const n=await read(o,l);ac.abort();return n;}});assert.equal(cancelled.status,'cancelled');assert.equal(calls.length,1);
      let failures=0; const broken=await scanSurface({size:data.length,sector,mode:'full',read:async(o,l)=>{failures++;if(o===BLOCK)throw Error('I/O');return l}});assert.equal(broken.status,'read-error');assert.equal(broken.failedOffset,BLOCK);assert.equal(broken.readBytes,BLOCK);assert.equal(failures,2);
      const short=await scanSurface({size:data.length,sector,mode:'full',read:async(o,l)=>l-1});assert.equal(short.status,'read-error');assert.equal(short.readBytes,0);
      const probe=await scanSurface({size,sector,mode:'quick',read:async(o,l)=>l});assert.equal(probe.readBytes,sample.bytes);assert.equal(probe.blocksRead,32);assert.ok(probe.readBytes<size);
    } finally {await handle.close()}
    assert.equal(crypto.createHash('sha256').update(await fs.readFile(p)).digest('hex'),before);
  } finally {await fs.rm(file,{recursive:true,force:true})}
  const parsed=parseResult({ok:true,counters:{Temperature:'31',TemperatureMax:'255',Wear:'5',PowerOnHours:'0',ReadErrorsTotal:'18446744073709551615',ReadErrorsCorrected:'18446744073709551616',ReadErrorsUncorrected:null,WriteErrorsTotal:'-1',WriteErrorsCorrected:42,ReadLatencyMax:'12',bogus:'90'}});
  assert.deepEqual(parsed.counters,{Temperature:'31',Wear:'5',PowerOnHours:'0',ReadErrorsTotal:'18446744073709551615',ReadLatencyMax:'12'});
  assert.equal(parseResult({ok:true,counters:{Temperature:null}}).available,false);assert.equal(parseResult({ok:false,reason:'driver'}).reason,'driver');
  const d={number:6,size,sector,serial:'abc',uniqueId:"x'y"};const query=makeScript(d);assert.match(query,/Get-StorageReliabilityCounter -Disk \$d/);assert.match(query,/'x''y'/);assert.throws(()=>makeScript({...d,number:'6;Remove-Disk'}));assert.doesNotMatch(query,/Set-Disk|Remove-Partition|Format-Volume/);
  const target={disk:6,size,serial:d.serial,uniqueId:d.uniqueId};const snapshot={disks:[d],errors:[]};assert.equal(resolveTarget(snapshot,target),d);assert.throws(()=>resolveTarget(snapshot,{...target,size:1}));assert.throws(()=>resolveTarget({...snapshot,demo:true},target));assert.throws(()=>resolveTarget({...snapshot,disks:[d,{...d,number:8}]},target));assert.throws(()=>resolveTarget({...snapshot,errors:['missing']},target));
  console.log('OK – health values, missing fields, disk identity, full and sampled reads, cancellation, errors, unchanged fixture');
})().catch(e=>{console.error(e);process.exitCode=1;});
