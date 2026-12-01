import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {fetchOfficialActCatalog,planAutomaticExpansion,OFFICIAL_ACT_CATALOG_URL} from './automatic-catalog.js';

const item=(act:string)=>({'iri':'https://opendata.eselpoint.gov.cz/esel-esb/eli/cz/sb/'+act.split('/').reverse().join('/'),'akt-citace':act+' Sb.','akt-název-vyhlášený':'Synthetic fixture','právní-akt-znění':[{'iri':'fixture'}]});
test('automatic catalog downloads fixed official endpoint and validates full gzip',async()=>{
 const gz=gzipSync(JSON.stringify({'položky':[item('40/2009'),item('1/2026'),item('40/2009')]}));
 let calls=0;
 const mock:typeof fetch=async(input,init)=>{
  calls++;assert.equal(String(input),OFFICIAL_ACT_CATALOG_URL);assert.equal(init?.redirect,'manual');
  return new Response(new Uint8Array(gz),{headers:{'content-type':'application/gzip'}});
 };
 const catalog=await fetchOfficialActCatalog({fetchImpl:mock});
 assert.equal(calls,1);assert.deepEqual(catalog.acts,['1/2026','40/2009']);
 assert.equal(catalog.rawRecords,3);
 assert.equal(catalog.sha256,createHash('sha256').update(gz).digest('hex'));
 await assert.rejects(fetchOfficialActCatalog({fetchImpl:async()=>new Response(new Uint8Array(gz.subarray(0,gz.length-8)),{headers:{'content-type':'application/gzip'}})}));
 await assert.rejects(fetchOfficialActCatalog({fetchImpl:async()=>new Response(null,{status:302,headers:{location:'https://example.invalid/catalog.gz'}})}),/allowlist/);
});
test('expansion discovers beyond covered prefix and preserves existing acts with bounded waves',()=>{
 const existing=['40/2009','273/2008'];
 const candidates=Array.from({length:20},(_,i)=>(i+1)+'/2026');
 const plan=planAutomaticExpansion(['40/2009'],existing,[...existing,...candidates,'invalid']);
 assert.equal(plan.newActs.length,5);assert.equal(plan.remaining,20);
 assert.ok(existing.every(act=>plan.acts.includes(act)));
 assert.deepEqual(plan.newActs,['20/2026','19/2026','18/2026','17/2026','16/2026']);
 const next=planAutomaticExpansion(['40/2009'],plan.acts,[...existing,...candidates]);
 assert.ok(next.newActs.every(act=>!plan.acts.includes(act)));
 const capped=planAutomaticExpansion(['40/2009'],existing,candidates,2);
 assert.equal(capped.capacityLimited,true);assert.deepEqual(capped.acts,[...existing].sort());
});
