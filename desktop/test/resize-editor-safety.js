'use strict';
const assert=require('node:assert/strict'),R=require('../renderer/resize-editor');
const {apply}=require('../lib/ops');
const {buildSegments}=require('../lib/layout');
const demo=require('../lib/demo'),M=1048576;
const disk=demo.disks[0],parts=buildSegments(disk),idx=parts.findIndex(p=>p.letter==='D'),s=parts[idx],next=parts[idx+1],g=R.geometry(disk,s,next);
assert.equal(g.current,s.size);assert.equal(g.extent,next.offset+next.size-M-s.offset);assert.equal(g.used,s.volume.size-s.volume.free);
const min=g.baseMin+200,max=g.baseMax-10,r=R.limits(g,{min:min*M-1,max:max*M+123});
assert.deepEqual(r,{min,max});assert.equal(R.proposed(g,r,min-1),false);assert.equal(R.proposed(g,r,max+1),false);assert.equal(R.proposed(g,r,s.size/M),false);assert.equal(R.proposed(g,r,min),true);assert.equal(R.proposed(g,r,max),true);
assert.equal(R.proposed(g,r,max+.25),false);assert.equal(R.proposed(g,r,NaN),false);assert.equal(R.proposed(g,r,null),false);
assert.equal(R.limits(g,{min:NaN,max:g.extent}),null);assert.equal(R.limits(g,{min:g.extent+M,max:g.extent+2*M}),null);assert.equal(R.limits(g,null),null);
const before=R.geometry(disk,s,{...next,offset:next.offset-M});assert.equal(before.extent,s.size);
const noGap=R.geometry(disk,s,{free:false});assert.equal(noGap.extent,s.size);
assert.throws(()=>R.geometry(disk,{...s,size:disk.size},next),/geometria/);
for(const value of [min,max]){const result=apply(demo,{type:'resize',disk:disk.number,offset:s.offset,newSize:value*M});assert.equal(result.op.newSize,value*M);assert.equal(result.op.offset,s.offset);const edited=result.snap.disks[0].partitions.find(p=>p.offset===s.offset);assert.equal(edited.size,value*M);assert.equal(edited.offset,s.offset);assert.equal(edited.volume.size-edited.volume.free,g.used);}
console.log('OK – exact MiB range, contiguous space, used space, no-op/invalid rejection and unchanged start offset in queue');
