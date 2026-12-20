'use strict';
// Only the caller-provided read function is used. No writes, retries or repair.
const BLOCK = 1024 * 1024;
const SAMPLE_BLOCKS = 32;
const { performance } = require('node:perf_hooks');

function plan(size, sector, mode) {
  if (!Number.isSafeInteger(size) || size <= 0 || ![512, 4096].includes(sector) || size % sector || !['quick','full'].includes(mode)) throw new Error('Nieobsługiwana geometria lub tryb skanowania.');
  const blocks = Math.ceil(size / BLOCK);
  const count = mode === 'full' ? blocks : Math.min(SAMPLE_BLOCKS, blocks);
  // BigInt avoids rounding in the calculation of evenly distributed sample locations.
  const at = i => {
    if (!Number.isSafeInteger(i) || i < 0 || i >= count) throw new Error('Nieprawidłowy indeks bloku.');
    const n = count <= 1 || mode === 'full' ? i : Number(BigInt(i) * BigInt(blocks - 1) / BigInt(count - 1));
    const offset = n * BLOCK;
    return {offset, length: Math.min(BLOCK, size - offset)};
  };
  const bytes = mode === 'full' ? size : Array.from({length:count}, (_,i) => at(i).length).reduce((a,b)=>a+b,0);
  return {count, bytes, at};
}

async function scanSurface({size, sector, mode, read, signal, progress=()=>{}, now=()=>performance.now()}) {
  const scan = plan(size, sector, mode);
  if (typeof read !== 'function') throw new Error('Brak funkcji odczytu.');
  const start = now(); let last = -Infinity, readBytes = 0, blocksRead = 0;
  const result = (status, extra={}) => ({mode,status,readBytes,plannedBytes:scan.bytes,diskSize:size,blocksRead,blocksPlanned:scan.count,elapsedMs:Math.max(0,Math.round(now()-start)),...extra});
  for(let i=0;i<scan.count;i++) {
    if(signal?.aborted) return result('cancelled');
    const {offset,length}=scan.at(i);
    try {
      const n = await read(offset,length);
      if(n !== length) throw new Error(`Odczytano ${n} z ${length} bajtów.`);
    } catch (e) {
      if(signal?.aborted) return result('cancelled');
      return result('read-error',{failedOffset:offset,failedLength:length,error:String(e?.message || e).slice(0,500)});
    }
    readBytes+=length; blocksRead++;
    const t=now();
    if(t-last>=200 || i===scan.count-1) {last=t; progress(result('running'));}
    if(signal?.aborted) return result('cancelled');
  }
  return result('completed');
}
module.exports={plan,scanSurface,BLOCK,SAMPLE_BLOCKS};
