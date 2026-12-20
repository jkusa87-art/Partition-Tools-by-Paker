'use strict';
// These are Windows Storage Reliability Counters, not a complete ATA/NVMe SMART log.
const FIELDS = Object.freeze(['Temperature','TemperatureMax','Wear','PowerOnHours','ReadErrorsTotal','ReadErrorsCorrected','ReadErrorsUncorrected','WriteErrorsTotal','WriteErrorsCorrected','WriteErrorsUncorrected','StartStopCycleCount','LoadUnloadCycleCount','ReadLatencyMax','WriteLatencyMax','FlushLatencyMax']);
const q = x => `'${String(x).replace(/['‘’‚‛]/g,"$&$&")}'`;
function makeScript(d) {
  if(!Number.isSafeInteger(d?.number) || d.number<0 || !Number.isSafeInteger(d.size) || d.size<=0) throw new Error('Nieprawidłowy dysk.');
  const key=d.uniqueId?'UniqueId':'SerialNumber', id=d.uniqueId||d.serial;
  if(typeof id!=='string' || !id.trim()) throw new Error('Brak identyfikatora dysku.');
  return `$ErrorActionPreference='Stop'\n$ProgressPreference='SilentlyContinue'\n[Console]::OutputEncoding=[System.Text.Encoding]::UTF8\ntry {\n  $d=Get-Disk -Number ${d.number} -ErrorAction Stop\n  if ($d.Size -ne ${d.size} -or ([string]$d.${key}).Trim() -cne ${q(id)}) { throw 'Dysk zmienił tożsamość.' }\n  $c=@(Get-StorageReliabilityCounter -Disk $d -ErrorAction Stop)\n  if ($c.Count -ne 1) { throw 'Brak jednoznacznych liczników.' }\n  $o=[ordered]@{}\n  foreach($k in @(${FIELDS.map(q).join(',')})) { $p=$c[0].PSObject.Properties[$k]; if ($p -and $null -ne $p.Value) { $o[$k]=[string]$p.Value } }\n  @{ok=$true; counters=$o} | ConvertTo-Json -Depth 3 -Compress\n} catch { @{ok=$false; reason=[string]$_.Exception.Message} | ConvertTo-Json -Compress }`;
}
function parseResult(result) {
  if(result?.ok!==true) return {available:false,counters:{},reason:String(result?.reason||'Sterownik nie udostępnił liczników.').slice(0,500)};
  const counters={};
  for(const key of FIELDS) {
    const v=result.counters?.[key];
    // Missing values are NOT zeros; accept only actual nonnegative integer counters.
    if(typeof v!=='string' || !/^\d{1,20}$/.test(v) || BigInt(v)>18446744073709551615n) continue;
    if((key==='Temperature'||key==='TemperatureMax') && BigInt(v)>=255n) continue;
    counters[key]=v;
  }
  return {available:Object.keys(counters).length>0,counters,reason:Object.keys(counters).length?'':'Sterownik nie udostępnił liczników.'};
}
module.exports={makeScript,parseResult,FIELDS};
