import type { ScenarioGenerationMetrics } from './scenario-generation-planner.js';

export type GenerationPhase = 'BLUEPRINT' | 'LOCATIONS' | 'ENTITIES' | 'PERSONS' | 'WEAPONS' | 'FINALIZING';

export type GenerationJob = {
 state:'QUEUED'|'RUNNING'|'PAUSED'|'FAILED'|'COMPLETED'|'INTERRUPTED';
 actorId:string;attempts:number;availableAt:number;updatedAt:number;
 token?:string;leaseUntil?:number;pauseRequested?:boolean;error?:string;
 adaptivePageSize?:number;metrics?:ScenarioGenerationMetrics;
 phase?:GenerationPhase;lastProgressAt?:number;
};
export function isLive(job?:GenerationJob){return job?.state==='QUEUED'||job?.state==='RUNNING';}
export function queuedGeneration(actorId:string,now:number):GenerationJob{
 return {state:'QUEUED',actorId,attempts:0,availableAt:now,updatedAt:now};
}
export function finishGenerationPage(job:GenerationJob,complete:boolean,now:number):GenerationJob{
 return {
  ...queuedGeneration(job.actorId,now),
  state:complete?'COMPLETED':job.pauseRequested?'PAUSED':'QUEUED',
  ...(job.adaptivePageSize!==undefined&&{adaptivePageSize:job.adaptivePageSize}),
  ...(job.metrics&&{metrics:job.metrics}),
  ...(job.phase&&{phase:complete?'FINALIZING':job.phase}),
  ...(job.lastProgressAt!==undefined&&{lastProgressAt:job.lastProgressAt}),
 };
}
export function failGenerationPage(job:GenerationJob,code:string,now:number):GenerationJob{
 const retryable=code==='CAPACITY'||code==='TIMEOUT';
 const retry=retryable&&job.attempts<3&&!job.pauseRequested;
 const backoffMs=code==='TIMEOUT'?job.attempts*15000:job.attempts*30000;
 return {
  state:job.pauseRequested?'PAUSED':retry?'QUEUED':'FAILED',
  actorId:job.actorId,
  attempts:job.attempts,
  availableAt:now+(retry?backoffMs:0),
  updatedAt:now,
  error:code,
  ...(job.adaptivePageSize!==undefined&&{adaptivePageSize:job.adaptivePageSize}),
  ...(job.metrics&&{metrics:job.metrics}),
  ...(job.phase&&{phase:job.phase}),
  ...(job.lastProgressAt!==undefined&&{lastProgressAt:job.lastProgressAt}),
 };
}
export function expireGeneration(job:GenerationJob,now:number):GenerationJob{
 return {
  state:'INTERRUPTED',
  actorId:job.actorId,
  attempts:job.attempts,
  availableAt:now,
  updatedAt:now,
  error:'LEASE_EXPIRED',
  ...(job.adaptivePageSize!==undefined&&{adaptivePageSize:job.adaptivePageSize}),
  ...(job.metrics&&{metrics:job.metrics}),
  ...(job.phase&&{phase:job.phase}),
  ...(job.lastProgressAt!==undefined&&{lastProgressAt:job.lastProgressAt}),
 };
}
export function generationView(job:GenerationJob){
 return {
  state:job.state,
  attempts:job.attempts,
  updatedAt:new Date(job.updatedAt).toISOString(),
  pauseRequested:!!job.pauseRequested,
  error:job.error,
  ...(job.phase&&{phase:job.phase}),
  ...(job.lastProgressAt!==undefined&&{lastProgressAt:new Date(job.lastProgressAt).toISOString()}),
  ...(job.metrics&&{completedWaves:job.metrics.waves}),
  ...(job.metrics&&{metrics:job.metrics}),
 };
}
