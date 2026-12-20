'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const sync=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const vhd=require('../lib/fixed-vhd');
const {createImage,CHUNK}=require('../lib/image');
const {assertVhdDestination}=require('../lib/vhd-target');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
(async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'paker-fixed-vhd-'));
  try {
    const source=crypto.randomBytes(4*CHUNK),raw=path.join(dir,'source.img');
    const image=await createImage({size:source.length,sector:512,read:async(o,l)=>source.subarray(o,o+l),output:raw});assert.equal(image.status,'completed');
    const known=sha(source),prepared=await vhd.prepareSource(raw);assert.equal(prepared.hash,known);assert.equal(prepared.size,source.length);
    const output=path.join(dir,'clone.vhd');const updates=[];const done=await vhd.createFixedVhd({source:raw,output,expected:prepared,progress:p=>updates.push(p)});assert.equal(done.status,'completed',JSON.stringify(done));
    const file=await fs.readFile(output),footer=file.subarray(source.length);assert.equal(file.length,source.length+512);assert.ok(file.subarray(0,source.length).equals(source));assert.equal(done.payloadSha256,known);assert.equal(done.sha256,sha(file));assert.equal(updates.at(-1).verified,source.length);
    // Independently decode fixed VHD footer fields and validate one's complement checksum.
    assert.equal(footer.toString('ascii',0,8),'conectix');assert.equal(footer.readUInt32BE(8),2);assert.equal(footer.readUInt32BE(12),0x10000);assert.equal(footer.readBigUInt64BE(16),0xffffffffffffffffn);assert.equal(Number(footer.readBigUInt64BE(40)),source.length);assert.equal(Number(footer.readBigUInt64BE(48)),source.length);assert.equal(footer.readUInt32BE(60),2);assert.ok(footer.readUInt16BE(56)>0);assert.ok(footer[58]>0&&footer[59]>0);const check=Buffer.from(footer);check.fill(0,64,68);assert.equal(footer.readUInt32BE(64),(~check.reduce((a,b)=>a+b,0))>>>0);assert.equal(footer[74]>>>4,4);assert.equal(footer[76]>>>6,2);
    const report=JSON.parse(await fs.readFile(done.manifest,'utf8'));assert.equal(report.format,'paker-fixed-vhd-v1');assert.equal(report.sha256,sha(file));assert.equal(report.payloadSha256,known);assert.equal(report.virtualSize,source.length);assert.equal(report.size,file.length);
    await assert.rejects(fs.stat(output+'.partial'));await assert.rejects(vhd.createFixedVhd({source:raw,output}),/istnieje/);assert.equal(sha(await fs.readFile(output)),done.sha256);assert.equal(sha(await fs.readFile(raw)),known);
    const bad=Buffer.from(footer);bad[30]^=1;assert.throws(()=>vhd.validateFooter(bad,source.length),/stopka/);assert.throws(()=>vhd.buildFooter(vhd.MAX+512));assert.throws(()=>vhd.buildFooter(513));assert.throws(()=>vhd.assertGeometry(source.length,4096));assert.ok(vhd.validateFooter(vhd.buildFooter(vhd.MAX),vhd.MAX));
    const halt=path.join(dir,'halt.vhd'),ac=new AbortController();const stopped=await vhd.createFixedVhd({source:raw,output:halt,signal:ac.signal,progress:p=>{if(p.copied>0)ac.abort();}});assert.equal(stopped.status,'cancelled');await assert.rejects(fs.stat(halt));assert.ok(await fs.stat(halt+'.partial'));
    const before=path.join(dir,'before.vhd'),early=new AbortController();early.abort();assert.equal((await vhd.createFixedVhd({source:raw,output:before,signal:early.signal})).status,'cancelled');await assert.rejects(fs.stat(before+'.partial'));
    const race=path.join(dir,'race.vhd');const collision=await vhd.createFixedVhd({source:raw,output:race,beforePublish:async()=>fs.writeFile(race,'existing',{flag:'wx'})});assert.equal(collision.status,'failed');assert.equal(await fs.readFile(race,'utf8'),'existing');
    const tamper=path.join(dir,'tamper.vhd');const t=await vhd.createFixedVhd({source:raw,output:tamper,beforePublish:async()=>fs.appendFile(tamper+'.partial','x')});assert.equal(t.status,'failed');await assert.rejects(fs.stat(tamper));
    const changed=path.join(dir,'changed.vhd');const ch=await vhd.createFixedVhd({source:raw,output:changed,beforePublish:async()=>fs.appendFile(raw+'.sha256.json',' ')});assert.equal(ch.status,'failed');await assert.rejects(fs.stat(changed));
    const invalid=path.join(dir,'invalid.img');await fs.writeFile(invalid,source);await assert.rejects(vhd.prepareSource(invalid),/raport/);await fs.writeFile(invalid+'.sha256.json',JSON.stringify({format:'paker-raw-image-v1',verified:true,size:source.length,sector:4096,sha256:known}));await assert.rejects(vhd.prepareSource(invalid),/512 B/);
    const wrong=path.join(dir,'wrong.vhd');await fs.writeFile(invalid+'.sha256.json',JSON.stringify({format:'paker-raw-image-v1',verified:true,size:source.length,sector:512,sha256:'0'.repeat(64)}));const mismatch=await vhd.createFixedVhd({source:invalid,output:wrong});assert.equal(mismatch.status,'failed');assert.match(mismatch.error,/nie zgadza/);await assert.rejects(fs.stat(wrong));
    const mutation=path.join(dir,'mutation.vhd');await fs.writeFile(invalid+'.sha256.json',JSON.stringify({format:'paker-raw-image-v1',verified:true,size:source.length,sector:512,sha256:known}));let mutated=false;const m=await vhd.createFixedVhd({source:invalid,output:mutation,progress:()=>{if(!mutated){sync.appendFileSync(invalid,'x');mutated=true;}}});assert.equal(m.status,'failed');await assert.rejects(fs.stat(mutation));
    const p={offset:1048576,letter:'T',volume:{fs:'NTFS',free:20*CHUNK}},d={number:1,uniqueId:'id',serial:'serial',size:50*CHUNK,partitions:[p]},snap={disks:[d],errors:[]};assert.equal(assertVhdDestination(snap,'T',source.length+512).disk,1);assert.throws(()=>assertVhdDestination(snap,'T',50*CHUNK),/wolnego/);assert.throws(()=>assertVhdDestination({...snap,disks:[{...d,readOnly:true}]},'T',512));assert.throws(()=>assertVhdDestination({...snap,disks:[{...d,partitions:[{...p,volume:{fs:'exFAT',free:20*CHUNK}}]}]},'T',512));assert.throws(()=>assertVhdDestination({...snap,disks:[d,{...d,number:2}]},'T',512));
    console.log('OK – fixed VHD footer and checksum, exact RAW payload, full SHA-256, no overwrite, cancel, mutations, invalid reports, supported geometry and NTFS target');
  }finally{await fs.rm(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
