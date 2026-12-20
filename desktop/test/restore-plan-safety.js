'use strict';
const assert=require('node:assert/strict');
const probe=require('../lib/native-disk-probe'),plan=require('../lib/restore-plan');
const size=93*1024*1024,deviceGuid='12345678-1234-1234-1234-123456789abc';
const raw={number:6,deviceType:7,size,geometrySize:size,sector:512,offline:true,readOnly:false,nativeSerial:'SERIAL',deviceGuid,busType:15};
const disk={number:6,size,sector:512,offline:true,readOnly:false,style:'RAW',partitions:[],serial:'SERIAL',uniqueId:'id',boot:false,system:false};
const image={file:'test.img',size,sector:512,sectorSource:'report',hashStatus:'match',sha256:'1'.repeat(64),layout:{style:'MBR',parts:[]},layoutError:null};
const native=probe.validateProbe(raw,6);
assert.equal(probe.validateProbe({...raw,deviceGuid:'00000000-0000-0000-0000-000000000000'},6).deviceGuid,'');assert.equal(native.size,size);assert.equal(native.deviceGuid,deviceGuid);assert.equal(native.nativeSerial,'SERIAL');assert.equal(native.offline,true);
assert.throws(()=>probe.makeScript('6; Remove-Disk'));assert.throws(()=>probe.makeScript(-1));assert.throws(()=>probe.validateProbe({...raw,number:4},6));assert.throws(()=>probe.validateProbe({...raw,geometrySize:size-512},6));assert.throws(()=>probe.validateProbe({...raw,sector:1024},6));assert.throws(()=>probe.validateProbe({...raw,offline:'true'},6));
assert.ok(probe.CS.includes('GENERIC_READ,SHARE_READ_WRITE'));assert.ok(!/GENERIC_WRITE|WriteFile\(|IOCTL_DISK_SET_DISK_ATTRIBUTES/.test(probe.CS));assert.ok(probe.makeScript(6).includes('::Probe([uint32]6)'));
let r=plan.evaluate(disk,image,native);assert.equal(r.status,'checked');assert.equal(r.writeEnabled,false);assert.deepEqual(r.reasons,[]);
for(const [d,reason] of [[{...disk,system:true},'SYSTEM'],[{...disk,boot:true},'SYSTEM'],[{...disk,offline:false},'ONLINE'],[{...disk,readOnly:true},'READONLY'],[{...disk,style:'GPT'},'NOT_RAW'],[{...disk,partitions:[{offset:512}]},'NOT_RAW'],[{...disk,sector:4096},'SECTOR']]){r=plan.evaluate(d,image,native);assert.equal(r.status,'blocked');assert.ok(r.reasons.includes(reason),reason);assert.equal(r.writeEnabled,false);}
assert.ok(plan.evaluate(disk,{...image,size:size+512},native).reasons.includes('SIZE'));assert.ok(plan.evaluate(disk,{...image,sectorSource:'assumed'},native).reasons.includes('SECTOR'));assert.ok(plan.evaluate(disk,{...image,hashStatus:'mismatch'},native).reasons.includes('HASH_MISMATCH'));assert.ok(plan.evaluate(disk,{...image,hashStatus:'not-checked'},native).reasons.includes('HASH_UNVERIFIED'));assert.ok(plan.evaluate(disk,{...image,layout:null},native).reasons.includes('TABLE'));
assert.ok(plan.evaluate(disk,image,{...native,deviceGuid:''}).reasons.includes('IDENTITY'));assert.ok(plan.evaluate(disk,image,{...native,nativeSerial:'OTHER'}).reasons.includes('IDENTITY'));assert.ok(plan.evaluate(disk,image,{...native,offline:false}).reasons.includes('NATIVE_MISMATCH'));assert.ok(plan.evaluate(disk,image,null,'driver').reasons.includes('NATIVE_UNAVAILABLE'));
console.log('OK – native read-only probe and restore plan, protected target, geometry, identity, hash, and explicit no-write state');
