'use strict';
const assert=require('node:assert');
const {SectorMap,ST,options,rescue}=require('../lib/rescue');
const M=1024*1024;
const pattern=n=>{const b=Buffer.alloc(n);for(let i=0;i<n;i+=4)b.writeUInt32LE((i*2654435761)>>>0,i);return b;};
async function run(size,badSectors,o,extra={}){
  const src=pattern(size),out=Buffer.alloc(size),bad=new Set(badSectors),map=extra.map||new SectorMap(size),order=[],tries=new Map();
  const r=await rescue({size,sector:512,unit:extra.unit||512,map,opts:options(o),signal:extra.signal,alive:extra.alive,save:extra.save,progress:extra.progress,
    read:async(p,n)=>{assert.ok(p>=0&&p+n<=size&&p%512===0&&n%512===0);order.push(p);if(extra.hook)extra.hook(p,n);
      for(let s=p/512;s<(p+n)/512;s++)if(bad.has(s)){const t=(tries.get(s)||0)+1;tries.set(s,t);if(!(extra.heal&&t>=extra.heal))throw Object.assign(Error('EIO'),{code:'EIO'});}return src.subarray(p,p+n);},
    write:async(b,p)=>{b.copy(out,p);}});
  return {r,src,out,map,order,tries};
}
(async()=>{
  // mapa: losowe zmiany zgadzają się z prostą tablicą, a zapis i odczyt nic nie gubi
  for(let k=0;k<200;k++){const n=64,plain=new Array(n).fill('?'),m=new SectorMap(n);for(let i=0;i<40;i++){const p=Math.floor(Math.random()*n),l=1+Math.floor(Math.random()*(n-p)),s='?*/-+'[Math.floor(Math.random()*5)];m.set(p,l,s);plain.fill(s,p,p+l);}
    const flat=[];let at=0;for(const b of m.blocks){assert.strictEqual(b.pos,at);at+=b.size;for(let i=0;i<b.size;i++)flat.push(b.st);}assert.deepStrictEqual(flat,plain);for(let i=1;i<m.blocks.length;i++)assert.notStrictEqual(m.blocks[i].st,m.blocks[i-1].st);
    assert.deepStrictEqual(SectorMap.parse(m.text(),n).blocks,m.blocks);}
  assert.throws(()=>SectorMap.parse('0x0 ? 1\n0x0 0x10 +\n',32));assert.throws(()=>SectorMap.parse('0x0 ? 1\n0x0 0x10 X\n',16));
  const size=40*M+512*3;
  for(const back of [false,true])for(const skip of [0,1,16]){
    const clean=await run(size,[],{back,skip});assert.strictEqual(clean.r.status,'completed');assert.ok(clean.out.equals(clean.src));assert.strictEqual(clean.r.copied,size);assert.strictEqual(clean.order[0]===0,!back);
    const badList=[5,6,9000,20000,20001,20002,size/512-1],x=await run(size,badList,{back,skip,retries:1});
    assert.strictEqual(x.r.status,'completed');assert.strictEqual(x.r.bad,badList.length*512);assert.strictEqual(x.r.left,0);
    for(let s=0;s<size/512;s++){const a=x.out.subarray(s*512,s*512+512);if(badList.includes(s))assert.ok(a.every(v=>v===0));else assert.ok(a.equals(x.src.subarray(s*512,s*512+512)),'sektor '+s);}
  }
  // przeskok: po błędzie na początku następny odczyt jest dalej, a miejsce wraca później
  {const x=await run(64*M,[0],{skip:16});assert.strictEqual(x.order[1],17*M);assert.strictEqual(x.r.bad,512);}
  // bez doczytywania zostaje cały uszkodzony megabajt; znacznik zamiast zer
  {const x=await run(8*M,[2048*3],{refine:false,mark:true});assert.strictEqual(x.r.bad,M);assert.ok(x.out.subarray(3*M,3*M+5).toString()==='PAKER');assert.ok(x.out.subarray(4*M).equals(x.src.subarray(4*M)));}
  // sektor, który odczytuje się dopiero za którymś razem
  {const x=await run(4*M,[100],{retries:3},{heal:5});assert.strictEqual(x.r.bad,0);assert.ok(x.out.equals(x.src));}
  // sektor fizyczny 4096: jednostka doczytywania
  {const x=await run(4*M,[100],{retries:0},{unit:4096});assert.strictEqual(x.r.bad,4096);}
  // przerwanie i wznowienie z zapisanej mapy
  {const c=new AbortController();let text='',n=0;const a=await run(32*M,[70],{skip:1},{signal:c.signal,save:async m=>{text=m.text();},hook:()=>{if(++n===10)c.abort();}});assert.strictEqual(a.r.status,'cancelled');assert.ok(a.r.left>0);
    const m=SectorMap.parse(text,32*M),before=m.sums().ok;const b=await run(32*M,[70],{skip:1},{map:m});assert.strictEqual(b.r.status,'completed');assert.ok(b.order.length<=before/M+400);assert.strictEqual(b.r.bad,512);assert.strictEqual(b.r.copied,32*M-512);}
  // odłączony dysk zatrzymuje kopię zamiast oznaczać resztę jako uszkodzoną
  {const all=Array.from({length:64*2048},(_,i)=>i);const x=await run(64*M,all,{skip:0,slow:0},{alive:async()=>false});assert.strictEqual(x.r.status,'failed');assert.ok(x.r.left>0);assert.match(x.r.error,/przestał odpowiadać/);}
  {const m=new SectorMap(600*M);m.set(300*M,512,ST.bad);m.set(0,100*M,ST.ok);const c=m.cells(600);assert.strictEqual(c.length,600);assert.strictEqual(c[300],'2');assert.strictEqual(c[50],'1');assert.strictEqual(c[200],'0');}
  console.log('PASS: kopia ratunkowa – mapa, kierunki, przeskoki, doczytywanie, ponowne próby, wznowienie, odłączony dysk');
})().catch(e=>{console.error(e);process.exit(1);});
