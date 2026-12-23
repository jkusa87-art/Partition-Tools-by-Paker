'use strict';
const assert=require('node:assert/strict');
const {plan,destination,shadowTargets,reader,ntfsBytes}=require('../lib/copy-job');
const M=1024*1024,G=1024*M;
const basic='{ebd0a0a2-b9e5-4433-87c0-68b6b72699c7}',vol=(fs,size,free)=>({fs,size,free});
const src={number:0,serial:'S0',uniqueId:'U0',size:100*G,sector:512,style:'GPT',boot:true,system:true,partitions:[
  {number:1,offset:M,size:100*M,letter:null,gptType:basic,guid:'a',system:true,volume:vol('FAT32',96*M,60*M)},
  {number:3,offset:200*M,size:50*G,letter:'C',gptType:basic,guid:'c',boot:true,bitlocker:'On',volume:vol('NTFS',50*G,20*G)},
  {number:4,offset:200*M+50*G,size:40*G,letter:'D',gptType:basic,guid:'d',volume:vol('NTFS',40*G,39*G)}]};
const other={number:1,serial:'S1',uniqueId:'U1',size:500*G,sector:512,partitions:[{number:1,offset:M,size:499*G,letter:'E',volume:vol('NTFS',499*G,400*G)},{number:2,offset:499*G+2*M,size:G/2,letter:'F',volume:vol('exFAT',G/2,G/2)}]};
const snap={disks:[src,other],errors:[]};
const sel=(...n)=>src.partitions.filter(p=>n.includes(p.number)).map(({number,offset,size,guid,gptType})=>({number,offset,size,guid,gptType}));
(async()=>{
  const whole={scope:'disk',mode:'normal'};assert.deepEqual(plan(src,whole),[{scope:'disk',offset:0,size:src.size,partition:null}]);
  const two={scope:'partitions',mode:'normal',selection:sel(4,1)};const r=plan(src,two);assert.deepEqual(r.map(x=>x.partition.number),[1,4]);assert.equal(r[1].partition.firstLba,r[1].offset/512);
  for(const bad of [[],[...sel(1),...sel(1)],[{...sel(1)[0],size:101*M}],[{number:9,offset:0}],null])assert.throws(()=>plan(src,{scope:'partitions',selection:bad}));
  assert.throws(()=>plan({...src,sector:520},whole));assert.throws(()=>plan(src,{scope:'inne'}));
  // cel: inny dysk; na tym samym dysku tylko kopia partycji i tylko na partycji, której nie kopiujemy
  assert.equal(destination(snap,src,whole,plan(src,whole),'E').own,false);
  assert.throws(()=>destination(snap,src,whole,plan(src,whole),'D'),/innym dysku/);
  const c={scope:'partitions',mode:'normal',selection:sel(1)};assert.equal(destination(snap,src,c,plan(src,c),'D').own,true);
  assert.throws(()=>destination(snap,src,{...c,mode:'rescue'},plan(src,c),'D'),/innym dysku/);
  assert.throws(()=>destination(snap,src,two,r,'D'),/właśnie kopiujesz/);
  assert.throws(()=>destination(snap,src,c,plan(src,c),'F'),/NTFS/);
  const big={scope:'partitions',mode:'normal',selection:sel(3)};assert.throws(()=>destination(snap,src,big,plan(src,big),'D'),/wolnego miejsca/);
  assert.throws(()=>destination({...snap,errors:['x']},src,c,plan(src,c),'E'));assert.throws(()=>destination(snap,src,c,plan(src,c),'Z'));
  assert.deepEqual(shadowTargets(src,plan(src,whole)).map(p=>p.letter),['C','D']);assert.deepEqual(shadowTargets(src,plan(src,c)),[]);assert.deepEqual(shadowTargets({...src,offline:true},plan(src,whole)),[]);
  // odczyt składany: dysk = 0x11, migawka A = 0xAA (reszta partycji z dysku), B zaszyfrowana = 0xBB + kopia sektora startowego + zera
  const boot=Buffer.alloc(512,0x77),fill=v=>async(p,l,o,t)=>{o.fill(v,t,t+l);};let raw=[];
  const read=reader({raw:async(p,l,o,t)=>{raw.push([p,l]);o.fill(0x11,t,t+l);},shadows:[{offset:4096,size:8192,length:7680,read:fill(0xAA)},{offset:20480,size:4096,length:1536,bootAt:2048,encrypted:true,boot,read:fill(0xBB)}]});
  const all=await read(0,32768),want=Buffer.alloc(32768,0x11);want.fill(0xAA,4096,4096+7680);want.fill(0xBB,20480,22016);want.fill(0,22016,22528);want.fill(0x77,22528,23040);want.fill(0,23040,24576);assert.ok(all.equals(want));
  assert.ok(raw.every(([p,l])=>p+l<=20480||p>=24576),'zaszyfrowana partycja nie jest czytana wprost');
  for(let i=0;i<300;i++){const a=Math.floor(Math.random()*64)*512,l=512*(1+Math.floor(Math.random()*(64-a/512)));assert.ok((await read(a,l)).equals(want.subarray(a,a+l)));}
  const b=Buffer.alloc(512);b.write('NTFS    ',3,'latin1');b.writeUInt16LE(512,11);b.writeBigUInt64LE(2047n,40);b[13]=8;assert.deepEqual(ntfsBytes(b),{data:2040*512,boot:2047*512});b[13]=0xF4;b.writeBigUInt64LE(8191n,40);assert.deepEqual(ntfsBytes(b),{data:4096*512,boot:8191*512});assert.equal(ntfsBytes(Buffer.alloc(512)),null);
  console.log('PASS: plan kopii, wybór celu, migawki i odczyt składany');
})().catch(e=>{console.error(e);process.exit(1);});
