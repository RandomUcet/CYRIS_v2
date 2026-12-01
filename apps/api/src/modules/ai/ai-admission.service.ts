import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { HttpException, HttpStatus, Injectable, ServiceUnavailableException, type OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import { ConfigService } from '../config/config.service.js';

export type AIAdmissionLane = 'support' | 'regular' | 'background';

const keyPrefix='cyris:{ai-admission}:';
const keyTtlMs=310_000;
const interactiveHoldMs=15_000;
// Fixed shared keys (1..11); dynamic user/scope uniqueness keys start at KEYS[12].
const sharedKeys=[
 'active',
 'regular',
 'wait-regular-order',
 'wait-regular-expiry',
 'wait-support-order',
 'wait-support-expiry',
 'wait-sequence',
 'background',
 'wait-background-order',
 'wait-background-expiry',
 'interactive-active-until',
].map(k=>keyPrefix+k);

// All admission and FIFO mutations are atomic across replicas.
// 3-tier priority hierarchy: support > regular (interactive: LEGAL_RESEARCH,
// WRITING_ASSIST, CASE_SUMMARY, etc.) > background (SCENARIO_DATA batch waves).
// Waiting claims reserve user/scope uniqueness, not an inference slot.
// Expired waiters cannot block the head of a lane after a crash. No prompt content is stored in Redis.
const acquireSlot=`
local c=redis.call('TIME')
local now=tonumber(c[1])*1000+math.floor(tonumber(c[2])/1000)
local limit=tonumber(ARGV[1])
local regularLimit=tonumber(ARGV[2])
local lane=ARGV[3]
local lease=tonumber(ARGV[4])
local token=ARGV[5]
local ttl=tonumber(ARGV[6])
local wait=tonumber(ARGV[7])
local maxPending=tonumber(ARGV[8])
local initial=ARGV[9]=='1'
local holdMs=tonumber(ARGV[10])
redis.call('ZREMRANGEBYSCORE',KEYS[1],'-inf',now)
redis.call('ZREMRANGEBYSCORE',KEYS[2],'-inf',now)
redis.call('ZREMRANGEBYSCORE',KEYS[8],'-inf',now)
for i=12,#KEYS do redis.call('ZREMRANGEBYSCORE',KEYS[i],'-inf',now) end
local waitPairs={{3,4},{5,6},{9,10}}
for _,pair in ipairs(waitPairs) do
  local expired=redis.call('ZRANGEBYSCORE',KEYS[pair[2]],'-inf',now)
  for _,t in ipairs(expired) do redis.call('ZREM',KEYS[pair[1]],t);redis.call('ZREM',KEYS[pair[2]],t) end
end
if lane=='regular' and holdMs>0 then
  redis.call('SET',KEYS[11],tostring(now+holdMs),'PX',holdMs)
end
local order=KEYS[3]
local expiry=KEYS[4]
if lane=='support' then
  order=KEYS[5];expiry=KEYS[6]
elseif lane=='background' then
  order=KEYS[9];expiry=KEYS[10]
end
if initial then
  for i=12,#KEYS do if redis.call('ZCARD',KEYS[i])>0 then return -1 end end
else
  if not redis.call('ZSCORE',expiry,token) then return -2 end
  for i=12,#KEYS do if not redis.call('ZSCORE',KEYS[i],token) then return -2 end end
end
local head=redis.call('ZRANGE',order,0,0)[1]
local capacity=redis.call('ZCARD',KEYS[1])<limit
if lane=='regular' then
  if redis.call('ZCARD',KEYS[2])>=regularLimit or redis.call('ZCARD',KEYS[5])>0 then capacity=false end
elseif lane=='background' then
  local interactiveBusy=redis.call('EXISTS',KEYS[11])==1
  local bgLimit=regularLimit
  if interactiveBusy and regularLimit>1 then bgLimit=regularLimit-1 end
  if redis.call('ZCARD',KEYS[2])>=regularLimit
    or redis.call('ZCARD',KEYS[8])>=bgLimit
    or redis.call('ZCARD',KEYS[5])>0
    or redis.call('ZCARD',KEYS[3])>0 then
    capacity=false
  end
end
if capacity and ((initial and not head) or (not initial and head==token)) then
  redis.call('ZREM',order,token);redis.call('ZREM',expiry,token)
  redis.call('ZADD',KEYS[1],now+lease,token);redis.call('PEXPIRE',KEYS[1],ttl)
  if lane=='regular' or lane=='background' then
    redis.call('ZADD',KEYS[2],now+lease,token);redis.call('PEXPIRE',KEYS[2],ttl)
  end
  if lane=='background' then
    redis.call('ZADD',KEYS[8],now+lease,token);redis.call('PEXPIRE',KEYS[8],ttl)
  end
  for i=12,#KEYS do redis.call('ZADD',KEYS[i],now+lease,token);redis.call('PEXPIRE',KEYS[i],ttl) end
  return 1
end
if not initial then return 2 end
local pending=redis.call('ZCARD',KEYS[3])+redis.call('ZCARD',KEYS[5])+redis.call('ZCARD',KEYS[9])
if wait<=0 or pending>=maxPending then return 0 end
local seq=redis.call('INCR',KEYS[7]);redis.call('PEXPIRE',KEYS[7],ttl)
redis.call('ZADD',order,seq,token);redis.call('PEXPIRE',order,ttl)
redis.call('ZADD',expiry,now+wait,token);redis.call('PEXPIRE',expiry,ttl)
for i=12,#KEYS do redis.call('ZADD',KEYS[i],now+wait,token);redis.call('PEXPIRE',KEYS[i],ttl) end
return 2
`;

export function inferenceTimeoutMs(requested:number):number{
 return Number.isFinite(requested)?Math.max(1000,Math.min(300_000,requested)):60_000;
}

export type AIAdmissionSnapshot={
 limit:number;active:number;regular:number;waiting:number;waitingSupport:number;maxPending:number;maxWaitMs:number;
};

export type AIAdmissionDetailedSnapshot=AIAdmissionSnapshot&{
 backgroundActive:number;waitingRegular:number;waitingBackground:number;interactivePressure:boolean;
};

@Injectable()
export class AIAdmissionService implements OnModuleDestroy{
 private readonly redis:Redis;
 private readonly limit:number;
 private readonly maxWaitMs:number;
 private readonly maxPending:number;
 private stopping=false;

 constructor(config:ConfigService){
  this.limit=config.values.CYRIS_AI_MAX_CONCURRENT;
  this.maxWaitMs=config.values.CYRIS_AI_MAX_WAIT_MS??8000;
  this.maxPending=config.values.CYRIS_AI_MAX_PENDING??16;
  this.redis=new Redis(config.values.REDIS_URL,{enableOfflineQueue:false,maxRetriesPerRequest:1,commandTimeout:1500});
  this.redis.on('error',()=>{});
 }

 get regularCapacity():number{
  return Math.max(1,this.limit-1);
 }

 async run<T>(lane:AIAdmissionLane,userId:string|null|undefined,timeoutMs:number,work:()=>Promise<T>,exclusiveScope?:string,waitForCapacity=false,skipUserLock=false):Promise<T>{
  if(this.stopping)throw new ServiceUnavailableException('AI is shutting down');
  const keys=[...sharedKeys];
  if(userId&&!(skipUserLock&&exclusiveScope))keys.push(keyPrefix+'user:'+userId);
  if(exclusiveScope)keys.push(keyPrefix+'scope:'+exclusiveScope);
  const token=randomUUID(),wait=waitForCapacity?this.maxWaitMs:0;
  const startedAt=performance.now();
  const deadline=startedAt+wait;
  const busy=()=>new HttpException('AI je vytížená. Zkus to za chvíli.',HttpStatus.TOO_MANY_REQUESTS);
  let initial=true;
  try{
   for(;;){
    if(this.stopping)throw new ServiceUnavailableException('AI is shutting down');
    if(!initial&&performance.now()>=deadline)throw busy();
    let state:unknown;
    try{
     state=await this.redis.eval(
      acquireSlot,
      keys.length,
      ...keys,
      this.limit,
      Math.max(1,this.limit-1),
      lane,
      inferenceTimeoutMs(timeoutMs)+5000,
      token,
      keyTtlMs,
      wait,
      this.maxPending,
      initial?'1':'0',
      interactiveHoldMs,
     );
    }catch{throw new ServiceUnavailableException('AI je dočasně nedostupná. Zkus to později.');}
    if(state===1){
     if(this.stopping)throw new ServiceUnavailableException('AI is shutting down');
     return await work();
    }
    if(state!==2)throw busy();
    initial=false;
    const now=performance.now();
    const remaining=deadline-now;
    if(remaining<=0)throw busy();
    // Short initial polling (40ms) cuts interactive handoff latency by 5x under contention.
    const pollMs=now-startedAt<500?40:120;
    await delay(Math.min(pollMs,remaining));
   }
  }finally{
   // Includes a lost Redis reply: remove our token, not other callers' claims.
   try{
    const release=this.redis.multi();
    for(let i=0;i<keys.length;i++){
     if(i===6||i===10)continue; // wait-sequence & interactive-active-until are STRING keys
     release.zrem(keys[i]!,token);
    }
    await release.exec();
   }catch{/* lease expiration is the crash fallback */}
  }
 }

 /** Live inference leases and expiring waiters, not GPU utilization. */
 async snapshot():Promise<AIAdmissionSnapshot|null>{
  const detailed=await this.detailedSnapshot();
  if(!detailed)return null;
  const {limit,active,regular,waiting,waitingSupport,maxPending,maxWaitMs}=detailed;
  return {limit,active,regular,waiting,waitingSupport,maxPending,maxWaitMs};
 }

 /** Extended live pressure view used by background batch generators to yield headroom. */
 async detailedSnapshot():Promise<AIAdmissionDetailedSnapshot|null>{
  try{
   const values=await this.redis.eval(
    `local c=redis.call('TIME')
     local now=tonumber(c[1])*1000+math.floor(tonumber(c[2])/1000)
     return {
      redis.call('ZCOUNT',KEYS[1],'('..now,'+inf'),
      redis.call('ZCOUNT',KEYS[2],'('..now,'+inf'),
      redis.call('ZCOUNT',KEYS[3],'('..now,'+inf'),
      redis.call('ZCOUNT',KEYS[4],'('..now,'+inf'),
      redis.call('ZCOUNT',KEYS[5],'('..now,'+inf'),
      redis.call('ZCOUNT',KEYS[6],'('..now,'+inf'),
      redis.call('EXISTS',KEYS[7])
     }`,
    7,
    sharedKeys[0]!, // active
    sharedKeys[1]!, // regular
    sharedKeys[3]!, // wait-regular-expiry
    sharedKeys[5]!, // wait-support-expiry
    sharedKeys[7]!, // background
    sharedKeys[9]!, // wait-background-expiry
    sharedKeys[10]!, // interactive-active-until
   );
   if(!Array.isArray(values)||values.length!==7||values.some(v=>!Number.isInteger(v)||v<0))return null;
   const waitingRegular=Number(values[2]);
   const waitingSupport=Number(values[3]);
   const waitingBackground=Number(values[5]);
   return {
    limit:this.limit,
    active:Number(values[0]),
    regular:Number(values[1]),
    waiting:waitingRegular+waitingSupport+waitingBackground,
    waitingSupport,
    maxPending:this.maxPending,
    maxWaitMs:this.maxWaitMs,
    backgroundActive:Number(values[4]),
    waitingRegular,
    waitingBackground,
    interactivePressure:Number(values[6])===1,
   };
  }catch{return null;}
 }

 onModuleDestroy(){this.stopping=true;this.redis.disconnect();}
}
