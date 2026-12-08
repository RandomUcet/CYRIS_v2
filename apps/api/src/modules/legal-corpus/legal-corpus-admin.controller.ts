import {BadRequestException,Body,ConflictException,Controller,ForbiddenException,Get,Post,Req,UseGuards} from '@nestjs/common';
import {and,desc,eq,sql} from 'drizzle-orm';
import {ActNumberSchema,legalCorpusSnapshots,legalCorpusSyncJobs,legalCorpusSyncState,PostgresLegalCorpusRepository} from '@cyris/db';
import {LegalCorpusBootstrapSchema,LegalCorpusControlSchema,LegalCorpusFailureCodeSchema,type LegalCorpusAdminStatus,type LegalCorpusBootstrapReceipt} from '@cyris/contracts';
import {Permissions,PermissionScopes} from '@cyris/shared';
import {DatabaseService} from '../database/database.service.js';
import {AuthorizationService} from '../authorization/authorization.service.js';
import {AuditService} from '../audit/audit.service.js';
import {AuthGuard,type CyrisRequest} from '../auth/guards/auth.guard.js';
import {CurrentUser} from '../auth/decorators/current-user.decorator.js';
import {PermissionsGuard} from '../authorization/guards/permissions.guard.js';
import {RequirePermission} from '../authorization/decorators/require-permission.decorator.js';
import type {AuthenticatedUser} from '../auth/session.service.js';

const collection='CZ_STATUTE';
const iso=(value:Date|null|undefined)=>value?.toISOString()??null;

@Controller('admin/legal-corpus')
@UseGuards(AuthGuard,PermissionsGuard)
@RequirePermission(Permissions.PLATFORM_MANAGE,PermissionScopes.PLATFORM)
export class LegalCorpusAdminController {
 constructor(private readonly db:DatabaseService,private readonly auth:AuthorizationService,private readonly audit:AuditService){}

 @Get()
 async status(@CurrentUser() user:AuthenticatedUser,@Req() req:CyrisRequest):Promise<LegalCorpusAdminStatus>{
  if(req.viewAs)throw new ForbiddenException('Corpus administration unavailable in preview mode');
  await this.auth.assertAuthorized({user,permission:Permissions.PLATFORM_MANAGE,txClient:this.db.client});
  // Bounded metadata only; no provision scans, network probes or initialization writes.
  const [snapshots,states,jobs]=await Promise.all([
   this.db.client.select({id:legalCorpusSnapshots.id,activatedAt:legalCorpusSnapshots.activatedAt,acts:legalCorpusSnapshots.actCount,provisions:legalCorpusSnapshots.provisionCount,versions:legalCorpusSnapshots.versionCount,scopeDate:legalCorpusSnapshots.scopeDate}).from(legalCorpusSnapshots).where(and(eq(legalCorpusSnapshots.collection,collection),eq(legalCorpusSnapshots.status,'ACTIVE'))).limit(1),
   this.db.client.select({paused:legalCorpusSyncState.paused,active:sql<boolean>`coalesce(${legalCorpusSyncState.leaseExpiresAt}>now(),false)`,lastAttemptAt:legalCorpusSyncState.lastAttemptAt,lastSuccessAt:legalCorpusSyncState.lastSuccessAt,hasError:sql<boolean>`${legalCorpusSyncState.lastError} is not null`,indexStatus:legalCorpusSyncState.searchIndexStatus,indexSnapshot:legalCorpusSyncState.searchIndexSyncedSnapshotId,indexLastSyncAt:legalCorpusSyncState.searchIndexLastSyncAt,catalog:sql<unknown>`${legalCorpusSyncState.metricsJson}->'automaticCatalog'`}).from(legalCorpusSyncState).where(eq(legalCorpusSyncState.collection,collection)).limit(1),
   this.db.client.select({
    id:legalCorpusSyncJobs.id,status:legalCorpusSyncJobs.status,scopeDate:legalCorpusSyncJobs.scopeDate,totalActs:legalCorpusSyncJobs.totalActs,
    completedActs:legalCorpusSyncJobs.completedActCount,stagedProvisions:legalCorpusSyncJobs.stagedProvisionsCount,
    updatedAt:legalCorpusSyncJobs.updatedAt,hasError:sql<boolean>`${legalCorpusSyncJobs.lastError} is not null`,
    failedAct:sql<string|null>`${legalCorpusSyncJobs.cursorJson}->>'failedAct'`,
    failureCode:sql<string|null>`${legalCorpusSyncJobs.cursorJson}->>'failureCode'`,
   }).from(legalCorpusSyncJobs).where(eq(legalCorpusSyncJobs.collection,collection)).orderBy(
    desc(sql`(${legalCorpusSyncJobs.mode}='DATED_BOOTSTRAP' and ${legalCorpusSyncJobs.status} in ('PENDING','RUNNING','PAUSED','FAILED')
      and not exists(select 1 from ${legalCorpusSnapshots} where ${legalCorpusSnapshots.collection}=${collection} and ${legalCorpusSnapshots.status}='ACTIVE'))`),
    desc(legalCorpusSyncJobs.updatedAt),
   ).limit(1),
  ]);
  const snapshot=snapshots[0],state=states[0],job=jobs[0];
  const catalog=state?.catalog as Partial<NonNullable<LegalCorpusAdminStatus['catalog']>>|null|undefined;
  const validCatalog=catalog&&typeof catalog==='object'&&['PARTIAL','IMPORT_PENDING','CAPACITY_LIMIT','CATALOG_COVERED','SOURCE_UNAVAILABLE'].includes(String(catalog.state));
  const count=(n:unknown)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0?n:null;
  return {checkedAt:new Date().toISOString(),
   ...(validCatalog?{catalog:{state:catalog!.state!,supportedActs:count(catalog!.supportedActs),rawRecords:count(catalog!.rawRecords)}}:{}),
   snapshot:snapshot?{activatedAt:iso(snapshot.activatedAt),acts:snapshot.acts,provisions:snapshot.provisions,versions:snapshot.versions,...(snapshot.scopeDate?{scopeDate:snapshot.scopeDate}:{})}:null,
   sync:{paused:state?.paused??false,active:state?.active??false,lastAttemptAt:iso(state?.lastAttemptAt),lastSuccessAt:iso(state?.lastSuccessAt),hasError:state?.hasError??false},
   index:{status:state?.indexStatus??'UNAVAILABLE',inSync:Boolean(snapshot&&state?.indexStatus==='READY'&&state.indexSnapshot===snapshot.id),lastSyncAt:iso(state?.indexLastSyncAt)},
   job:job?publicJobStatus(job):null,
  };
 }

 @Post('bootstrap')
 async bootstrap(@Body() body:unknown,@CurrentUser() user:AuthenticatedUser,@Req() req:CyrisRequest):Promise<LegalCorpusBootstrapReceipt>{
  if(req.viewAs)throw new ForbiddenException('Corpus administration unavailable in preview mode');
  const parsed=LegalCorpusBootstrapSchema.safeParse(body);
  if(!parsed.success)throw new BadRequestException('Invalid corpus bootstrap date');
  const repository=new PostgresLegalCorpusRepository(this.db.client);
  return this.db.client.transaction(async tx=>{
   await this.auth.assertAuthorized({user,permission:Permissions.PLATFORM_MANAGE,txClient:tx});
   const result=await repository.queueDatedBootstrap(tx,parsed.data.scopeDate);
   if(result.status==='ACTIVE_SNAPSHOT')throw new ConflictException('An active snapshot already exists');
   if(result.status==='ACTIVE_LEASE')throw new ConflictException('A legal corpus worker already owns the import lease');
   if(result.status==='DIFFERENT_DATE_QUEUED')throw new ConflictException('A different bootstrap date is already queued');
   await this.auth.assertAuthorized({user,permission:Permissions.PLATFORM_MANAGE,txClient:tx});
   if(result.status==='QUEUED')await this.audit.record({txClient:tx,action:'legal.corpus.bootstrap.queued',category:'ADMIN',
    actorUserId:user.id,requestId:req.id,resourceType:'legal_corpus',resourceId:collection,
    metadata:{collection,scopeDate:result.scopeDate,reference:result.reference}});
   return {scopeDate:result.scopeDate,reference:result.reference};
  });
 }

 @Post('control')
 async control(@Body() body:unknown,@CurrentUser() user:AuthenticatedUser,@Req() req:CyrisRequest):Promise<{paused:boolean}>{
  if(req.viewAs)throw new ForbiddenException('Corpus administration unavailable in preview mode');
  const input=LegalCorpusControlSchema.safeParse(body);
  if(!input.success)throw new BadRequestException('Invalid corpus control request');
  const command=input.data;
  return this.db.client.transaction(async tx=>{
   await this.auth.assertAuthorized({user,permission:Permissions.PLATFORM_MANAGE,txClient:tx});
   await tx.insert(legalCorpusSyncState).values({collection}).onConflictDoNothing();
   const [current]=await tx.select({paused:legalCorpusSyncState.paused}).from(legalCorpusSyncState).where(eq(legalCorpusSyncState.collection,collection)).for('update').limit(1);
   if(!current||current.paused!==command.expectedPaused)throw new ConflictException('Synchronization state changed; refresh before retrying');
   await this.auth.assertAuthorized({user,permission:Permissions.PLATFORM_MANAGE,txClient:tx});
   const paused=command.action==='PAUSE';
   await tx.update(legalCorpusSyncState).set({paused,pauseReason:command.action==='PAUSE'?command.reason:null,updatedAt:new Date()}).where(eq(legalCorpusSyncState.collection,collection));
   await this.audit.record({txClient:tx,action:paused?'legal.corpus.sync.paused':'legal.corpus.sync.resumed',category:'ADMIN',actorUserId:user.id,requestId:req.id,resourceType:'legal_corpus',resourceId:collection,metadata:{collection,paused}});
   return {paused};
  });
 }
}

function publicJobStatus(job:{
 id:string;status:string;totalActs:number;completedActs:number;stagedProvisions:number;
 updatedAt:Date;hasError:boolean;failedAct:string|null;failureCode:string|null;scopeDate:string|null;
}):NonNullable<LegalCorpusAdminStatus['job']>{
 const {id,failedAct,failureCode,updatedAt,scopeDate,...summary}=job;
 const act=ActNumberSchema.safeParse(failedAct);
 const code=LegalCorpusFailureCodeSchema.safeParse(failureCode);
 return {
  ...summary,updatedAt:updatedAt.toISOString(),
  ...(scopeDate?{scopeDate}:{}),
  ...(job.status==='FAILED'&&job.hasError&&act.success&&code.success?{failure:{reference:id,act:act.data,code:code.data}}:{}),
 };
}
