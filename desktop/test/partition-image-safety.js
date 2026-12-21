'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {plan,captureSet,descriptor}=require('../lib/partition-image');
const {assertDestination}=require('../lib/image-target');
const fixedVhd=require('../lib/fixed-vhd');
const reader=require('../lib/image-reader');
const M=1024**2;
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
const gptType='ebd0a0a2-b9e5-4433-87c0-68b6b72699c7';
(async()=>{
  const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'paker-partition-image-'));
  const newFolder=()=>fs.mkdtemp(path.join(tmp,'batch-'));
  try{
    for(const sector of [512,4096]){
      const source={number:1,serial:'virtual-1',uniqueId:'id-1',bus:'File Backed Virtual',style:sector===512?'MBR':'GPT',sector,size:10*M,readOnly:true,partitions:[{number:1,offset:M,size:3*M,gptType,mbrType:7},{number:2,offset:5*M,size:2*M,gptType,mbrType:7}]};
      const selection=source.partitions.map(descriptor),layout=plan(source,selection);
      assert.equal(layout.size,5*M);assert.equal(layout.ranges[1].firstLba,5*M/sector);
      assert.equal(layout.ranges[1].lastLba,7*M/sector-1);
      const data=crypto.randomBytes(source.size),imageFile=path.join(tmp,'fixture-'+sector);
      await fs.writeFile(imageFile,data);
      const h=await fs.open(imageFile,'r'),reads=[];
      const read=async(offset,length)=>{reads.push([offset,length]);const b=Buffer.alloc(length);const {bytesRead}=await h.read(b,0,length,offset);return b.subarray(0,bytesRead);};
      try{
        const folder=await newFolder(),updates=[];let checks=0;
        const batch=await captureSet({source,selection:[...selection].reverse(),folder,read,check:async()=>{checks++},progress:p=>updates.push(p)});
        assert.equal(batch.status,'completed');assert.equal(batch.verified,layout.size);assert.equal(checks,4);assert.deepEqual(batch.pending,[]);
        assert.equal(updates.at(-1).verified,layout.size);
        for(const [index,item] of batch.results.entries()){
          const part=layout.ranges[index],actual=await fs.readFile(item.file),expected=data.subarray(part.offset,part.offset+part.size),manifest=JSON.parse(await fs.readFile(item.manifest,'utf8'));
          assert.ok(item.file.endsWith('.pimg'));assert.ok(actual.equals(expected));assert.equal(manifest.format,'paker-raw-partition-v1');assert.equal(manifest.sha256,digest(actual));assert.deepEqual(manifest.source.partition,part);
          await assert.rejects(reader.openImage(item.file),/RAW/);
          const misleading=path.join(tmp,sector+'-'+index+'.img');await fs.copyFile(item.file,misleading);await fs.copyFile(item.manifest,misleading+'.sha256.json');
          assert.equal((await reader.readReport(misleading,part.size)).state,'invalid');
          await assert.rejects(fixedVhd.prepareSource(misleading),/raport SHA-256/);
        }
        assert.ok(reads.every(([o,n])=>layout.ranges.some(p=>o>=p.offset&&o+n<=p.offset+p.size)));
        const one=await captureSet({source,selection:[selection[1]],folder:await newFolder(),read});assert.equal(one.status,'completed');assert.equal(one.results.length,1);assert.equal(one.results[0].partition,2);
        // An already published first partition remains explicit when a later read fails.
        const badFolder=await newFolder();
        const bad=await captureSet({source,selection,folder:badFolder,read:async(o,n)=>{if(o>=5*M)throw Error('I/O');return read(o,n)}});
        assert.equal(bad.status,'failed');assert.equal(bad.results[0].status,'completed');assert.equal(bad.results[1].status,'failed');assert.equal(bad.verified,3*M);assert.ok(bad.results[1].partial);await assert.rejects(fs.stat(path.join(badFolder,'partition-2.pimg')));
        const ac=new AbortController();
        const stopped=await captureSet({source,selection,folder:await newFolder(),signal:ac.signal,read:async(o,n)=>{ac.abort();return read(o,n)}});
        assert.equal(stopped.status,'cancelled');assert.deepEqual(stopped.pending,[2]);assert.equal(stopped.results[0].status,'cancelled');
        let checks2=0;
        const changed=await captureSet({source,selection,folder:await newFolder(),read,check:async()=>{if(++checks2===2)throw Error('identity changed')}});
        assert.equal(changed.status,'failed');assert.equal(changed.results[0].status,'failed');assert.deepEqual(changed.pending,[2]);
        const collision=await captureSet({source,selection,folder,read});assert.equal(collision.status,'failed');assert.equal(collision.failedPartition,1);
      }finally{await h.close();}
      assert.equal(digest(await fs.readFile(imageFile)),digest(data));
      for(const src of [{...source,readOnly:false},{...source,boot:true},{...source,bus:'USB'},{...source,sector:1024},{...source,partitions:[source.partitions[0],{...source.partitions[1],offset:3*M}]},{...source,partitions:[source.partitions[0],{...source.partitions[1],mbrType:66,gptType:'5808c8aa-7e8f-42e0-85d2-e1e90434cfb3'}]}]) assert.throws(()=>plan(src,selection));
      assert.throws(()=>plan(source,[]));assert.throws(()=>plan(source,[selection[0],selection[0]]));assert.throws(()=>plan(source,[{...selection[0],size:sector}]));
      const dst={number:2,uniqueId:'id-2',size:20*M,partitions:[{letter:'T',offset:M,volume:{fs:'NTFS',free:7*M}}]};
      assert.equal(assertDestination({disks:[source,dst]},source,'T',true,layout.size).disk,2);
      assert.throws(()=>assertDestination({disks:[source,{...dst,partitions:[{...dst.partitions[0],volume:{fs:'NTFS',free:5*M}}]}]},source,'T',true,layout.size),/mało/);
    }
    console.log('OK – selected virtual partitions, 512/4096, GPT/MBR, exact range SHA-256/readback, no disk-image confusion, I/O, cancellation, stale layout, no overwrite and capacity');
  }finally{await fs.rm(tmp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
