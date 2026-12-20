'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {CHUNK}=require('../lib/image');
const {restoreVerified}=require('../lib/restore-core');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
(async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'paker-restore-core-'));const original=crypto.randomBytes(2*CHUNK+4096),size=original.length,known=sha(original),sourceFile=path.join(dir,'source.raw'),targetFile=path.join(dir,'test-target.raw');
  await fs.writeFile(sourceFile,original);const untouched=Buffer.alloc(size,0xa5);await fs.writeFile(targetFile,untouched);
  const src=await fs.open(sourceFile,'r'),dst=await fs.open(targetFile,'r+');let journal=[],writes=0,flushes=0;
  const read=async(h,o,l)=>{const b=Buffer.alloc(l),r=await h.read(b,0,l,o);return b.subarray(0,r.bytesRead);};
  const opts={size,sector:4096,sha256:known,readSource:(o,l)=>read(src,o,l),readTarget:(o,l)=>read(dst,o,l),writeTarget:async(o,b)=>{writes++;return (await dst.write(b,0,b.length,o)).bytesWritten;},flushTarget:async()=>{flushes++;await dst.sync();},guardSource:async()=>{},guardTarget:async()=>{},journal:async e=>journal.push(e)};
  async function reset(){await dst.write(untouched,0,size,0);await dst.sync();writes=flushes=0;journal=[];}
  try{
    const r=await restoreVerified(opts);assert.equal(r.status,'completed',JSON.stringify(r));assert.equal(r.prechecked,size);assert.equal(r.written,size);assert.equal(r.verified,size);assert.equal(flushes,1);assert.equal(sha(await fs.readFile(targetFile)),known);assert.equal(sha(await fs.readFile(sourceFile)),known);assert.deepEqual(journal.map(e=>e.event),['restore-before-write','restore-verified']);
    await reset();const bad=await restoreVerified({...opts,sha256:'0'.repeat(64)});assert.equal(bad.status,'failed');assert.equal(writes,0);assert.equal(journal.length,0);assert.ok((await fs.readFile(targetFile)).equals(untouched));
    const early=new AbortController();early.abort();assert.equal((await restoreVerified({...opts,signal:early.signal})).status,'cancelled');assert.equal(writes,0);
    const preCancel=new AbortController();const before=await restoreVerified({...opts,signal:preCancel.signal,readSource:async(o,l)=>{preCancel.abort();return opts.readSource(o,l);}});assert.equal(before.status,'cancelled');assert.equal(writes,0);
    const journalFail=await restoreVerified({...opts,journal:async()=>{throw Error('journal error')}});assert.equal(journalFail.status,'failed');assert.equal(writes,0);
    let guards=0;const changed=await restoreVerified({...opts,guardTarget:async()=>{if(++guards===3)throw Error('target changed')}});assert.equal(changed.status,'failed');assert.equal(writes,0);assert.ok((await fs.readFile(targetFile)).equals(untouched));
    await reset();const during=new AbortController();const partial=await restoreVerified({...opts,signal:during.signal,writeTarget:async(o,b)=>{const n=await opts.writeTarget(o,b);during.abort();return n;}});assert.equal(partial.status,'uncertain');assert.equal(partial.writeAttempted,true);assert.equal(partial.written,CHUNK);assert.equal(journal.at(-1).event,'restore-stopped');
    await reset();const incomplete=await restoreVerified({...opts,writeTarget:async(o,b)=>{await dst.write(b,0,512,o);return 512;}});assert.equal(incomplete.status,'uncertain');assert.equal(incomplete.writeAttempted,true);assert.equal(incomplete.written,0);
    await reset();const corrupted=await restoreVerified({...opts,readTarget:async(o,l)=>Buffer.alloc(l,0)});assert.equal(corrupted.status,'uncertain');assert.match(corrupted.error,/SHA-256/);assert.equal(corrupted.verified,size);
    await reset();let reads=0;const sourceChanged=await restoreVerified({...opts,readSource:async(o,l)=>{const b=await opts.readSource(o,l);if(++reads>3)b[0]^=1;return b;}});assert.equal(sourceChanged.status,'uncertain');assert.match(sourceChanged.error,/zmieniło/);
    await reset();let n=0;const unplug=await restoreVerified({...opts,guardTarget:async()=>{if(++n===5)throw Error('target unplugged')}});assert.equal(unplug.status,'uncertain');assert.equal(writes,1);
    await assert.rejects(restoreVerified({...opts,sector:1024}));await assert.rejects(restoreVerified({...opts,guardTarget:null}));assert.equal(sha(await fs.readFile(sourceFile)),known);
    console.log('OK – file-backed restore engine, source verified before writes, guards, exact writes, readback, journal, cancellation and uncertain partial failures');
  }finally{await src.close();await dst.close();await fs.rm(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
