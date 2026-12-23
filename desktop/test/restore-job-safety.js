'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const table=require('../lib/table'),{create,targets,fitGpt}=require('../lib/restore-job');
const M=1024*1024,S=512,basic=table.GUID.basic;
(async()=>{
  const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'paker-przywracanie-')));
  try{
    const size=12*M,parts=[{start:2048,sectors:4*2048,type:basic},{start:6*2048,sectors:3*2048,type:basic}],img=crypto.randomBytes(size);
    img.fill(0,0,M);for(const w of table.build('GPT',parts,S,size/S))w.data.copy(img,w.lba*S);
    const file=path.join(root,'k.img'),sha=b=>crypto.createHash('sha256').update(b).digest('hex');await fs.writeFile(file,img);
    await fs.writeFile(file+'.sha256.json',JSON.stringify({format:'paker-raw-image-v1',verified:true,size,sector:S,sha256:sha(img),source:{model:'M',serial:'ORYG',uniqueId:'UO'}}));
    const boot=Buffer.alloc(S);boot.write('NTFS    ',3,'latin1');boot.writeUInt16LE(S,11);boot[13]=8;boot.writeUInt32LE(2048,28);boot.writeBigUInt64LE(4095n,40);
    const pimg=crypto.randomBytes(2*M);boot.copy(pimg,0);boot.copy(pimg,2*M-S);const pf=path.join(root,'p.pimg');await fs.writeFile(pf,pimg);
    await fs.writeFile(pf+'.sha256.json',JSON.stringify({format:'paker-raw-partition-v1',verified:true,size:2*M,sector:S,sha256:sha(pimg),source:{serial:'ORYG',partition:{offset:M}}}));
    let snap,log=[],dev;
    const mk=async(n,extra={})=>{dev=path.join(root,'dysk');await fs.writeFile(dev,Buffer.alloc(n,0xEE));
      snap={errors:[],disks:[{number:0,serial:'SYS',uniqueId:'U0',size:99*M,sector:S,boot:true,partitions:[{number:1,offset:M,size:50*M,letter:'C',boot:true}]},{number:1,serial:'KOPIE',uniqueId:'U1',size:99*M,sector:S,partitions:[{number:1,offset:M,size:90*M,letter:'E'}]},
        {number:2,serial:'CEL',uniqueId:'U2',size:n,sector:S,bus:'SATA',partitions:[{number:1,offset:3*M,size:4*M,letter:'F',gptType:basic,volume:{fs:'NTFS',label:'Stara',size:4*M,free:M}}],...extra}]};log=[];};
    const deps={listDisks:async()=>structuredClone(snap),resolveTarget:(s,t)=>{const d=s.disks.find(x=>x.number===t.disk&&x.uniqueId===t.uniqueId&&x.size===t.size);if(!d)throw Error('tożsamość');return d;},
      runScript:async x=>{log.push(/-IsOffline \$true/.test(x)?'detach':/Clear-Disk/.test(x)?'wipe':/extend filesystem/.test(x)?'extend':'attach');if(deps.noOffline&&/-IsOffline \$true/.test(x))throw Error('Not Supported');},imageDirectory:async f=>({file:f,letter:'E'}),open:async()=>{log.push('open');deps.onOpen?.();return fs.open(dev,'r+');}};
    const job=create(deps),sig=()=>new AbortController().signal,get=async()=>fs.readFile(dev);
    const T=n=>({disk:2,uniqueId:'U2',serial:'CEL',size:n});

    await mk(size);let x=await job.inspect(file,sig());assert.equal(x.info.style,'GPT');assert.deepEqual(x.targets.map(t=>!!t.reason),[true,true,false]);assert.match(x.targets[0].reason,/działa Windows/);assert.match(x.targets[1].reason,/plik kopii/);
    let r=await job.start(x.info,T(size),sig());assert.equal(r.status,'completed',JSON.stringify(r));assert.ok((await get()).equals(img));assert.deepEqual(log,['detach','open','attach']);
    for(const bad of [{disk:0,uniqueId:'U0',size:99*M},{disk:1,uniqueId:'U1',size:99*M},{disk:2,uniqueId:'X',size}]){log=[];await assert.rejects(job.start(x.info,bad,sig()));assert.deepEqual(log,[]);}
    // większy i mniejszy dysk: zapasowa GPT na nowym końcu, dane partycji bez zmian
    for(const n of [20*M,10*M]){await mk(n);x=await job.inspect(file,sig());r=await job.start(x.info,T(n),sig());assert.equal(r.status,'completed',JSON.stringify(r));const b=await get();
      const rd=(l,c)=>b.subarray(l*S,(l+c)*S),got=table.parse(rd,S,n/S);assert.deepEqual(got.parts.map(p=>[p.start,p.sectors]),parts.map(p=>[p.start,p.sectors]));assert.ok(b.subarray(M,9*M).equals(img.subarray(M,9*M)));
      const back=rd(n/S-1,1);assert.equal(back.toString('latin1',0,8),'EFI PART');assert.equal(Number(back.readBigUInt64LE(24)),n/S-1);const c=Buffer.from(back),crc=c.readUInt32LE(16);c.writeUInt32LE(0,16);assert.equal(table.crc32(c.subarray(0,92)),crc);assert.equal(Number(rd(1,1).readBigUInt64LE(32)),n/S-1);}
    await mk(9*M);x=await job.inspect(file,sig());assert.match(x.targets[2].reason,/za mały/);await assert.rejects(job.start(x.info,T(9*M),sig()),/za mały/);assert.ok((await get()).every(v=>v===0xEE));
    // podłączony oryginał: nowy dysk zostaje odłączony
    await mk(size);snap.disks.push({number:3,serial:'ORYG',uniqueId:'UO',size,sector:S,partitions:[]});x=await job.inspect(file,sig());r=await job.start(x.info,T(size),sig());assert.equal(r.status,'completed');assert.deepEqual(log,['detach','open']);assert.match(r.warnings[0],/te same identyfikatory/);
    // pendrive bez trybu offline
    await mk(size,{bus:'USB'});deps.noOffline=true;x=await job.inspect(file,sig());r=await job.start(x.info,T(size),sig());assert.equal(r.status,'completed');assert.deepEqual(log,['detach','wipe','open','attach']);
    x=await job.inspect(pf,sig());await assert.rejects(async()=>{const q=await job.start(x.info,{...T(size),offset:3*M,partSize:4*M},sig());if(q.status!=='completed')throw Error(q.error);});assert.ok(!log.slice(4).includes('wipe'));deps.noOffline=false;
    // partycja: poza jej granicami nic się nie zmienia, NTFS dostaje nowe położenie
    await mk(size);x=await job.inspect(pf,sig());assert.deepEqual(x.targets.filter(t=>!t.reason).map(t=>[t.disk,t.offset]),[[2,3*M]]);
    r=await job.start(x.info,{...T(size),offset:3*M,partSize:4*M},sig());assert.equal(r.status,'completed',JSON.stringify(r));let b=await get();
    assert.ok(b.subarray(0,3*M).every(v=>v===0xEE)&&b.subarray(5*M).every(v=>v===0xEE));assert.ok(b.subarray(3*M+S,5*M-S).equals(pimg.subarray(S,2*M-S)));assert.equal(b.readUInt32LE(3*M+28),3*M/S);assert.equal(b.readUInt32LE(5*M-S+28),3*M/S);assert.ok(log.includes('extend'));
    // uszkodzona kopia i przerwanie podczas sprawdzania: dysk nietknięty
    const dirty=Buffer.from(img);dirty[5*M]^=1;await fs.writeFile(file,dirty);await mk(size);x=await job.inspect(file,sig());r=await job.start(x.info,T(size),sig());assert.equal(r.status,'failed');assert.equal(r.writeAttempted,false);assert.deepEqual(log,[]);assert.ok((await get()).every(v=>v===0xEE));
    await fs.writeFile(file,img);x=await job.inspect(file,sig());let c=new AbortController();r=await job.start(x.info,T(size),c.signal,p=>{if(p.prechecked>=2*M)c.abort();});assert.equal(r.status,'cancelled');assert.deepEqual(log,[]);
    // przerwanie w trakcie zapisu: początek dysku jest pusty, a dysk wraca do Windows
    c=new AbortController();deps.onOpen=()=>c.abort();r=await job.start(x.info,T(size),c.signal);deps.onOpen=null;assert.equal(r.status,'uncertain');assert.ok((await get()).subarray(0,M).every(v=>v===0));assert.equal(log.at(-1),'attach');
    // kopia bez raportu
    await fs.unlink(file+'.sha256.json');await mk(size);x=await job.inspect(file,sig());assert.equal(x.info.reported,false);r=await job.start(x.info,T(size),sig());assert.equal(r.status,'completed');assert.ok((await get()).equals(img));
    assert.throws(()=>fitGpt((l,k)=>Buffer.alloc(k*S),S,1000),/GPT/);
    console.log('PASS: przywracanie – cały dysk, większy, mniejszy, pendrive, partycja, uszkodzona kopia, przerwanie, chronione dyski');
  }finally{await fs.rm(root,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1);});
