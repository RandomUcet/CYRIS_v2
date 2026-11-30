import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DEFAULT_WORKER_HEALTH_PATH,resolveWorkerHealthPath,WorkerHeartbeat} from './worker-heartbeat.js';
test('heartbeat records actual worker process and settled scheduler time separately',()=>{
 const dir=mkdtempSync(join(tmpdir(),'cyris-heartbeat-')),path=join(dir,'health.json');
 let now=1000;const heartbeat=new WorkerHeartbeat(path,()=>now);
 try{heartbeat.start();now=6000;heartbeat.publish();assert.deepEqual(JSON.parse(readFileSync(path,'utf8')),{pid:process.pid,heartbeatAt:6000,scenarioSettledAt:1000});
 now=7000;heartbeat.scenarioSettled();now=9000;heartbeat.publish();assert.equal(JSON.parse(readFileSync(path,'utf8')).scenarioSettledAt,7000);
 heartbeat.clear();assert.equal(existsSync(path),false);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('heartbeat path defaults to /tmp/cyris-worker-health.json and honors CYRIS_WORKER_HEALTH_PATH',()=>{
 assert.equal(resolveWorkerHealthPath({}),DEFAULT_WORKER_HEALTH_PATH);
 const dir=mkdtempSync(join(tmpdir(),'cyris-heartbeat-env-')),customPath=join(dir,'replica-2.json');
 const prev=process.env.CYRIS_WORKER_HEALTH_PATH;
 try{
  process.env.CYRIS_WORKER_HEALTH_PATH=customPath;
  assert.equal(resolveWorkerHealthPath(),customPath);
  const heartbeat=new WorkerHeartbeat(undefined,()=>4200);
  assert.equal(heartbeat.filePath,customPath);
  heartbeat.start();
  assert.equal(JSON.parse(readFileSync(customPath,'utf8')).heartbeatAt,4200);
  heartbeat.clear();
  assert.equal(existsSync(customPath),false);
 }finally{
  if(prev===undefined)delete process.env.CYRIS_WORKER_HEALTH_PATH;
  else process.env.CYRIS_WORKER_HEALTH_PATH=prev;
  rmSync(dir,{recursive:true,force:true});
 }
});
