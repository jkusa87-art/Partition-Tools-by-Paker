'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {createImage,CHUNK}=require('../lib/image');
const {assertSource,assertDestination}=require('../lib/image-target');
(async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'paker-image-'));
  try {
    const source=crypto.randomBytes(2*CHUNK+4096),size=source.length,sector=4096;
    const hash=crypto.createHash('sha256').update(source).digest('hex'),read=async(offset,length)=>source.subarray(offset,offset+length);
    const output=path.join(dir,'sample.img'),updates=[];let checks=0;
    const done=await createImage({size,sector,read,output,progress:x=>updates.push(x),beforePublish:async()=>{checks++},metadata:{model:'fixture'}});
    assert.equal(done.status,'completed');assert.equal(done.sha256,hash);assert.equal(checks,1);assert.equal(updates.at(-1).verified,size);assert.ok((await fs.readFile(output)).equals(source));assert.equal(JSON.parse(await fs.readFile(done.manifest,'utf8')).sha256,hash);await assert.rejects(fs.stat(output+'.partial'));
    await assert.rejects(createImage({size,sector,read,output}),/istnieje/);assert.ok((await fs.readFile(output)).equals(source));
    const cancel=path.join(dir,'cancel.img'),ac=new AbortController();let reads=0;
    const stopped=await createImage({size,sector,output:cancel,signal:ac.signal,read:async(o,l)=>{reads++;ac.abort();return read(o,l)}});assert.equal(stopped.status,'cancelled');assert.equal(reads,1);await assert.rejects(fs.stat(cancel));assert.ok(await fs.stat(cancel+'.partial'));
    const bad=path.join(dir,'bad.img');const fail=await createImage({size,sector,output:bad,read:async(o,l)=>{if(o>=CHUNK)throw Error('I/O');return read(o,l)}});assert.equal(fail.status,'failed');assert.equal(fail.copied,CHUNK);await assert.rejects(fs.stat(bad));assert.equal((await fs.stat(bad+'.partial')).size,CHUNK);
    const change=path.join(dir,'change.img');const changed=await createImage({size,sector,output:change,read,beforePublish:async()=>{throw Error('identity changed')}});assert.equal(changed.status,'failed');await assert.rejects(fs.stat(change));assert.equal((await fs.stat(change+'.partial')).size,size);
    const tamper=path.join(dir,'tamper.img');const altered=await createImage({size,sector,output:tamper,read,beforePublish:async()=>{await fs.appendFile(tamper+'.partial','tamper')}});assert.equal(altered.status,'failed');await assert.rejects(fs.stat(tamper));
    const collision=path.join(dir,'collision.img');const raced=await createImage({size,sector,output:collision,read,beforePublish:async()=>{await fs.writeFile(collision,'do-not-overwrite',{flag:'wx'})}});assert.equal(raced.status,'failed');assert.equal(await fs.readFile(collision,'utf8'),'do-not-overwrite');
    assert.equal(crypto.createHash('sha256').update(source).digest('hex'),hash);
    const src={number:1,serial:'s',uniqueId:'one',size,sector,readOnly:true,partitions:[]};const dst={number:2,serial:'d',uniqueId:'two',size:10*size,partitions:[{offset:4096,letter:'D',volume:{fs:'NTFS',free:9*size}}]};
    const snap={disks:[src,dst],errors:[]};assert.equal(assertSource(src),src);assert.throws(()=>assertSource({...src,readOnly:false}));assert.throws(()=>assertSource({...src,boot:true}));assert.equal(assertDestination(snap,src,'D').disk,2);
    assert.throws(()=>assertDestination({...snap,disks:[src,{...dst,number:1}]},src,'D'),/inny dysk/);
    assert.throws(()=>assertDestination({...snap,disks:[src,{...dst,partitions:[{...dst.partitions[0],volume:{fs:'exFAT',free:9*size}}]}]},src,'D'),/NTFS/);
    assert.throws(()=>assertDestination({...snap,disks:[src,{...dst,partitions:[{...dst.partitions[0],volume:{fs:'NTFS',free:1}}]}]},src,'D'),/mało/);
    assert.throws(()=>assertDestination({...snap,disks:[src,dst,{...dst,number:3}]},src,'D'));
    console.log('OK – image SHA-256, readback, cancellation, partial errors, no overwrite, stable source and distinct NTFS destination');
  } finally {await fs.rm(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
