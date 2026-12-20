'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const sync=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const table=require('../lib/table');
const {inspectImage,readHex}=require('../lib/image-reader');
const {createImage,CHUNK}=require('../lib/image');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const fixture=(sector,style)=>{const total=8192,buffer=Buffer.alloc(total*sector),parts=[{start:64,sectors:300,type:style==='GPT'?table.GUID.basic:7},{start:512,sectors:1024,type:style==='GPT'?table.GUID.linux:0x83}];for(const s of table.build(style,parts,sector,total))s.data.copy(buffer,s.lba*sector);buffer.write('TEST',parts[0].start*sector);return buffer;};
(async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'paker-image-reader-'));
  try{
    const source=fixture(512,'MBR'),file=path.join(dir,'sample.img');
    const backup=await createImage({size:source.length,sector:512,read:async(o,l)=>source.subarray(o,o+l),output:file});assert.equal(backup.status,'completed');
    const known=sha(source),r=await inspectImage(file);assert.equal(r.hashStatus,'match');assert.equal(r.sha256,known);assert.equal(r.sector,512);assert.equal(r.sectorSource,'report');assert.equal(r.layout.style,'MBR');assert.deepEqual(r.layout.parts.map(p=>[p.offset,p.size]),[[64*512,300*512],[512*512,1024*512]]);assert.ok(r.hex.startsWith('000000000000'));
    const hex=await readHex(file,r.fingerprint,64*512);assert.ok(hex.hex.includes('TEST'));assert.ok(hex.hex.includes('54 45 53 54'));assert.equal(hex.length,512);assert.equal((await readHex(file,r.fingerprint,source.length-4)).length,4);
    await assert.rejects(readHex(file,r.fingerprint,-1),/offset/i);await assert.rejects(readHex(file,r.fingerprint,source.length),/poza/);await assert.rejects(readHex(file,r.fingerprint,0.5));assert.equal(sha(await fs.readFile(file)),known);
    const gpt=fixture(4096,'GPT'),g=path.join(dir,'gpt.img');await fs.writeFile(g,gpt);const raw=await inspectImage(g,{sectorChoice:4096,verify:false});assert.equal(raw.hashStatus,'not-checked');assert.equal(raw.sectorSource,'manual');assert.equal(raw.layout.style,'GPT');assert.equal(raw.layout.parts.length,2);assert.equal(raw.layout.parts[1].offset,512*4096);
    const noReport=await inspectImage(g,{sectorChoice:4096});assert.equal(noReport.hashStatus,'no-reference');assert.equal(noReport.sha256,sha(gpt));const assumed=await inspectImage(g,{verify:false});assert.equal(assumed.sectorSource,'assumed');assert.equal(assumed.layout,null);
    // Valid-looking manifest with contradictory geometry does not silently replace the manual selection.
    await fs.writeFile(g+'.sha256.json',JSON.stringify({format:'paker-raw-image-v1',verified:true,size:gpt.length,sector:4096,sha256:sha(gpt)}));assert.equal((await inspectImage(g,{verify:false})).sector,4096);const conflict=await inspectImage(g,{sectorChoice:512,verify:false});assert.equal(conflict.geometryConflict,true);assert.equal(conflict.layout,null);
    const handle=await fs.open(file,'r+');await handle.write(Buffer.from('changed'),0,7,CHUNK);await handle.close();const mismatch=await inspectImage(file);assert.equal(mismatch.hashStatus,'mismatch');assert.notEqual(mismatch.sha256,known);await assert.rejects(readHex(file,r.fingerprint,0),/zmieniony|zmienił/);
    await fs.writeFile(file+'.sha256.json','{broken');const badReport=await inspectImage(file);assert.equal(badReport.hashStatus,'invalid-report');assert.equal(badReport.reportState,'invalid');
    await fs.writeFile(file+'.sha256.json',Buffer.alloc(64*1024+1));assert.equal((await inspectImage(file)).hashStatus,'invalid-report');
    const corrupted=path.join(dir,'corrupted.img'),bad=Buffer.from(source);bad.writeUInt32LE(8190,454);await fs.writeFile(corrupted,bad);const invalid=await inspectImage(corrupted,{verify:false});assert.equal(invalid.layout,null);assert.match(invalid.layoutError,/granice/);
    const overlap=Buffer.from(source);overlap.writeUInt32LE(65,470);await fs.writeFile(corrupted,overlap);assert.equal((await inspectImage(corrupted,{verify:false})).layout,null);
    const badGPT=Buffer.from(gpt);badGPT[4096+16]^=1;await fs.writeFile(g,badGPT);const gp=await inspectImage(g,{sectorChoice:4096,verify:false});assert.equal(gp.layout,null);assert.match(gp.layoutError,/suma kontrolna/);
    const truncated=path.join(dir,'truncated.img');await fs.writeFile(truncated,Buffer.alloc(513));assert.match((await inspectImage(truncated,{verify:false})).layoutError,/Rozmiar/);
    const ct=new AbortController();const stopped=await inspectImage(g,{sectorChoice:4096,signal:ct.signal,progress:()=>ct.abort()});assert.equal(stopped.status,'cancelled');assert.equal(stopped.readBytes,0);
    const change=path.join(dir,'change.img');await fs.writeFile(change,source);let changed=false;await assert.rejects(inspectImage(change,{progress:()=>{if(!changed){sync.appendFileSync(change,'x');changed=true;}}}),/zmienił/);
    const changedReport=path.join(dir,'changed-report.img');await fs.writeFile(changedReport,source);await fs.writeFile(changedReport+'.sha256.json',JSON.stringify({format:'paker-raw-image-v1',verified:true,size:source.length,sector:512,sha256:known}));let edited=false;const changedManifest=await inspectImage(changedReport,{progress:()=>{if(!edited){sync.appendFileSync(changedReport+'.sha256.json',' ');edited=true;}}});assert.equal(changedManifest.hashStatus,'invalid-report');
    await assert.rejects(inspectImage(file+'.partial'));await assert.rejects(inspectImage(file,{sectorChoice:1024}));await assert.rejects(inspectImage(dir));
    console.log('OK – image reader MBR/GPT 512/4096, manifest match/mismatch/missing/corruption/change, bounded HEX, malformed layouts, cancellation, mutations, read-only source');
  }finally{await fs.rm(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
