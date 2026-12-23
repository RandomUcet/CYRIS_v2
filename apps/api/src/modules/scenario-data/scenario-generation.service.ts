import {InferenceError} from '../ai/structured-output.js';
import {Injectable,Logger,ConflictException,ForbiddenException,NotFoundException,HttpException,type OnModuleInit,type OnModuleDestroy} from '@nestjs/common';
import {and,eq,sql,asc} from 'drizzle-orm';
import {scenarioDataBatches,events,users,previewTeamAccounts,exerciseJobs} from '@cyris/db';
import {generateId,Permissions} from '@cyris/shared';
import {DatabaseService} from '../database/database.service.js';
import {AuthorizationService} from '../authorization/authorization.service.js';
import type {AuthenticatedUser} from '../auth/session.service.js';
import {ScenarioDataService,type ScenarioRunCache} from './scenario-data.service.js';
import {queuedGeneration,finishGenerationPage,failGenerationPage,expireGeneration,isLive,type GenerationJob,type GenerationPhase} from './scenario-generation-state.js';
import {mergeMetrics,readScenarioTuning,type ScenarioGenerationMetrics} from './scenario-generation-planner.js';
const LEASE_MS=180_000;
const HEARTBEAT_MS=30_000;
type Tx=Parameters<Parameters<DatabaseService['client']['transaction']>[0]>[0];
type Row=typeof scenarioDataBatches.$inferSelect;
type Config={brief?:string;prepared?:number;persons:number;organisations:number;locations:number;vehicles:number;devices:number;weapons:number;generationJob?:GenerationJob};
const config=(row:Row)=>row.configuration as Config;
const total=(c:Config)=>c.persons+c.organisations+c.locations+c.vehicles+c.devices+c.weapons;
const state=sql<string>`${scenarioDataBatches.configuration}->'generationJob'->>'state'`;
const lease=sql<number>`(${scenarioDataBatches.configuration}->'generationJob'->>'leaseUntil')::bigint`;
const available=sql<number>`(${scenarioDataBatches.configuration}->'generationJob'->>'availableAt')::bigint`;
const draft=eq(scenarioDataBatches.status,'DRAFT');
@Injectable()
export class ScenarioGenerationService implements OnModuleInit,OnModuleDestroy{
 private readonly logger=new Logger(ScenarioGenerationService.name);
 private timer:NodeJS.Timeout|null=null;private nextTickTimer:NodeJS.Timeout|null=null;private started=false;private running=false;private stopping=false;
 constructor(private readonly db:DatabaseService,private readonly auth:AuthorizationService,private readonly data:ScenarioDataService){}
 onModuleInit(){this.started=true;this.stopping=false;this.timer=setInterval(()=>void this.tick(),3000);this.timer.unref();}
 onModuleDestroy(){
  this.started=false;
  this.stopping=true;
  if(this.timer){clearInterval(this.timer);this.timer=null;}
  if(this.nextTickTimer){clearTimeout(this.nextTickTimer);this.nextTickTimer=null;}
 }
 /**
  * Schedules an immediate follow-up wave without waiting for the 3-second
  * heartbeat interval. Keeps the 3s timer strictly as a crash/multi-replica fallback.
  * Only fires when the service lifecycle has been started via onModuleInit().
  */
 scheduleImmediateTick(delayMs?:number){
  if(!this.started||this.stopping||this.nextTickTimer)return;
  const wait=delayMs??readScenarioTuning().interWaveDelayMs;
  this.nextTickTimer=setTimeout(()=>{
   this.nextTickTimer=null;
   void this.tick();
  },wait);
  this.nextTickTimer.unref();
 }
 private authorize(eventId:string,user:AuthenticatedUser){return this.auth.assertAuthorized({user,permission:Permissions.SCENARIO_MANAGE,context:{eventId}});}
 private lock(tx:Tx){return tx.execute(sql`select pg_advisory_xact_lock(hashtext('exercise-job-dispatch-v1'))`);}
 private async write(tx:Tx,row:Row,job:GenerationJob){
  await tx.update(scenarioDataBatches).set({configuration:sql`jsonb_set(${scenarioDataBatches.configuration},'{generationJob}',${JSON.stringify(job)}::jsonb,true)`}).where(eq(scenarioDataBatches.id,row.id));
 }
 private async getLocked(tx:Tx,eventId:string,id:string){
  const [row]=await tx.select().from(scenarioDataBatches).where(and(eq(scenarioDataBatches.eventId,eventId),eq(scenarioDataBatches.id,id),draft)).for('update').limit(1);
  if(!row||!config(row).brief)throw new NotFoundException('Spark draft not found');return row;
 }
 async enqueue(eventId:string,id:string,user:AuthenticatedUser){
  await this.authorize(eventId,user);
  let queued=false;
  await this.db.client.transaction(async tx=>{
   await this.lock(tx);const row=await this.getLocked(tx,eventId,id);const c=config(row);
   if(isLive(c.generationJob)||c.prepared===total(c))return;
   const [event]=await tx.select({status:events.status}).from(events).where(eq(events.id,eventId)).limit(1);
   if(!event||['CLOSED','ARCHIVED'].includes(event.status))throw new ConflictException('Exercise is read-only');
   const [count]=await tx.select({n:sql<number>`count(*)::int`}).from(scenarioDataBatches).where(and(draft,sql`${state} in ('QUEUED','RUNNING')`));
   if((count?.n??0)>=32)throw new ConflictException('Dataset queue capacity reached');
   const existingJob=c.generationJob;
   await this.write(tx,row,{
    ...queuedGeneration(user.id,Date.now()),
    ...(existingJob?.adaptivePageSize!==undefined&&{adaptivePageSize:existingJob.adaptivePageSize}),
    ...(existingJob?.metrics&&{metrics:existingJob.metrics}),
   });
   queued=true;
  });
  if(queued)this.scheduleImmediateTick(0);
  return this.data.get(eventId,id,user);
 }
 async pause(eventId:string,id:string,user:AuthenticatedUser){
  await this.authorize(eventId,user);
  await this.db.client.transaction(async tx=>{
   const row=await this.getLocked(tx,eventId,id);const job=config(row).generationJob;
   if(!job||!isLive(job))return;
   await this.write(tx,row,{...job,...(job.state==='RUNNING'?{pauseRequested:true}:{state:'PAUSED'}),updatedAt:Date.now()});
  });return this.data.get(eventId,id,user);
 }
 async claim(){
  return this.db.client.transaction(async tx=>{
   await this.lock(tx);const now=Date.now();
   const expired=await tx.select().from(scenarioDataBatches).where(and(draft,sql`${state}='RUNNING'`,sql`${lease}<=${now}`)).for('update');
   for(const row of expired)await this.write(tx,row,expireGeneration(config(row).generationJob!,now));
   const [active]=await tx.select({id:scenarioDataBatches.id}).from(scenarioDataBatches).where(and(draft,sql`${state}='RUNNING'`)).limit(1);
   const [advice]=await tx.select({id:exerciseJobs.id}).from(exerciseJobs).where(eq(exerciseJobs.status,'RUNNING')).limit(1);
   if(active||advice)return null;
   const [row]=await tx.select().from(scenarioDataBatches).where(and(draft,sql`${state}='QUEUED'`,sql`${available}<=${now}`)).orderBy(asc(available),asc(scenarioDataBatches.createdAt)).limit(1).for('update',{skipLocked:true});
   if(!row)return null;
   const previous=config(row).generationJob!;
   const queueWaitMs=Math.max(0,now-(previous.availableAt||previous.updatedAt||now));
   const job:GenerationJob={...previous,state:'RUNNING',attempts:previous.attempts+1,token:generateId(),leaseUntil:now+LEASE_MS,updatedAt:now,pauseRequested:false};
   await this.write(tx,row,job);return {row,job,queueWaitMs};
  });
 }
 async renewLease(batchId:string,token:string,now=Date.now()):Promise<boolean>{
  const rows=await this.db.client.update(scenarioDataBatches).set({
   configuration:sql`jsonb_set(jsonb_set(${scenarioDataBatches.configuration},'{generationJob,leaseUntil}',${String(now+LEASE_MS)}::jsonb,true),'{generationJob,updatedAt}',${String(now)}::jsonb,true)`,
  }).where(and(
   eq(scenarioDataBatches.id,batchId),
   draft,
   sql`${state}='RUNNING'`,
   sql`(${scenarioDataBatches.configuration}->'generationJob'->>'token') = ${token}`,
   sql`${lease} > ${now}`,
  )).returning({id:scenarioDataBatches.id});
  return rows.length>0;
 }
 private async validateActorAndEvent(eventId:string,actorId:string){
  const [actor]=await this.db.client.select({id:users.id,email:users.email,displayName:users.displayName,status:users.status,testExpiresAt:users.testExpiresAt,preview:previewTeamAccounts.userId}).from(users).leftJoin(previewTeamAccounts,eq(users.id,previewTeamAccounts.userId)).where(eq(users.id,actorId)).limit(1);
  if(!actor||actor.status!=='ACTIVE'||actor.preview||(actor.testExpiresAt!=null&&actor.testExpiresAt.getTime()<=Date.now()))throw new ForbiddenException();
  await this.authorize(eventId,actor);
  const [event]=await this.db.client.select({status:events.status}).from(events).where(eq(events.id,eventId)).limit(1);
  if(!event||['CLOSED','ARCHIVED'].includes(event.status))throw new ConflictException('Exercise is read-only');
  return actor;
 }
 async tick(options?:{autoContinue?:boolean}){
  if(this.running||this.stopping)return;this.running=true;
  const allowLoop=options?.autoContinue??true;
  let shouldContinue=false;
  let heartbeat:NodeJS.Timeout|null=null;
  try{
   const claim=await this.claim();if(!claim)return;
   const {row,job,queueWaitMs}=claim;
   heartbeat=setInterval(()=>{void this.renewLease(row.id,job.token!).catch(()=>{});},HEARTBEAT_MS);
   heartbeat.unref();

   const runCache:ScenarioRunCache={};
   let currentPrepared=config(row).prepared??0;
   const targetTotal=total(config(row));
   let nextAdaptivePageSize:number|undefined=job.adaptivePageSize;
   let currentPhase:GenerationPhase|undefined=job.phase;
   let lastProgressAt:number|undefined=job.lastProgressAt;
   let firstWave=true;

   while(!this.stopping){
    let error:string|undefined;
    let waveMetrics:Partial<ScenarioGenerationMetrics>=firstWave?{queueWaitMs}:{};
    firstWave=false;
    const prevPrepared=currentPrepared;

    try{
     const actor=await this.validateActorAndEvent(row.eventId,job.actorId);
     if(typeof this.data.advanceWave==='function'){
      const wave=await this.data.advanceWave(row.eventId,row.id,currentPrepared,actor,job.token!,{adaptivePageSize:nextAdaptivePageSize,runCache});
      waveMetrics={...wave.metrics,...(waveMetrics.queueWaitMs!==undefined?{queueWaitMs:waveMetrics.queueWaitMs}:{})};
      nextAdaptivePageSize=wave.adaptivePageSize;
      if(wave.phase)currentPhase=wave.phase;
      if(wave.error)throw wave.error;
      if(typeof wave.batch.prepared==='number')currentPrepared=wave.batch.prepared;
     }else{
      const advanced=await this.data.advance(row.eventId,row.id,currentPrepared,actor,job.token);
      if(typeof advanced.prepared==='number')currentPrepared=advanced.prepared;
     }
    }catch(e){
     const code=e instanceof HttpException?e.getStatus():0;
     error=e instanceof InferenceError?e.category:code===429?'CAPACITY':code===401||code===403?'ACCESS_REVOKED':code===409?'CONTEXT_CHANGED':code===502?'INVALID_OUTPUT':code===503?'SPARK_UNAVAILABLE':'GENERATION_FAILED';
    }

    if(!error&&currentPrepared>prevPrepared)lastProgressAt=Date.now();
    if(!error&&currentPrepared<=prevPrepared&&currentPrepared!==targetTotal)error='NO_PROGRESS';

    const outcome=await this.db.client.transaction(async tx=>{
     const [current]=await tx.select({
      id:scenarioDataBatches.id,
      prepared:sql<number>`(${scenarioDataBatches.configuration}->>'prepared')::int`,
      job:sql<GenerationJob|null>`${scenarioDataBatches.configuration}->'generationJob'`,
     }).from(scenarioDataBatches).where(and(eq(scenarioDataBatches.id,row.id),draft)).for('update').limit(1);
     if(!current?.job)return {action:'stop' as const};
     const live=current.job;
     if(live.state!=='RUNNING'||live.token!==job.token)return {action:'stop' as const};
     const now=Date.now();
     const enrichedLive:GenerationJob={
      ...live,
      ...(nextAdaptivePageSize!==undefined&&{adaptivePageSize:nextAdaptivePageSize}),
      ...(currentPhase&&{phase:currentPhase}),
      ...(lastProgressAt!==undefined&&{lastProgressAt}),
      metrics:mergeMetrics(live.metrics,waveMetrics),
     };
     if((live.leaseUntil??0)<=now){await this.write(tx,row,expireGeneration(enrichedLive,now));return {action:'stop' as const};}
     const serverPrepared=current.prepared??currentPrepared;
     if(serverPrepared>prevPrepared)enrichedLive.lastProgressAt=now;
     const isDone=serverPrepared>=targetTotal;
     if(error){
      const nextJob=failGenerationPage(enrichedLive,error,now);
      await this.write(tx,row,nextJob);
      return {action:'stop' as const,requeue:nextJob.state==='QUEUED'&&nextJob.availableAt<=now};
     }
     if(isDone||enrichedLive.pauseRequested){
      const nextJob=finishGenerationPage(enrichedLive,isDone,now);
      await this.write(tx,row,nextJob);
      return {action:'stop' as const};
     }
     // Yield cleanly if a higher-priority EXCON exercise job is running
     const [advice]=await tx.select({id:exerciseJobs.id}).from(exerciseJobs).where(eq(exerciseJobs.status,'RUNNING')).limit(1);
     if(advice||!allowLoop||this.stopping){
      const nextJob=finishGenerationPage(enrichedLive,false,now);
      await this.write(tx,row,nextJob);
      return {action:'stop' as const,requeue:nextJob.state==='QUEUED'&&nextJob.availableAt<=now};
     }
     // Keep the active lease alive and continue directly into the next wave
     const continued:GenerationJob={...enrichedLive,leaseUntil:now+LEASE_MS,updatedAt:now};
     await this.write(tx,row,continued);
     return {action:'continue' as const,prepared:serverPrepared};
    });

    if(outcome.action==='continue'){
     currentPrepared=outcome.prepared;
     continue;
    }
    shouldContinue=Boolean(outcome.requeue);
    break;
   }
  }catch{this.logger.warn('Dataset dispatch unavailable; persisted claims recover after expiration');}finally{
   if(heartbeat){clearInterval(heartbeat);heartbeat=null;}
   this.running=false;
   if(shouldContinue&&!this.stopping&&allowLoop){
    this.scheduleImmediateTick();
   }
  }
 }
}
