import {readFile,writeFile,stat} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {cpus,totalmem,platform,arch} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';

const base='http://127.0.0.1:4400';
const fixturePath=process.env.CYRIS_LOAD_FIXTURE_PATH;
const output=process.env.CYRIS_LOAD_RESULT_PATH;
const runKind=process.env.CYRIS_LOAD_RUN_KIND??'unspecified';
if(process.env.CYRIS_LOAD_BENCHMARK_ISOLATED!=='true'||!fixturePath||!output)throw Error('Explicit isolated benchmark fixture and output required');
if(!['cold','warm','unspecified'].includes(runKind))throw Error('CYRIS_LOAD_RUN_KIND must be cold or warm when set');
if((await stat(fixturePath)).mode&0o077)throw Error('Fixture permissions must exclude group/other access');
const fixture=JSON.parse(await readFile(fixturePath,'utf8'));
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
if(fixture.kind!=='cyris-isolated-load-v1'||!uuid.test(fixture.eventId)||!uuid.test(fixture.foreignEventId)||
  fixture.eventName!=='CYRIS isolated load benchmark'||!Array.isArray(fixture.actors)||fixture.actors.length!==200||
  fixture.actors.some(x=>!uuid.test(x.id)||! /^[0-9a-f]{64}$/.test(x.token))||
  new Set(fixture.actors.map(x=>x.id)).size!==200||new Set(fixture.actors.map(x=>x.token)).size!==200||
  !(Date.parse(fixture.expiresAt)>Date.now()+600000))throw Error('Invalid or expiring synthetic fixture');
const event='/events/'+fixture.eventId;
const routes=[
  {name:'my-work',path:event+'/tasks/my-work?kind=TASK&view=personal'},
  {name:'registry-persons',path:event+'/registry/persons'},
  {name:'event-detail',path:event},
];
async function request(path,actor){
  const start=performance.now();
  try{
    const response=await fetch(base+path,{headers:{Authorization:'Bearer '+actor.token},signal:AbortSignal.timeout(10000),redirect:'error'});
    const body=await response.arrayBuffer();
    return {ms:performance.now()-start,status:response.status,bytes:body.byteLength,body};
  }catch{return {ms:performance.now()-start,status:0,bytes:0,body:null};}
}
const preflight=await request(event,fixture.actors[0]);
if(preflight.status!==200)throw Error('Synthetic event preflight failed');
const decoded=JSON.parse(Buffer.from(preflight.body).toString());
if((decoded.data??decoded).name!==fixture.eventName)throw Error('Target is not the expected synthetic exercise');
const denied=await request('/events/'+fixture.foreignEventId+'/tasks/my-work',fixture.actors[0]);
if(![403,404].includes(denied.status))throw Error('Cross-exercise denial preflight failed');
for(const route of routes){
  const r=await request(route.path,fixture.actors[0]);
  if(r.status!==200)throw Error('Read route preflight failed: '+route.name);
}
function percentile(sorted,p){return sorted.length?Math.round(sorted[Math.ceil(sorted.length*p)-1]*100)/100:null;}
function summarize(samples,seconds){
  const successful=samples.filter(x=>x.status===200),latencies=successful.map(x=>x.ms).sort((a,b)=>a-b);
  const statuses={};for(const x of samples)statuses[x.status]=(statuses[x.status]??0)+1;
  return {requests:samples.length,success:successful.length,errors:samples.length-successful.length,
    errorRate:samples.length?(samples.length-successful.length)/samples.length:null,
    requestsPerSecond:samples.length/seconds,successPerSecond:successful.length/seconds,
    p50Ms:percentile(latencies,.5),p95Ms:percentile(latencies,.95),p99Ms:percentile(latencies,.99),statuses,
    bytes:samples.reduce((sum,x)=>sum+x.bytes,0)};
}
async function phase(users,seconds){
  const start=performance.now(),deadline=start+seconds*1000;
  const samples=[];
  await Promise.all(fixture.actors.slice(0,users).map(async(actor,index)=>{
    let iteration=index;
    await delay((index%20)*20);
    while(performance.now()<deadline){
      const route=routes[iteration++%routes.length];
      const {body,...measurement}=await request(route.path,actor);
      samples.push({...measurement,route:route.name});
      await delay(500);
    }
  }));
  const elapsed=(performance.now()-start)/1000;
  return {users,elapsedSeconds:elapsed,overall:summarize(samples,elapsed),
    routes:Object.fromEntries(routes.map(r=>[r.name,summarize(samples.filter(s=>s.route===r.name),elapsed)]))};
}
const results=[];
for(const users of [20,50,100,200]){
  await phase(users,5);
  const result=await phase(users,30);
  results.push(result);
  console.log(JSON.stringify({users,...result.overall}));
  await delay(2000);
}
await writeFile(output,JSON.stringify({schema:'cyris-load-result-v1',createdAt:new Date().toISOString(),
  runKind,gitRevision:process.env.CYRIS_LOAD_REVISION??'unspecified',dataset:fixture.counts,
  hardware:{platform:platform(),arch:arch(),cpus:cpus().length,cpuModel:cpus()[0]?.model,totalRamBytes:totalmem()},
  model:'closed-loop GET requests, 500ms think time, five-second warmup, 30-second measurement; successful-response latency only',results},null,2)+'\n',{mode:0o600,flag:'wx'});
if(results.some(r=>r.overall.errors>0||r.overall.requests===0))process.exitCode=1;
