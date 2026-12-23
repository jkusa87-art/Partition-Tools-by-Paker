'use strict';
// Kopia ratunkowa z uszkodzonego nośnika: tylko odczyt źródła, przeskakiwanie błędów, kopiowanie od końca,
// doczytywanie małymi porcjami i ponowne próby. Mapa ma format GNU ddrescue, więc kopię można wznowić także tam.
const fs=require('node:fs/promises');
const {performance}=require('node:perf_hooks');
const CHUNK=1024*1024, SMALL=64*1024;
const ST={todo:'?',chunk:'*',small:'/',bad:'-',ok:'+'};
const MARK=Buffer.from('PAKER-NIEODCZYTANY-SEKTOR-UNREAD');

class SectorMap {
  constructor(size,blocks){this.size=size;this.blocks=blocks||[{pos:0,size,st:ST.todo}];}
  // pierwszy blok zawierający pozycję
  index(pos){let a=0,b=this.blocks.length-1;while(a<b){const m=(a+b+1)>>1;if(this.blocks[m].pos<=pos)a=m;else b=m-1;}return a;}
  set(pos,size,st){
    if(size<=0)return;const end=pos+size;if(pos<0||end>this.size)throw Error('Zakres poza mapą.');
    const i=this.index(pos);let j=i;while(this.blocks[j].pos+this.blocks[j].size<end)j++;
    const first=this.blocks[i],last=this.blocks[j],out=[];
    if(first.pos<pos)out.push({pos:first.pos,size:pos-first.pos,st:first.st});
    out.push({pos,size,st});
    const lastEnd=last.pos+last.size;if(lastEnd>end)out.push({pos:end,size:lastEnd-end,st:last.st});
    let from=i,count=j-i+1;
    if(i>0){out.unshift(this.blocks[i-1]);from--;count++;}
    if(j+1<this.blocks.length){out.push(this.blocks[j+1]);count++;}
    const merged=[];for(const b of out){const p=merged[merged.length-1];if(p&&p.st===b.st)p.size+=b.size;else merged.push({...b});}
    this.blocks.splice(from,count,...merged);
  }
  // najbliższy fragment o danym stanie: od „from” w przód albo kończący się przed „from” (w tył)
  next(st,from,back){
    if(!back){for(let i=this.index(Math.min(from,this.size-1));i<this.blocks.length;i++){const b=this.blocks[i],p=Math.max(b.pos,from),e=b.pos+b.size;if(b.st===st&&p<e)return {pos:p,end:e};}return null;}
    if(from<=0)return null;
    for(let i=this.index(from-1);i>=0;i--){const b=this.blocks[i],e=Math.min(b.pos+b.size,from);if(b.st===st&&b.pos<e)return {pos:b.pos,end:e};}
    return null;
  }
  sums(){const r={ok:0,bad:0,todo:0};for(const b of this.blocks){if(b.st===ST.ok)r.ok+=b.size;else if(b.st===ST.todo)r.todo+=b.size;else r.bad+=b.size;}return r;}
  // obraz mapy dla ekranu: 0 czeka, 1 odczytane, 2 błąd; błąd zawsze widoczny
  cells(count){
    const out=new Array(count).fill(0),w=this.size/count;const rank=st=>st===ST.ok?1:st===ST.todo?0:2;const part=new Float64Array(count);
    for(const b of this.blocks){const v=rank(b.st);if(!v)continue;const a=Math.min(count-1,Math.floor(b.pos/w)),z=Math.min(count-1,Math.floor((b.pos+b.size-1)/w));
      for(let i=a;i<=z;i++){if(v===2)out[i]=2;else if(out[i]!==2){part[i]+=Math.min(b.pos+b.size,(i+1)*w)-Math.max(b.pos,i*w);if(part[i]>=w*.5)out[i]=1;}}}
    return out.join('');
  }
  unread(){const out=[];for(const b of this.blocks)if(b.st!==ST.ok){const p=out[out.length-1];if(p&&p.pos+p.size===b.pos)p.size+=b.size;else out.push({pos:b.pos,size:b.size});}return out;}
  text(){const hex=n=>'0x'+n.toString(16).toUpperCase().padStart(8,'0');const done=!this.blocks.some(b=>b.st===ST.todo);
    return '# Mapfile. Partition Tools by Paker (GNU ddrescue format)\n# current_pos  current_status  current_pass\n0x00000000     '+(done?'+':'?')+'               1\n#      pos        size  status\n'+this.blocks.map(b=>`${hex(b.pos)}  ${hex(b.size)}  ${b.st}\n`).join('');}
  static parse(text,size){
    const lines=String(text).split(/\r?\n/).map(s=>s.trim()).filter(s=>s&&s[0]!=='#').slice(1),blocks=[];let at=0;
    for(const l of lines){const m=/^(0x[0-9a-f]+|\d+)\s+(0x[0-9a-f]+|\d+)\s+([?*/+-])$/i.exec(l);if(!m)throw Error('Uszkodzona mapa kopii.');const pos=Number(m[1]),len=Number(m[2]);if(pos!==at||!Number.isSafeInteger(len)||len<=0)throw Error('Uszkodzona mapa kopii.');const p=blocks[blocks.length-1];if(p&&p.st===m[3])p.size+=len;else blocks.push({pos,size:len,st:m[3]});at=pos+len;}
    if(at!==size)throw Error('Mapa kopii nie pasuje do rozmiaru źródła.');
    return new SectorMap(size,blocks);
  }
}
function options(o={}){
  const pick=(v,list,def)=>list.includes(v)?v:def;
  return {back:o.back===true,skip:pick(o.skip,[0,1,16,64,256,1024],16)*CHUNK,retries:pick(o.retries,[0,1,3,5],1),refine:o.refine!==false,slowMs:pick(o.slow,[0,2,5,10],5)*1000,mark:o.mark===true};
}
const GONE=new Set(['ENXIO','ENODEV','ENOENT','EBADF','ENOTCONN']);
/** read(offset,length) → Buffer pełnej długości albo wyjątek; write(buffer,offset). */
async function rescue({size,sector,unit,read,write,map,opts,signal,alive=async()=>true,save=async()=>{},progress=()=>{}}){
  if(!Number.isSafeInteger(size)||size<=0||![512,4096].includes(sector)||size%sector)throw Error('Nieobsługiwana geometria źródła.');
  const small=Math.max(sector,[512,4096].includes(unit)?unit:sector),o=opts;
  const start=performance.now(),begin=map.sums().ok;let phase='copy',lastEmit=-Infinity,lastSave=performance.now(),fails=0,errors=0,at=0;
  const status=(state,extra={})=>{const s=map.sums(),t=performance.now()-start;return {status:state,phase,size,copied:s.ok,bad:s.bad,left:s.todo,errors,at,elapsedMs:Math.round(t),speed:t>0?Math.round((s.ok-begin)/t*1000):0,...extra};};
  const emit=force=>{const t=performance.now();if(force||t-lastEmit>=400){lastEmit=t;progress(status('running',{map:map.cells(600)}));}};
  const stop=(code,msg)=>Object.assign(Error(msg),{code});
  const tick=async()=>{if(signal?.aborted)throw stop('PAKER_CANCEL','Przerwano na żądanie.');if(performance.now()-lastSave>10000){await save(map);lastSave=performance.now();}emit();};
  // jeden odczyt; true = zapisano
  async function piece(pos,len,fail){
    at=pos;let data;
    try{data=await read(pos,len);if(!Buffer.isBuffer(data)||data.length!==len)throw Error('Niepełny odczyt.');}
    catch(e){
      errors++;fails++;map.set(pos,len,fail);
      if(GONE.has(e.code)||(fails%20===0&&!await alive()))throw stop('PAKER_GONE','Dysk źródłowy przestał odpowiadać. Podłącz go ponownie i wznów kopię.');
      return false;
    }
    fails=0;await write(data,pos);map.set(pos,len,ST.ok);return true;
  }
  async function sweep(st,step,fail,back,skip){
    let from=back?size:0,row=0;
    for(;;){
      await tick();const b=map.next(st,from,back);if(!b)return;
      // porcje trzymają się siatki, więc odczyt jest zawsze wyrównany
      let pos,len;if(!back){pos=b.pos;len=Math.min(b.end,(Math.floor(pos/step)+1)*step)-pos;}else{pos=Math.max(b.pos,Math.floor((b.end-1)/step)*step);len=b.end-pos;}
      const t=performance.now(),good=await piece(pos,len,fail),slow=o.slowMs&&skip&&performance.now()-t>o.slowMs;
      row=good&&!slow?0:row+1;
      const jump=row&&skip?Math.min(skip*Math.min(row,8),Math.max(skip,Math.floor(size/50/step)*step)):0;
      from=back?pos-jump:pos+len+jump;
    }
  }
  try{
    if(o.skip||o.slowMs)await sweep(ST.todo,CHUNK,ST.chunk,o.back,o.skip||CHUNK);  // najpierw to, co czyta się łatwo
    phase='rest';await sweep(ST.todo,CHUNK,ST.chunk,(o.skip||o.slowMs)?!o.back:o.back,0);  // potem pominięte miejsca, z drugiej strony
    if(o.refine){
      phase='refine';await sweep(ST.chunk,SMALL,ST.small,o.back,0);
      await sweep(ST.small,small,ST.bad,!o.back,0);
      phase='retry';for(let i=0;i<o.retries&&map.next(ST.bad,0,false);i++)await retry(i%2===0?o.back:!o.back);
    }
    phase='fill';
    if(o.mark)for(const b of map.unread())for(let p=b.pos;p<b.pos+b.size;p+=CHUNK){await tick();const n=Math.min(CHUNK,b.pos+b.size-p);await write(Buffer.alloc(n,MARK),p);}
    await save(map);emit(true);return status('completed',{map:map.cells(600)});
  }catch(e){
    try{await save(map);}catch{/* zgłaszamy pierwszą przyczynę */}
    return status(e.code==='PAKER_CANCEL'?'cancelled':'failed',{map:map.cells(600),error:e.code==='PAKER_CANCEL'?undefined:String(e.message||e).slice(0,500)});
  }
  async function retry(back){for(const b of (back?map.blocks.slice().reverse():map.blocks.slice()))if(b.st===ST.bad)for(let k=0,n=Math.ceil(b.size/small);k<n;k++){await tick();const i=back?n-1-k:k,p=b.pos+i*small;await piece(p,Math.min(small,b.pos+b.size-p),ST.bad);}}
}
async function saveMap(file,map){const t=file+'.tmp',h=await fs.open(t,'w');try{await h.writeFile(map.text());await h.sync();}finally{await h.close();}await fs.rename(t,file);}
module.exports={SectorMap,ST,options,rescue,saveMap,CHUNK};
