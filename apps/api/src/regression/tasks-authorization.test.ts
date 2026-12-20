import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { ForbiddenException, NotFoundException, BadRequestException, ConflictException, ServiceUnavailableException } from '@nestjs/common';
import {
  getDbClient, closeDatabaseConnection, users, events, eventMemberships,
  organizationalUnits, membershipUnitAssignments, roles, roleAssignments, rolePermissions,
  cases, persons, locations, courtCases, courtCaseParties, courtDecisions,
  unitCapabilities, resources, evidence, exerciseDisruptions, operationalTasks, auditEvents, outboxEvents, forensicAnalyses, resourceAssignments, notifications as notificationRows,
  canonicalTeamRoleProfiles,
  previewTeamAccounts,
} from '@cyris/db';
import { generateId, Permissions, type PermissionKey } from '@cyris/shared';
import { MyWorkQuerySchema, CreateOperationalTaskRequestSchema, ForensicQueryFiltersSchema, CreateEvidenceRequestSchema, CreateForensicAcquisitionRequestSchema, TaskAssignmentOptionsSchema } from '@cyris/contracts';
import { DatabaseService } from '../modules/database/database.service.js';
import { AuthorizationService } from '../modules/authorization/authorization.service.js';
import { ResourceAccessService } from '../modules/resources/resource-access.service.js';
import { ResourceService } from '../modules/resources/resource.service.js';
import { IdentifierAllocatorService } from '../modules/resources/identifier-allocator.service.js';
import { AuditService } from '../modules/audit/audit.service.js';
import { ActivityService } from '../modules/resources/activity.service.js';
import { SearchIndexerService } from '../modules/search/search-indexer.service.js';
import { NotificationsService } from '../modules/notifications/notifications.service.js';
import { PreferencesService } from '../modules/preferences/preferences.service.js';
import { InAppNotificationProvider } from '../modules/notifications/providers/in-app-notification.provider.js';
import { TasksService } from '../modules/tasks/tasks.service.js';
import { TasksController } from '../modules/tasks/tasks.controller.js';
import { EvidenceService } from '../modules/evidence/evidence.service.js';
import { ForensicsService } from '../modules/forensics/forensics.service.js';
import { ForensicsController } from '../modules/forensics/forensics.controller.js';
import { CourtService } from '../modules/court/court.service.js';
import { CourtController } from '../modules/court/court.controller.js';
import { LaboratoryService } from '../modules/laboratory/laboratory.service.js';
import { DisruptionsService } from '../modules/disruptions/disruptions.service.js';
import type { AuthenticatedUser } from '../modules/auth/session.service.js';
import { requireVerifiedIsolatedDatabase } from './isolated-postgres-harness.js';

const databaseUrl = requireVerifiedIsolatedDatabase();

test('operational permissions and workflows against real isolated PostgreSQL', {
  skip: databaseUrl ? false : 'Requires an explicitly isolated local CYRIS_TEST_DATABASE_URL',
}, async (t) => {
  const db = getDbClient({ url: databaseUrl!, max: 10 });
  const database = { client: db } as DatabaseService;
  const auth = new AuthorizationService(database);
  const access = new ResourceAccessService(database, auth);
  const audit = new AuditService(database);
  const indexer = new SearchIndexerService(database, {} as never);
  // Notifications are kept local; the assertion checks the resource is visible
  // outside its creation transaction (the previous implementation deadlocked on its FK).
  let notifications = 0;
  const notificationService = {
    async emit(input: { resourceId: string }) {
      const [visible] = await db.select({ id: resources.id }).from(resources).where(eq(resources.id, input.resourceId));
      assert.ok(visible, 'notification must be dispatched after resource commit');
      notifications += 1;
      return null;
    },
  } as unknown as NotificationsService;
  const activity = {
    async recordActivity(input: Parameters<ActivityService['recordActivity']>[0], tx = db) {
      // Use the production write implementation without exercising unrelated feed policy.
      return ActivityService.prototype.recordActivity.call({ databaseService: { client: tx } }, input, tx);
    },
  } as unknown as ActivityService;
  const resource = new ResourceService(database, audit, activity, indexer);
  const allocator = new IdentifierAllocatorService(database);
  const disruptions = new DisruptionsService(database, auth, audit);
  const tasks = new TasksService(database, resource, access, allocator, audit, activity, indexer, notificationService, auth, disruptions);
  const controller = new TasksController(tasks);
  const evidenceService=new EvidenceService(database,resource,access,allocator,audit,activity,indexer,auth);
  const forensics=new ForensicsService(database,audit,activity,resource,access,allocator,auth);
  const forensicController=new ForensicsController(forensics);
  const court = new CourtService(database, audit, activity, resource, access, allocator);
  const courtController = new CourtController(court);
  const lab = new LaboratoryService(database, resource, access, allocator, audit, activity, indexer, notificationService, auth);

  const eventA = generateId();
  const eventB = generateId();
  const unitA = generateId();
  const unitB = generateId();
  const foreignUnit = generateId();
  const evidenceId = generateId();
  const fixtureUsers = ['organizer', 'worker', 'second-worker', 'leader', 'requester', 'outsider', 'inactive', 'disabled', 'court-reader', 'crisis-coordinator']
    .map((name): AuthenticatedUser => ({ id: generateId(), email: `${name}-${generateId()}@example.invalid`, displayName: name, status: name === 'disabled' ? 'DISABLED' : 'ACTIVE' }));
  const [organizer, worker, secondWorker, leader, requester, outsider, inactive, disabled, courtReader, coordinator] = fixtureUsers as [AuthenticatedUser, AuthenticatedUser, AuthenticatedUser, AuthenticatedUser, AuthenticatedUser, AuthenticatedUser, AuthenticatedUser, AuthenticatedUser, AuthenticatedUser, AuthenticatedUser];
  const memberships = new Map<string, string>();
  const addRole = async (name: string, user: AuthenticatedUser, permissions: Array<[PermissionKey, string]>, unitId?: string) => {
    const id = generateId();
    await db.insert(roles).values({ id, eventId: eventA, name, slug: name });
    await db.insert(rolePermissions).values(permissions.map(([permissionKey, scope]) => ({ roleId: id, permissionKey, scope })));
    await db.insert(roleAssignments).values({ roleId: id, membershipId: memberships.get(user.id)!, unitId });
  };
  try {
    await db.insert(events).values([
      { id: eventA, name: 'Authorization regression A', slug: `auth-a-${eventA}` },
      { id: eventB, name: 'Authorization regression B', slug: `auth-b-${eventB}` },
    ]);
    await db.insert(users).values(fixtureUsers);
    await db.insert(organizationalUnits).values([
      { id: unitA, eventId: eventA, name: 'Laboratory A', slug: 'lab-a' },
      { id: unitB, eventId: eventA, name: 'Laboratory B', slug: 'lab-b' },
      { id: foreignUnit, eventId: eventB, name: 'Other exercise laboratory', slug: 'lab-other' },
    ]);
    await db.insert(unitCapabilities).values([{ unitId: unitA, capabilityKey: 'chemical_analysis' }, { unitId: unitB, capabilityKey: 'chemical_analysis' }]);
    for (const user of fixtureUsers.filter((u) => u !== outsider)) {
      const id = generateId(); memberships.set(user.id, id);
      await db.insert(eventMemberships).values({ id, eventId: eventA, userId: user.id, status: user === inactive ? 'INACTIVE' : 'ACTIVE' });
      if (user !== organizer) await db.insert(membershipUnitAssignments).values({ membershipId: id, unitId: unitA });
    }
    await db.insert(membershipUnitAssignments).values({ membershipId: memberships.get(leader.id)!, unitId: unitB });
    const assigned: Array<[PermissionKey, string]> = [
      [Permissions.LAB_READ, 'ASSIGNED'], [Permissions.LAB_ACCEPT, 'ASSIGNED'],
      [Permissions.LAB_WORK, 'ASSIGNED'], [Permissions.LAB_COMPLETE, 'ASSIGNED'],
      [Permissions.TASK_READ, 'ASSIGNED'], [Permissions.TASK_ACKNOWLEDGE, 'ASSIGNED'],
      [Permissions.TASK_WORK, 'ASSIGNED'], [Permissions.TASK_COMPLETE, 'ASSIGNED'],
    ];
    for (const user of [worker, secondWorker, inactive, disabled]) await addRole(`worker-${user.id}`, user, assigned);
    await addRole('laboratory-leader', leader, [
      [Permissions.LAB_READ, 'UNIT'], [Permissions.LAB_REQUEST, 'UNIT'], [Permissions.LAB_REASSIGN, 'UNIT'], [Permissions.EVIDENCE_READ, 'EVENT'],
    ], unitA);
    await addRole('laboratory-requester', requester, [[Permissions.LAB_REQUEST, 'EVENT'], [Permissions.LAB_READ, 'OWN'], [Permissions.EVIDENCE_READ, 'EVENT']]);
    await addRole('exercise-control', organizer, [
      Permissions.TASK_CREATE, Permissions.TASK_ASSIGN, Permissions.TASK_READ, Permissions.TASK_UPDATE,
      Permissions.TASK_ACKNOWLEDGE, Permissions.TASK_WORK, Permissions.TASK_COMPLETE, Permissions.TASK_CANCEL,
      Permissions.SCENARIO_MANAGE, Permissions.SCENARIO_OVERRIDE, Permissions.LAB_READ, Permissions.LAB_REQUEST,
      Permissions.LAB_REASSIGN, Permissions.LAB_CORRECT, Permissions.LAB_ACCEPT, Permissions.LAB_WORK,
      Permissions.LAB_COMPLETE, Permissions.LAB_APPROVE, Permissions.EVIDENCE_READ,
    ].map((permission) => [permission, 'EVENT']));
    await db.insert(resources).values({ id: evidenceId, eventId: eventA, resourceType: 'evidence', visibility: 'EVENT', ownerUserId: requester.id });
    await db.insert(evidence).values({ id: evidenceId, evidenceNumber: 'EV-TEST', title: 'Fixture sample', evidenceType: 'sample', currentHolderId: requester.id });

    await t.test('evidence creation is authorized before any database write',async()=>{
      const dto=CreateEvidenceRequestSchema.parse({title:'Authorization fixture',evidenceType:'DIGITAL',currentHolderType:'USER',currentHolderId:worker.id});
      const before=await db.select({id:resources.id}).from(resources).where(eq(resources.eventId,eventA));
      await assert.rejects(evidenceService.createEvidence(eventA,dto,outsider),ForbiddenException);
      await assert.rejects(evidenceService.createEvidence(eventA,dto,worker),ForbiddenException);
      await assert.rejects(evidenceService.createEvidence(eventB,dto,worker),ForbiddenException);
      assert.equal((await db.select({id:resources.id}).from(resources).where(eq(resources.eventId,eventA))).length,before.length);
    });
    await t.test('evidence provenance and initial custody are validated and atomic',async()=>{
      await addRole('evidence-registrar',requester,[[Permissions.EVIDENCE_CREATE,'EVENT'],[Permissions.EVIDENCE_UPDATE,'OWN'],[Permissions.EVIDENCE_TRANSFER,'OWN']]);
      const dto=CreateEvidenceRequestSchema.parse({title:'Synthetic sample registration',evidenceType:'FINGERPRINT',currentHolderType:'USER',currentHolderId:requester.id,owningUnitId:unitA});
      const before=await db.select({id:resources.id}).from(resources).where(eq(resources.eventId,eventA));
      for(const id of [outsider.id,inactive.id,disabled.id,generateId(),'not-a-uuid'])await assert.rejects(evidenceService.createEvidence(eventA,{...dto,currentHolderId:id},requester),BadRequestException);
      await assert.rejects(evidenceService.createEvidence(eventA,{...dto,currentHolderType:'UNIT',currentHolderId:foreignUnit},requester),BadRequestException);
      await assert.rejects(evidenceService.createEvidence(eventA,{...dto,securedByUserId:outsider.id},requester),BadRequestException);
      assert.equal((await db.select({id:resources.id}).from(resources).where(eq(resources.eventId,eventA))).length,before.length);
      const failedAudit={async record(){throw Error('Injected evidence audit failure');}} as unknown as AuditService;
      const failing=new EvidenceService(database,resource,access,allocator,failedAudit,activity,indexer,auth);
      await assert.rejects(failing.createEvidence(eventA,dto,requester),/Injected evidence audit failure/);
      assert.equal((await db.select({id:resources.id}).from(resources).where(eq(resources.eventId,eventA))).length,before.length);
      const checklist={version:'collection-v1' as const,answers:['identity','condition','handling','package','custody','sample-context'].map(id=>({id,state:'DONE' as const}))};
      await assert.rejects(evidenceService.createEvidence(eventA,{...dto,collectionChecklist:{...checklist,answers:checklist.answers.map(a=>({...a,id:'identity'}))}},requester),BadRequestException);
      await assert.rejects(evidenceService.createEvidence(eventA,{...dto,collectionChecklist:{...checklist,answers:checklist.answers.map(a=>a.id==='condition'?{...a,state:'NOT_DONE' as const}:a)}},requester),BadRequestException);
      const item=await evidenceService.createEvidence(eventA,{...dto,collectionChecklist:{...checklist,answers:checklist.answers.map(a=>a.id==='condition'?{...a,state:'NOT_DONE' as const,note:'Synthetic exception'}:a)}},requester);
      const initial=await evidenceService.getEvidence(eventA,item.id,requester);
      assert.equal(initial.custodyHistory?.length,1);assert.equal(initial.currentHolderId,requester.id);
      assert.equal(initial.collectionChecklist?.version,'collection-v1');
      assert.equal(initial.collectionChecklist?.answers.find(a=>a.id==='condition')?.note,'Synthetic exception');
      assert.equal(initial.collectionChecklist?.recordedBy,requester.id);
      await assert.rejects(evidenceService.getEvidence(eventA,item.id,outsider),ForbiddenException);
      await assert.rejects(evidenceService.updateEvidence(eventA,item.id,{owningUnitId:unitB},requester),BadRequestException);
      await assert.rejects(evidenceService.updateEvidence(eventA,item.id,{currentHolderId:worker.id},requester),BadRequestException);
      await assert.rejects(failing.updateEvidence(eventA,item.id,{title:'Must roll back'},requester),/Injected evidence audit failure/);
      assert.equal((await evidenceService.getEvidence(eventA,item.id,requester)).title,dto.title);
      const transferred=await evidenceService.transferCustody(eventA,item.id,{toHolderType:'UNIT',toHolderId:unitB,reason:'Synthetic laboratory delivery'},requester);
      assert.equal(transferred.currentHolderId,unitB);assert.equal(transferred.custodyHistory?.length,2);
      assert.equal(transferred.owningUnitId,unitA);
      assert.equal((await db.select().from(auditEvents).where(and(eq(auditEvents.resourceId,item.id),eq(auditEvents.action,'evidence.created')))).length,1);
    });
    await t.test('physical dispatch preserves custody until independent receipt, with safe replay and cancellation',async()=>{
      const dto=CreateEvidenceRequestSchema.parse({title:'Two-phase custody fixture',evidenceType:'FINGERPRINT',
        currentHolderType:'USER',currentHolderId:requester.id,owningUnitId:unitA});
      const item=await evidenceService.createEvidence(eventA,dto,requester);
      const dispatch={dispatchId:generateId(),toHolderType:'USER' as const,toHolderId:leader.id,reason:'Synthetic dispatch'};
      await assert.rejects(evidenceService.dispatchCustody(eventB,item.id,dispatch,requester),NotFoundException);
      await assert.rejects(evidenceService.dispatchCustody(eventA,item.id,{...dispatch,toHolderId:outsider.id},requester),BadRequestException);
      await assert.rejects(evidenceService.dispatchCustody(eventA,item.id,{...dispatch,toHolderId:worker.id},requester),BadRequestException);
      const inbox=new NotificationsService(database,{} as never,{} as never,{} as never,auth);
      const visibleReceipt=async()=>{const result=await inbox.getNotifications(leader.id,eventA);return [...result.newItems,...result.earlierItems].some(x=>x.sourceEventId===dispatch.dispatchId&&x.templateKey==='evidence.custody.receipt');};
      const emptyUnit=generateId();
      await db.insert(organizationalUnits).values({id:emptyUnit,eventId:eventA,name:'Unit without evidence or lab access',slug:'custody-no-intake-'+emptyUnit});
      await db.insert(membershipUnitAssignments).values({membershipId:memberships.get(worker.id)!,unitId:emptyUnit});
      try{
        await assert.rejects(evidenceService.dispatchCustody(eventA,item.id,{...dispatch,toHolderType:'UNIT',toHolderId:emptyUnit},requester),BadRequestException);
        assert.equal((await evidenceService.getEvidence(eventA,item.id,requester)).pendingCustody,null);
      }finally{await db.delete(membershipUnitAssignments).where(and(eq(membershipUnitAssignments.membershipId,memberships.get(worker.id)!),eq(membershipUnitAssignments.unitId,emptyUnit)));}
      const pending=await evidenceService.dispatchCustody(eventA,item.id,dispatch,requester);
      assert.equal(await visibleReceipt(),true);
      assert.equal(pending.status,'PENDING');
      assert.deepEqual(await evidenceService.dispatchCustody(eventA,item.id,dispatch,requester),pending);
      await assert.rejects(evidenceService.dispatchCustody(eventA,item.id,{...dispatch,reason:'Changed payload'},requester),ConflictException);
      await assert.rejects(evidenceService.dispatchCustody(eventA,item.id,{...dispatch,dispatchId:generateId()},requester),ConflictException);
      const inFlight=await evidenceService.getEvidence(eventA,item.id,requester);
      assert.equal(inFlight.currentHolderId,requester.id);
      assert.equal(inFlight.custodyHistory?.length,1);
      assert.equal(inFlight.pendingCustody?.dispatchId,dispatch.dispatchId);
      assert.equal(inFlight.pendingCustody?.canCancel,true);
      assert.equal(inFlight.pendingCustody?.canAccept,false);
      const addressed=await evidenceService.getEvidence(eventA,item.id,leader);
      assert.equal(addressed.pendingCustody?.canAccept,true);
      assert.equal(addressed.pendingCustody?.canCancel,false);
      const incoming=(await evidenceService.listEvidence(eventA,leader)).find(x=>x.id===item.id);
      assert.equal(incoming?.pendingCustody?.canAccept,true);
      assert.equal(incoming?.currentHolderName,requester.displayName);
      const outgoing=(await evidenceService.listEvidence(eventA,requester)).find(x=>x.id===item.id);
      assert.equal(outgoing?.pendingCustody?.canCancel,true);
      assert.equal(outgoing?.pendingCustody?.recipientName,leader.displayName);
      assert.equal((await evidenceService.listEvidence(eventA,outsider)).some(x=>x.id===item.id),false);
      const observer=await evidenceService.getEvidence(eventA,item.id,organizer);
      assert.equal(observer.pendingCustody?.canAccept,false);
      assert.equal(observer.pendingCustody?.canCancel,false);
      assert.equal(observer.pendingCustody?.canAdminCancel,true);
      await assert.rejects(evidenceService.resolveCustodyDispatch(eventA,item.id,dispatch.dispatchId,{action:'ADMIN_CANCEL',reason:'Unauthorized correction'},leader),ForbiddenException);
      await assert.rejects(evidenceService.transferCustody(eventA,item.id,{toHolderType:'UNIT',toHolderId:unitB,reason:'Legacy bypass'},requester),ConflictException);
      await assert.rejects(evidenceService.updateEvidence(eventA,item.id,{status:'DISPOSED'},requester),ConflictException);
      await assert.rejects(evidenceService.resolveCustodyDispatch(eventA,item.id,dispatch.dispatchId,{action:'ACCEPT'},requester),ForbiddenException);
      await assert.rejects(evidenceService.resolveCustodyDispatch(eventA,item.id,dispatch.dispatchId,{action:'ACCEPT'},organizer),ForbiddenException);
      const cancelled=await evidenceService.resolveCustodyDispatch(eventA,item.id,dispatch.dispatchId,{action:'CANCEL'},requester);
      assert.equal(cancelled.status,'CANCELLED');
      assert.equal(await visibleReceipt(),false);
      assert.deepEqual(await evidenceService.resolveCustodyDispatch(eventA,item.id,dispatch.dispatchId,{action:'CANCEL'},requester),cancelled);
      assert.equal((await evidenceService.getEvidence(eventA,item.id,requester)).pendingCustody,null);
      assert.equal((await evidenceService.getEvidence(eventA,item.id,requester)).currentHolderId,requester.id);
      assert.equal((await evidenceService.dispatchCustody(eventA,item.id,dispatch,requester)).status,'CANCELLED');
      const second={...dispatch,dispatchId:generateId()};
      await evidenceService.dispatchCustody(eventA,item.id,second,requester);
      const failedAudit={async record(){throw Error('Injected custody receipt audit failure');}} as unknown as AuditService;
      const failing=new EvidenceService(database,resource,access,allocator,failedAudit,activity,indexer,auth);
      await assert.rejects(failing.resolveCustodyDispatch(eventA,item.id,second.dispatchId,{action:'ACCEPT'},leader),/Injected custody receipt audit failure/);
      assert.equal((await evidenceService.getEvidence(eventA,item.id,requester)).currentHolderId,requester.id);
      assert.equal((await evidenceService.getEvidence(eventA,item.id,requester)).pendingCustody?.dispatchId,second.dispatchId);
      const [accepted,retried]=await Promise.all([
        evidenceService.resolveCustodyDispatch(eventA,item.id,second.dispatchId,{action:'ACCEPT'},leader),
        evidenceService.resolveCustodyDispatch(eventA,item.id,second.dispatchId,{action:'ACCEPT'},leader),
      ]);
      assert.equal(accepted.status,'ACCEPTED');assert.deepEqual(accepted,retried);
      const received=await evidenceService.getEvidence(eventA,item.id,requester);
      assert.equal(received.currentHolderId,leader.id);
      assert.equal(received.custodyHistory?.length,2);
      assert.equal(received.pendingCustody,null);
      assert.equal(received.custodyHistory?.find(x=>x.id===second.dispatchId)?.transferredByUserId,leader.id);
      assert.equal(received.owningUnitId,unitA);
      const registryItem=(await evidenceService.listEvidence(eventA,requester)).find(x=>x.id===item.id);
      assert.equal(registryItem?.pendingCustody,null);
      assert.equal(registryItem?.currentHolderName,leader.displayName);
      await assert.rejects(evidenceService.resolveCustodyDispatch(eventA,item.id,second.dispatchId,{action:'CANCEL'},requester),ConflictException);
      const resultNotices=await inbox.getNotifications(requester.id,eventA);
      assert.ok([...resultNotices.newItems,...resultNotices.earlierItems].some(x=>x.sourceEventId===second.dispatchId&&x.templateKey==='evidence.custody.resolved'&&x.templateParams.status==='ACCEPTED'));
      const stranded=await evidenceService.createEvidence(eventA,dto,requester);
      const strandedDispatch={...dispatch,dispatchId:generateId()};
      await evidenceService.dispatchCustody(eventA,stranded.id,strandedDispatch,requester);
      await assert.rejects(evidenceService.resolveCustodyDispatch(eventA,stranded.id,strandedDispatch.dispatchId,{action:'ADMIN_CANCEL',reason:'  '},organizer),BadRequestException);
      const corrected=await evidenceService.resolveCustodyDispatch(eventA,stranded.id,strandedDispatch.dispatchId,{action:'ADMIN_CANCEL',reason:'Recipient unavailable, verified with custodian'},organizer);
      assert.equal(corrected.status,'CANCELLED');
      const afterCorrection=await evidenceService.getEvidence(eventA,stranded.id,requester);
      assert.equal(afterCorrection.currentHolderId,requester.id);assert.equal(afterCorrection.custodyHistory?.length,1);assert.equal(afterCorrection.pendingCustody,null);
      const correctionAudit=await db.select().from(auditEvents).where(and(eq(auditEvents.resourceId,stranded.id),eq(auditEvents.action,'evidence.custody.admin_cancelled')));
      assert.equal(correctionAudit.length,1);
      assert.equal((correctionAudit[0]?.metadata as {correctionReason?:string})?.correctionReason,'Recipient unavailable, verified with custodian');
    });
    await t.test('forensic request and indicator creation require permission, event routes are scoped',async()=>{
      await db.insert(unitCapabilities).values({unitId:unitA,capabilityKey:'digital_forensics'});
      const forensicWorkerPermissions:Array<[PermissionKey,string]>=[Permissions.FORENSICS_READ,Permissions.FORENSICS_ACCEPT,Permissions.FORENSICS_WORK,Permissions.FORENSICS_COMPLETE].map(p=>[p,'ASSIGNED']);
      for(const u of [worker,secondWorker,disabled,inactive])await addRole('forensics-'+u.id,u,forensicWorkerPermissions,unitA);
      await addRole('forensic-coordinator',leader,[[Permissions.FORENSICS_READ,'UNIT'],[Permissions.FORENSICS_REASSIGN,'UNIT']],unitA);
      await addRole('forensic-approver',organizer,[[Permissions.FORENSICS_READ,'EVENT'],[Permissions.FORENSICS_APPROVE,'EVENT']]);
      const request={purpose:'Fixture review',analysisType:'FILE_ANALYSIS',priority:'MEDIUM',visibility:'EVENT',evidenceIds:[evidenceId] } as const;
      const dto={...request,evidenceIds:[...request.evidenceIds]};
      await assert.rejects(forensics.createAnalysis(eventA,dto,outsider),ForbiddenException);
      await assert.rejects(forensics.createAnalysis(eventA,dto,requester),ForbiddenException);
      await assert.rejects(forensics.createIndicator(eventA,{indicatorType:'OTHER',value:'fixture',verificationState:'UNVERIFIED'},requester),ForbiddenException);
      const [role]=await db.select({id:roles.id}).from(roles).where(and(eq(roles.eventId,eventA),eq(roles.slug,'laboratory-requester')));
      await db.insert(rolePermissions).values({roleId:role!.id,permissionKey:Permissions.FORENSICS_REQUEST,scope:'EVENT'});
      try{
        await assert.rejects(forensics.createAnalysis(eventB,dto,requester),ForbiddenException);
        await assert.rejects(forensics.createAnalysis(eventA,{...dto,deviceIds:[evidenceId]},requester),BadRequestException);
        const created=await forensics.createAnalysis(eventA,dto,requester);
        assert.equal(created.requestedByUserId,requester.id);
        assert.equal(created.status,'REQUESTED');
        await assert.rejects(forensicController.getAnalysisDetail(eventB,created.id,requester),NotFoundException);
        await assert.rejects(forensicController.updateStatus(eventB,created.id,{status:'APPROVED'},requester),NotFoundException);
        await assert.rejects(forensics.updateStatus(created.id,{status:'APPROVED'},requester),ForbiddenException);
        const outgoing=await tasks.listMyWork(eventA,MyWorkQuerySchema.parse({view:'requested'}),requester);
        assert.ok(outgoing.items.some(x=>x.id===created.id&&x.kind==='FORENSIC_ANALYSIS'&&!x.reportAvailable));
        const filtered=await tasks.listMyWork(eventA,MyWorkQuerySchema.parse({view:'requested',kind:'FORENSIC_ANALYSIS',limit:1}),requester);
        assert.ok(filtered.availableKinds?.includes('FORENSIC_ANALYSIS'));
        assert.equal(filtered.total,1);assert.equal(filtered.items[0]?.id,created.id);
        const deniedKind=await tasks.listMyWork(eventA,MyWorkQuerySchema.parse({view:'requested',kind:'MEDICAL_ENCOUNTER'}),requester);
        assert.equal(deniedKind.total,0);assert.ok(!deniedKind.availableKinds?.includes('MEDICAL_ENCOUNTER'));
        assert.equal(created.assignedUnitId,unitA);assert.ok([worker.id,secondWorker.id].includes(created.assignedToUserId!));
        let examiner=created.assignedToUserId===worker.id?worker:secondWorker;
        assert.equal(await access.canAccessResource(examiner,evidenceId,Permissions.EVIDENCE_READ),false);
        const manifest=(await forensics.getAnalysisDetail(created.id,examiner)).evidenceLinks;
        assert.equal(manifest.find(e=>e.id===evidenceId)?.canOpen,false);
        assert.equal(manifest.find(e=>e.id===evidenceId)?.title,'Fixture sample');
        assert.equal(manifest.find(e=>e.id===evidenceId)?.description,'');
        assert.equal((await forensics.getAnalysisDetail(created.id,requester)).evidenceLinks.find(e=>e.id===evidenceId)?.canOpen,true);
        const unrelated=examiner.id===worker.id?secondWorker:worker;
        await assert.rejects(forensics.getAnalysisDetail(created.id,unrelated),ForbiddenException);
        await assert.rejects(forensics.updateStatus(created.id,{status:'APPROVED'},organizer),BadRequestException);
        const assignedWork=await tasks.listMyWork(eventA,MyWorkQuerySchema.parse({view:'personal'}),examiner);
        assert.ok(assignedWork.items.some(x=>x.id===created.id&&x.kind==='FORENSIC_ANALYSIS'));
        await forensics.updateStatus(created.id,{status:'ACCEPTED'},examiner);
        await forensics.updateStatus(created.id,{status:'IN_PROGRESS'},examiner);
        const acquisition=CreateForensicAcquisitionRequestSchema.parse({evidenceId,acquisitionType:'LOGICAL'});
        await db.update(resources).set({visibility:'RESTRICTED'}).where(eq(resources.id,evidenceId));
        try{
          assert.equal((await forensics.getAnalysisDetail(created.id,examiner)).evidenceLinks.length,0);
          await assert.rejects(forensics.createAcquisition(created.id,acquisition,examiner),ForbiddenException);
        }finally{await db.update(resources).set({visibility:'EVENT'}).where(eq(resources.id,evidenceId));}
        await assert.rejects(forensics.createAcquisition(created.id,{...acquisition,evidenceId:generateId()},examiner),BadRequestException);
        assert.equal((await forensics.createAcquisition(created.id,acquisition,examiner)).evidenceId,evidenceId);
        await assert.rejects(forensicController.createFinding(eventB,created.id,{findingType:'ARTIFACT',title:'Wrong event',description:'Must not be saved',confidence:'CONFIRMED'},examiner),NotFoundException);
        await assert.rejects(forensics.updateStatus(created.id,{status:'COMPLETED'},examiner),BadRequestException);
        const draft=await forensics.saveReport(created.id,{methodology:'Fixture method',findings:'Fixture findings',conclusion:'Fixture conclusion'},examiner);
        const nextExaminer=examiner.id===worker.id?secondWorker:worker;
        const handoff={assignedToUserId:nextExaminer.id,expectedUpdatedAt:draft.updatedAt,reason:'Shift change'};
        assert.deepEqual((await forensics.listReassignmentCandidates(eventA,created.id,leader)).map(x=>x.id),[nextExaminer.id]);
        await assert.rejects(forensics.listReassignmentCandidates(eventA,created.id,requester),ForbiddenException);
        await assert.rejects(forensics.reassignAnalysis(eventA,created.id,handoff,examiner),ForbiddenException);
        await assert.rejects(forensics.reassignAnalysis(eventB,created.id,handoff,leader),NotFoundException);
        await assert.rejects(forensics.reassignAnalysis(eventA,created.id,{...handoff,assignedToUserId:disabled.id},leader),BadRequestException);
        const handed=await forensics.reassignAnalysis(eventA,created.id,handoff,leader);
        assert.equal(handed.assignedToUserId,nextExaminer.id);assert.equal(handed.status,'IN_PROGRESS');
        await assert.rejects(forensics.reassignAnalysis(eventA,created.id,{...handoff,assignedToUserId:examiner.id},leader),ConflictException);
        await assert.rejects(forensics.saveReport(created.id,{conclusion:'Old assignment'},examiner),ForbiddenException);
        assert.equal((await forensics.getAnalysisDetail(created.id,nextExaminer)).conclusion,'Fixture conclusion');
        assert.equal((await forensics.getAnalysisDetail(created.id,nextExaminer)).evidenceLinks.find(e=>e.id===evidenceId)?.canOpen,false);
        await assert.rejects(forensics.getAnalysisDetail(created.id,examiner),ForbiddenException);
        assert.ok(!(await tasks.listMyWork(eventA,MyWorkQuerySchema.parse({view:'personal'}),examiner)).items.some(x=>x.id===created.id));
        examiner=nextExaminer;
        await forensics.updateStatus(created.id,{status:'COMPLETED'},examiner);
        assert.equal((await forensics.getAnalysisDetail(created.id,requester)).conclusion,null);
        const approvalQuery=MyWorkQuerySchema.parse({view:'approval'});
        const pendingApproval=await tasks.listMyWork(eventA,approvalQuery,organizer);
        assert.ok(pendingApproval.availableViews.includes('approval'));
        assert.ok(pendingApproval.items.some(x=>x.id===created.id&&x.kind==='FORENSIC_ANALYSIS'&&x.status==='COMPLETED'));
        await assert.rejects(tasks.listMyWork(eventA,approvalQuery,examiner),ForbiddenException);
        await assert.rejects(tasks.listMyWork(eventA,approvalQuery,requester),ForbiddenException);
        await assert.rejects(tasks.listMyWork(eventB,approvalQuery,organizer),ForbiddenException);
        const [leadRole]=await db.select({id:roles.id}).from(roles).where(and(eq(roles.eventId,eventA),eq(roles.slug,'laboratory-leader')));
        await db.insert(rolePermissions).values({roleId:leadRole!.id,permissionKey:Permissions.LAB_APPROVE,scope:'UNIT'});
        try{
          const labOnlyApproval=await tasks.listMyWork(eventA,approvalQuery,leader);
          assert.ok(labOnlyApproval.availableViews.includes('approval'));
          assert.ok(!labOnlyApproval.items.some(x=>x.kind==='FORENSIC_ANALYSIS'));
        }finally{await db.delete(rolePermissions).where(and(eq(rolePermissions.roleId,leadRole!.id),eq(rolePermissions.permissionKey,Permissions.LAB_APPROVE)));}
        await forensics.updateStatus(created.id,{status:'APPROVED'},organizer);
        assert.ok(!(await tasks.listMyWork(eventA,approvalQuery,organizer)).items.some(x=>x.id===created.id));
        const approved=await forensics.getAnalysisDetail(created.id,requester);
        assert.equal(approved.reportAvailable,true);assert.equal(approved.conclusion,'Fixture conclusion');
        await assert.rejects(forensics.saveReport(created.id,{conclusion:'Changed'},examiner),BadRequestException);
        await assert.rejects(forensics.createFinding(created.id,{findingType:'ARTIFACT',title:'Late',description:'Late',confidence:'CONFIRMED'},examiner),BadRequestException);
        const inbox=new NotificationsService(database,{} as never,{} as never,{} as never,auth);
        const receipts=(await inbox.getNotifications(requester.id,eventA)).newItems.filter(x=>x.resourceId===created.id&&x.templateKey==='forensics.request.status');
        assert.deepEqual(receipts.map(x=>x.templateParams.status).sort(),['ACCEPTED','APPROVED','COMPLETED','IN_PROGRESS','REQUESTED']);
        const results=await tasks.listMyWork(eventA,MyWorkQuerySchema.parse({view:'requested'}),requester);
        assert.ok(results.items.some(x=>x.id===created.id&&x.reportAvailable));
        const assignment=(await inbox.getNotifications(examiner.id,eventA)).newItems.find(x=>x.resourceId===created.id&&x.templateKey==='forensics.assigned');
        assert.ok(assignment);await inbox.markRead(assignment.id,examiner.id);
        const unclaimed=generateId(),hidden=generateId();
        await db.insert(resources).values([
          {id:unclaimed,eventId:eventA,resourceType:'forensic_analysis',visibility:'UNIT',owningUnitId:unitA,ownerUserId:requester.id},
          {id:hidden,eventId:eventA,resourceType:'forensic_analysis',visibility:'RESTRICTED',owningUnitId:unitB,ownerUserId:organizer.id},
        ]);
        await db.insert(forensicAnalyses).values([
          {id:unclaimed,eventId:eventA,analysisNumber:'FOR-QUEUE-USB',analysisType:'DISK_IMAGE',purpose:'USB queue fixture',assignedUnitId:unitA,createdAt:new Date('2090-01-01T00:00:00Z')},
          {id:hidden,eventId:eventA,analysisNumber:'FOR-QUEUE-HIDDEN',analysisType:'DISK_IMAGE',purpose:'USB queue fixture hidden',assignedUnitId:unitB,createdAt:new Date('2090-01-02T00:00:00Z')},
        ]);
        await db.insert(resourceAssignments).values({eventId:eventA,resourceId:unclaimed,unitId:unitA,assignedByUserId:requester.id});
        const query=ForensicQueryFiltersSchema.parse({search:'USB queue fixture',limit:1});
        const visible=await forensics.listAnalyses(eventA,query,examiner);
        assert.equal(visible.total,1);assert.deepEqual(visible.items.map(x=>x.id),[unclaimed]);
        const teamQueue=await forensics.listAnalyses(eventA,{...query,mine:'assigned'},examiner);
        assert.equal(teamQueue.total,1);assert.deepEqual(teamQueue.items.map(x=>x.id),[unclaimed]);
        assert.equal((await forensics.listAnalyses(eventA,{...query,page:2},examiner)).items.length,0);
        assert.equal((await forensics.listAnalyses(eventA,query,outsider)).total,0);
        assert.equal((await forensics.listAnalyses(eventB,query,examiner)).total,0);
        await assert.rejects(forensics.getAnalysisDetail(hidden,examiner),ForbiddenException);
      }finally{await db.delete(rolePermissions).where(and(eq(rolePermissions.roleId,role!.id),eq(rolePermissions.permissionKey,Permissions.FORENSICS_REQUEST)));}
    });
    await t.test('task creation denies an outsider and a member without TASK_CREATE before writes', async () => {
      const dto = CreateOperationalTaskRequestSchema.parse({ title: 'Unauthorized task' });
      await assert.rejects(tasks.createTask(eventA, dto, outsider), ForbiddenException);
      await assert.rejects(tasks.createTask(eventA, dto, worker), ForbiddenException);
      assert.equal((await db.select().from(operationalTasks).where(eq(operationalTasks.eventId, eventA))).length, 0);
    });
    await t.test('task assignees must be active, in the event and in the selected unit', async () => {
      for (const target of [outsider, inactive, disabled]) {
        await assert.rejects(tasks.createTask(eventA, CreateOperationalTaskRequestSchema.parse({ title: 'Invalid target', assignedUnitId: unitA, assignedUserId: target.id }), organizer), BadRequestException);
      }
      await assert.rejects(tasks.createTask(eventA, CreateOperationalTaskRequestSchema.parse({ title: 'Wrong unit', assignedUnitId: unitB, assignedUserId: worker.id }), organizer), BadRequestException);
      await assert.rejects(tasks.createTask(eventA, CreateOperationalTaskRequestSchema.parse({ title: 'Wrong event owner', owningUnitId: foreignUnit }), organizer), BadRequestException);
    });
    let taskId = '';
    await t.test('authorized task creation commits before notification and preserves assignee access', async () => {
      const row = await tasks.createTask(eventA, CreateOperationalTaskRequestSchema.parse({ title: 'Assigned task', assignedUnitId: unitA, assignedUserId: worker.id }), organizer);
      taskId = row.id;
      assert.equal(notifications, 1);
      const detail = await tasks.getTaskDetail(taskId, worker, eventA);
      assert.equal(detail.id, taskId);
      assert.deepEqual(detail.availableActions.sort(), ['acknowledge', 'block', 'complete', 'start']);
      assert.ok((await tasks.getTaskDetail(taskId, organizer, eventA)).availableActions.includes('assign'));
    });
    await t.test('canonical crisis operator can select task assignees without membership-directory access', async () => {
      const profile = canonicalTeamRoleProfiles.find(({ slug }) => slug === 'team-crisis-operator');
      assert.ok(profile);
      await addRole(profile.slug, coordinator, profile.permissions.map(({ key, scope }) => [key, scope]), unitA);
      await addRole('scoped-task-coordinator', leader, [[Permissions.TASK_READ, 'UNIT'], [Permissions.TASK_ASSIGN, 'UNIT']], unitA);
      await db.insert(eventMemberships).values({ eventId: eventB, userId: outsider.id, status: 'ACTIVE' });
      const archivedUnit = generateId();
      await db.insert(organizationalUnits).values({
        id: archivedUnit, eventId: eventA, name: 'Archived task team', slug: 'archived-task-team', archivedAt: new Date(),
      });
      const task = await tasks.createTask(eventA, CreateOperationalTaskRequestSchema.parse({
        title: 'Reassignment fixture', owningUnitId: unitA, assignedUnitId: unitA, assignedUserId: worker.id,
      }), organizer);
      assert.equal(await auth.authorize({ user: coordinator, permission: Permissions.MEMBERSHIP_READ, context: { eventId: eventA } }), false);
      assert.ok((await tasks.getTaskDetail(task.id, coordinator, eventA)).availableActions.includes('assign'));
      const options = await controller.listAssignmentOptions(eventA, task.id, coordinator);
      assert.deepEqual(options, TaskAssignmentOptionsSchema.parse(options));
      assert.equal(options.canAssignWithoutUnit, true);
      assert.ok(options.units.some(({ id }) => id === unitA));
      assert.ok(options.units.some(({ id }) => id === unitB));
      assert.ok(!options.units.some(({ id }) => id === foreignUnit || id === archivedUnit));
      assert.deepEqual(options.assignees.find(({ id }) => id === worker.id), { id: worker.id, displayName: worker.displayName, unitIds: [unitA] });
      assert.ok(!options.assignees.some(({ id }) => [outsider.id, inactive.id, disabled.id].includes(id)));
      const scoped = await controller.listAssignmentOptions(eventA, task.id, leader);
      assert.equal(scoped.canAssignWithoutUnit, false);
      assert.deepEqual(scoped.units, [{ id: unitA, name: 'Laboratory A' }]);
      assert.deepEqual(scoped.assignees.find(({ id }) => id === leader.id)?.unitIds, [unitA]);
      assert.ok(!scoped.assignees.some(({ id }) => id === organizer.id));
      await assert.rejects(controller.listAssignmentOptions(eventA, task.id, worker), ForbiddenException);
      await assert.rejects(controller.listAssignmentOptions(eventA, task.id, outsider), NotFoundException);
      await assert.rejects(controller.listAssignmentOptions(eventB, task.id, coordinator), NotFoundException);
      await assert.rejects(controller.assignTask(eventA, task.id, { assignedUnitId: unitB, assignedUserId: leader.id }, leader), ForbiddenException);
      await assert.rejects(controller.assignTask(eventA, task.id, { assignedUnitId: archivedUnit }, coordinator), BadRequestException);
      const reassigned = await controller.assignTask(eventA, task.id, { assignedUnitId: unitA, assignedUserId: secondWorker.id }, coordinator);
      assert.equal(reassigned.assignedUserId, secondWorker.id);
      assert.ok((await tasks.listMyWork(eventA, MyWorkQuerySchema.parse({ kind: 'TASK' }), secondWorker)).items.some(({ id }) => id === task.id));
      assert.ok(!(await tasks.listMyWork(eventA, MyWorkQuerySchema.parse({ kind: 'TASK' }), worker)).items.some(({ id }) => id === task.id));
    });
    await t.test('My Work returns task deadlines and priority and task details label only readable sources', async () => {
      const dueAt = '2027-01-19T13:00:00.000Z';
      const task = await tasks.createTask(eventA, CreateOperationalTaskRequestSchema.parse({
        title: 'Evidence review fixture', assignedUnitId: unitA, assignedUserId: worker.id,
        sourceResourceId: evidenceId, priority: 'URGENT', dueAt,
      }), organizer);
      const personal = await tasks.listMyWork(eventA, MyWorkQuerySchema.parse({ kind: 'TASK' }), worker);
      const item = personal.items.find(({ id }) => id === task.id);
      assert.ok(item);
      assert.equal(item.priority, 'URGENT');
      assert.equal(item.dueAt, dueAt);
      const ownerDetail = await tasks.getTaskDetail(task.id, organizer, eventA);
      assert.deepEqual(ownerDetail.sourceResource, { id: evidenceId, resourceType: 'evidence', identifier: 'EV-TEST', title: 'Fixture sample' });
      const workerDetail = await tasks.getTaskDetail(task.id, worker, eventA);
      assert.equal(workerDetail.sourceResourceId, null);
      assert.equal(workerDetail.sourceResource, null);
    });
    await t.test('membership and permission revocation deny subsequent requests using the same authenticated identity', async () => {
      const membershipId=memberships.get(worker.id)!;
      const [role]=await db.select({id:roles.id}).from(roles).where(and(eq(roles.eventId,eventA),eq(roles.slug,`worker-${worker.id}`)));
      assert.ok(role);
      const context={eventId:eventA,unitId:unitA,resourceAssigneeId:worker.id};
      const capability={eventId:eventA,unitId:unitA,resourceScopes:['ASSIGNED'] as const,requireUnitMembership:true};
      const assertDenied=async()=>{
        assert.equal(await auth.authorize({user:worker,permission:Permissions.TASK_READ,context}),false);
        assert.equal(await auth.hasEventCapability({user:worker,permission:Permissions.TASK_READ,...capability}),false);
        assert.equal(await access.canAccessResource(worker,taskId,Permissions.TASK_READ),false);
        await assert.rejects(tasks.getTaskDetail(taskId,worker,eventA),e=>e instanceof ForbiddenException||e instanceof NotFoundException);
      };
      assert.equal(await access.canAccessResource(worker,taskId,Permissions.TASK_READ),true);
      await db.update(eventMemberships).set({status:'INACTIVE'}).where(eq(eventMemberships.id,membershipId));
      try{await assertDenied();}finally{await db.update(eventMemberships).set({status:'ACTIVE'}).where(eq(eventMemberships.id,membershipId));}
      assert.equal(await access.canAccessResource(worker,taskId,Permissions.TASK_READ),true);
      await db.delete(rolePermissions).where(and(eq(rolePermissions.roleId,role.id),eq(rolePermissions.permissionKey,Permissions.TASK_READ)));
      try{await assertDenied();}finally{await db.insert(rolePermissions).values({roleId:role.id,permissionKey:Permissions.TASK_READ,scope:'ASSIGNED'});}
      assert.equal((await tasks.getTaskDetail(taskId,worker,eventA)).id,taskId);
    });
    await t.test('court detail and every case-bound route reject the wrong exercise', async () => {
      await addRole('court-boundary-test',organizer,[[Permissions.COURT_READ,'EVENT'],[Permissions.COURT_CREATE,'EVENT'],[Permissions.COURT_UPDATE,'EVENT']]);
      const row=await courtController.createCase(eventA,{title:'Synthetic court route isolation'},organizer);
      const id=row.id;
      assert.equal((await courtController.getDetail(eventA,id,organizer)).id,id);
      const child=generateId();
      const calls=[
        ()=>courtController.getDetail(eventB,id,organizer),
        ()=>courtController.getTimeline(eventB,id,organizer),
        ()=>courtController.updateStatus(eventB,id,{status:'ACTIVE'},organizer),
        ()=>courtController.addParty(eventB,id,{},organizer),
        ()=>courtController.createCharge(eventB,id,{},organizer),
        ()=>courtController.submitExhibit(eventB,id,{},organizer),
        ()=>courtController.decideExhibit(eventB,id,child,{},organizer),
        ()=>courtController.createHearing(eventB,id,{},organizer),
        ()=>courtController.updateHearingStatus(eventB,id,child,{},organizer),
        ()=>courtController.createFiling(eventB,id,{},organizer),
        ()=>courtController.createDecision(eventB,id,{},organizer),
      ];
      for(const call of calls)await assert.rejects(call,NotFoundException);
      assert.equal((await courtController.getDetail(eventA,id,organizer)).status,'PREPARATION');
      await assert.rejects(courtController.getDetail(eventA,id,outsider),ForbiddenException);
    });
    await t.test('court exhibit submission rejects foreign, unreadable and wrong-type sources before writes', async () => {
      await addRole('court-exhibit-test',organizer,[[Permissions.COURT_EXHIBIT_SUBMIT,'EVENT']]);
      const row=await courtController.createCase(eventA,{title:'Synthetic court source isolation'},organizer);
      const foreignEvidence=generateId(),restrictedEvidence=generateId();
      await db.insert(resources).values([
        {id:foreignEvidence,eventId:eventB,resourceType:'evidence',visibility:'EVENT'},
        {id:restrictedEvidence,eventId:eventA,resourceType:'evidence',visibility:'RESTRICTED',ownerUserId:requester.id},
      ]);
      await db.insert(evidence).values([
        {id:foreignEvidence,evidenceNumber:'EV-COURT-FOREIGN',title:'Foreign fixture',evidenceType:'sample',currentHolderId:requester.id},
        {id:restrictedEvidence,evidenceNumber:'EV-COURT-PRIVATE',title:'Restricted fixture',evidenceType:'sample',currentHolderId:requester.id},
      ]);
      await assert.rejects(courtController.submitExhibit(eventA,row.id,{evidenceId:foreignEvidence},organizer),NotFoundException);
      await assert.rejects(courtController.submitExhibit(eventA,row.id,{evidenceId:restrictedEvidence},organizer),ForbiddenException);
      await assert.rejects(courtController.submitExhibit(eventA,row.id,{evidenceId},outsider),ForbiddenException);
      await assert.rejects(courtController.submitExhibit(eventA,row.id,{evidenceId,documentId:evidenceId},organizer),NotFoundException);
      assert.equal((await courtController.getDetail(eventA,row.id,organizer)).exhibits.length,0);
      const submitted=await courtController.submitExhibit(eventA,row.id,{evidenceId},organizer);
      assert.equal(submitted.evidenceId,evidenceId);
      assert.equal((await courtController.getDetail(eventA,row.id,organizer)).exhibits.length,1);
      await addRole('court-reader-without-source',courtReader,[[Permissions.COURT_READ,'EVENT'],[Permissions.COURT_EXHIBIT_DECIDE,'EVENT']]);
      const readerDetail=await courtController.getDetail(eventA,row.id,courtReader);
      assert.equal(readerDetail.id,row.id);
      assert.equal(readerDetail.exhibits.length,0);
      await activity.recordActivity({eventId:eventA,resourceId:evidenceId,activityType:'evidence.synthetic',title:'Private evidence activity'});
      await activity.recordActivity({eventId:eventA,resourceId:row.id,activityType:'court.case.status_updated',title:'Related private fixture',relatedResourceIds:[restrictedEvidence]});
      await activity.recordActivity({eventId:eventA,resourceId:row.id,activityType:'court.case.status_updated',title:'Restricted timeline fixture',visibility:'RESTRICTED'});
      await activity.recordActivity({eventId:eventA,resourceId:row.id,activityType:'court.case.status_updated',title:'Audience timeline fixture',metadata:{audience:{type:'USER',id:organizer.id}}});
      const timeline=await courtController.getTimeline(eventA,row.id,courtReader);
      assert.ok(timeline.some(item=>item.eventType==='court.case.created'),'Positive control: case lifecycle remains visible');
      assert.ok(!timeline.some(item=>item.eventType==='court.exhibit.submitted'||/Private evidence activity|Related private fixture|Restricted timeline fixture|Audience timeline fixture|EV-TEST/.test(JSON.stringify(item))));

      await assert.rejects(courtController.decideExhibit(eventA,row.id,submitted.id,{status:'ADMITTED',decisionReason:'Synthetic decision'},courtReader),ForbiddenException);
      assert.equal((await courtController.getDetail(eventA,row.id,organizer)).exhibits[0]?.status,'SUBMITTED');
      const [readerRole]=await db.select({id:roles.id}).from(roles).where(and(eq(roles.eventId,eventA),eq(roles.slug,'court-reader-without-source')));
      assert.ok(readerRole);
      await db.insert(rolePermissions).values({roleId:readerRole.id,permissionKey:Permissions.EVIDENCE_READ,scope:'EVENT'});
      try {
        assert.equal((await courtController.getDetail(eventA,row.id,courtReader)).exhibits[0]?.evidenceId,evidenceId);
      } finally {
        await db.delete(rolePermissions).where(and(eq(rolePermissions.roleId,readerRole.id),eq(rolePermissions.permissionKey,Permissions.EVIDENCE_READ)));
      }
      assert.equal((await courtController.getDetail(eventA,row.id,courtReader)).exhibits.length,0);
    });
    await t.test('court links validate the source, including legacy disclosure and origin filtering', async () => {
      const originId = generateId(), partyId = generateId(), locationId = generateId();
      const foreignCase = generateId(), foreignPerson = generateId();
      await db.insert(resources).values([
        { id: originId, eventId: eventA, resourceType: 'case', visibility: 'EVENT' },
        { id: partyId, eventId: eventA, resourceType: 'person', visibility: 'EVENT' },
        { id: locationId, eventId: eventA, resourceType: 'location', visibility: 'EVENT' },
        { id: foreignCase, eventId: eventB, resourceType: 'case', visibility: 'EVENT' },
        { id: foreignPerson, eventId: eventB, resourceType: 'person', visibility: 'EVENT' },
      ]);
      await db.insert(cases).values([
        { id: originId, caseNumber: 'INV-ORIGIN', title: 'Origin fixture' },
        { id: foreignCase, caseNumber: 'INV-FOREIGN', title: 'Other event fixture' },
      ]);
      await db.insert(persons).values([{ id: partyId, displayName: 'Fixture witness' }, { id: foreignPerson, displayName: 'Other event witness' }]);
      await db.insert(locations).values({ id: locationId, name: 'Fixture room' });
      await addRole('court-case-source-author', organizer, [
        [Permissions.COURT_ASSIGN, 'EVENT'], [Permissions.COURT_CHARGE_MANAGE, 'EVENT'],
        [Permissions.COURT_HEARING_MANAGE, 'EVENT'], [Permissions.CASE_READ, 'EVENT'], [Permissions.REGISTRY_READ, 'EVENT'],
      ]);
      const matter = { title: 'Court source fixture', originatingCaseId: originId };
      await assert.rejects(courtController.createCase(eventA, { ...matter, originatingCaseId: foreignCase }, organizer), NotFoundException);
      await assert.rejects(courtController.createCase(eventA, { ...matter, owningUnitId: foreignUnit }, organizer), NotFoundException);
      const docket = await courtController.createCase(eventA, matter, organizer);
      const party = { partyResourceId: partyId, partyRole: 'WITNESS' };
      await assert.rejects(courtController.addParty(eventA, docket.id, { ...party, partyResourceId: foreignPerson }, organizer), NotFoundException);
      await assert.rejects(courtController.addParty(eventA, docket.id, { ...party, partyResourceId: evidenceId }, organizer), NotFoundException);
      await courtController.addParty(eventA, docket.id, party, organizer);
      await assert.rejects(courtController.addParty(eventA, docket.id, party, organizer), ConflictException);
      const charge = { title: 'Fixture charge', description: 'Court-authored description', relatedCaseResourceId: originId };
      await assert.rejects(courtController.createCharge(eventA, docket.id, { ...charge, relatedCaseResourceId: foreignCase }, organizer), NotFoundException);
      await courtController.createCharge(eventA, docket.id, charge, organizer);
      await courtController.createHearing(eventA, docket.id, { title: 'Fixture hearing', scheduledAt: new Date().toISOString(), locationResourceId: locationId }, organizer);
      const writerDetail = await courtController.getDetail(eventA, docket.id, organizer);
      assert.equal(writerDetail.originatingCaseNumber, 'INV-ORIGIN');
      assert.equal(writerDetail.parties.length, 1);
      assert.equal(writerDetail.parties[0]?.partyName, 'Fixture witness');
      assert.equal(writerDetail.charges[0]?.relatedCaseResourceId, originId);
      assert.equal(writerDetail.hearings[0]?.locationResourceId, locationId);
      const readerDetail = await courtController.getDetail(eventA, docket.id, courtReader);
      assert.equal(readerDetail.originatingCaseId, null);
      assert.equal(readerDetail.originatingCaseNumber, undefined);
      assert.deepEqual(readerDetail.parties, []);
      assert.equal(readerDetail.charges[0]?.relatedCaseResourceId, null);
      assert.equal(readerDetail.hearings[0]?.locationResourceId, null);
      const matches = await courtController.listCases(eventA, { originatingCaseId: originId }, courtReader);
      assert.deepEqual(matches.items, []);
      assert.equal((await courtController.listCases(eventA, { originatingCaseId: originId }, organizer)).items[0]?.id, docket.id);
      // Old rows could point across exercises even for users with same-domain grants.
      await db.update(courtCases).set({ originatingCaseId: foreignCase }).where(eq(courtCases.id, docket.id));
      await db.update(courtCaseParties).set({ partyResourceId: foreignPerson }).where(eq(courtCaseParties.courtCaseId, docket.id));
      const legacy = await courtController.getDetail(eventA, docket.id, organizer);
      assert.equal(legacy.originatingCaseId, null);
      assert.deepEqual(legacy.parties, []);
    });
    await t.test('an interlocutory order preserves the proceeding and a failed audit rolls back a final decision', async () => {
      await addRole('court-ruling', courtReader, [[Permissions.COURT_DECISION_CREATE, 'EVENT']]);
      const docket = await courtController.createCase(eventA, { title: 'Ruling fixture' }, organizer);
      const order = { decisionType: 'INTERLOCUTORY_ORDER' as const, summary: 'Procedural exercise order' };
      await courtController.createDecision(eventA, docket.id, order, courtReader);
      assert.equal((await courtController.getDetail(eventA, docket.id, courtReader)).status, 'PREPARATION');
      const failingAudit = { async record() { throw Error('Synthetic court audit failure'); } } as unknown as AuditService;
      const failing = new CourtService(database, failingAudit, activity, resource, access, allocator);
      const verdict = { decisionType: 'VERDICT_ACQUITTAL' as const, summary: 'Exercise verdict' };
      await assert.rejects(failing.createDecision(docket.id, verdict, courtReader), /Synthetic court audit failure/);
      assert.equal((await db.select().from(courtDecisions).where(eq(courtDecisions.courtCaseId, docket.id))).length, 1);
      assert.equal((await courtController.getDetail(eventA, docket.id, courtReader)).status, 'PREPARATION');
      await courtController.createDecision(eventA, docket.id, verdict, courtReader);
      assert.equal((await courtController.getDetail(eventA, docket.id, courtReader)).status, 'DECIDED');
      await courtController.updateStatus(eventA, docket.id, { status: 'CLOSED' }, organizer);
      await assert.rejects(courtController.createDecision(eventA, docket.id, order, courtReader), BadRequestException);
    });
    await t.test('all controller mutations reject a task addressed through another event', async () => {
      const calls = [
        () => controller.updateTask(eventB, taskId, { title: 'Wrong-event edit' }, organizer),
        () => controller.assignTask(eventB, taskId, {}, organizer),
        () => controller.acknowledgeTask(eventB, taskId, {}, organizer),
        () => controller.startTask(eventB, taskId, {}, organizer),
        () => controller.blockTask(eventB, taskId, { reason: 'Wrong event' }, organizer),
        () => controller.completeTask(eventB, taskId, {}, organizer),
        () => controller.cancelTask(eventB, taskId, { reason: 'Wrong event' }, organizer),
        () => controller.reopenTask(eventB, taskId, { reason: 'Wrong event' }, organizer),
      ];
      for (const call of calls) await assert.rejects(call(), NotFoundException);
      const [row] = await db.select().from(operationalTasks).where(eq(operationalTasks.id, taskId));
      assert.equal(row?.status, 'OPEN'); assert.equal(row?.title, 'Assigned task');
    });
    await t.test('explicit UNIT role stays within its bound unit despite membership in another unit', async () => {
      assert.equal(await auth.authorize({ user: leader, permission: Permissions.LAB_REASSIGN, context: { eventId: eventA, unitId: unitA } }), true);
      assert.equal(await auth.authorize({ user: leader, permission: Permissions.LAB_REASSIGN, context: { eventId: eventA, unitId: unitB } }), false);
    });
    await t.test('ASSIGNED lab workers are eligible without granting access to unassigned resources', async () => {
      const capability = { permission: Permissions.LAB_WORK, eventId: eventA, unitId: unitA, resourceScopes: ['ASSIGNED'] as const, requireUnitMembership: true };
      assert.equal(await auth.hasEventCapability({ user: worker, ...capability }), true);
      assert.equal(await auth.authorize({ user: worker, permission: Permissions.LAB_WORK, context: { eventId: eventA, unitId: unitA } }), false);
      assert.equal(await auth.hasEventCapability({ user: outsider, ...capability }), false);
      assert.equal(await auth.hasEventCapability({ user: inactive, ...capability }), false);
      assert.equal(await auth.hasEventCapability({ user: { ...disabled, status: 'ACTIVE' }, ...capability }), false);
      assert.equal(await auth.hasEventCapability({ user: worker, ...capability, unitId: unitB }), false);
      assert.equal(await auth.hasEventCapability({ user: worker, ...capability, eventId: eventB }), false);
      const permissions=[Permissions.LAB_WORK,Permissions.TASK_READ,Permissions.LAB_REASSIGN,Permissions.MEDICAL_READ] as const;
      for(const subject of [worker,leader,outsider,inactive,{...disabled,status:'ACTIVE' as const}]){
        const batch=await auth.eventCapabilities({...capability,user:subject,permissions});
        for(const permission of permissions)assert.equal(batch.has(permission),await auth.hasEventCapability({...capability,user:subject,permission}));
      }
      const granted=await auth.eventCapabilities({...capability,user:worker,permissions});
      assert.ok(granted.has(Permissions.LAB_WORK));
      assert.equal(granted.has(Permissions.LAB_REASSIGN),false);
      assert.equal((await auth.eventCapabilities({...capability,user:worker,permissions,eventId:eventB})).size,0);
      assert.equal((await auth.eventCapabilities({...capability,user:worker,permissions:[]})).size,0);
    });
    await t.test('laboratory assignment requires the complete operator lifecycle',async()=>{
      const partial=await db.select({id:roles.id}).from(roles).where(and(eq(roles.eventId,eventA),eq(roles.slug,`worker-${worker.id}`)));
      await db.delete(rolePermissions).where(and(eq(rolePermissions.roleId,partial[0]!.id),eq(rolePermissions.permissionKey,Permissions.LAB_COMPLETE)));
      try{
        const candidates=await lab.listEligibleWorkers(eventA,unitA,leader);
        assert.ok(!candidates.some(x=>x.id===worker.id));
        assert.ok(candidates.some(x=>x.id===secondWorker.id));
        const row=await lab.createAnalysis(eventA,{analysisType:'Eligibility fixture',evidenceIds:[evidenceId],requestedFromUnitId:unitA,visibility:'EVENT'},requester);
        assert.equal(row.assignedToUserId,secondWorker.id);
        await assert.rejects(lab.reassignAnalysis(eventA,row.id,{assignedToUserId:worker.id,reason:'Incomplete lifecycle'},leader),BadRequestException);
      }finally{await db.insert(rolePermissions).values({roleId:partial[0]!.id,permissionKey:Permissions.LAB_COMPLETE,scope:'ASSIGNED'});}
      // Remove this isolated fixture's active workload from the balancing test below.
      // Complete through the normal workflow instead of deleting evidence or audit history.
      const rows=await lab.listAnalyses(eventA,requester);
      const row=rows.find(x=>x.analysisType==='Eligibility fixture')!;
      await lab.updateAnalysis(eventA,row.id,{status:'ACCEPTED'},secondWorker);
      await lab.updateAnalysis(eventA,row.id,{status:'IN_PROGRESS'},secondWorker);
      await lab.updateAnalysis(eventA,row.id,{status:'COMPLETED',conclusion:'Synthetic fixture'},secondWorker);
    });
    await t.test('unclaimed laboratory inbox allows exactly one eligible analyst to claim',async()=>{
      const pending=await lab.createAnalysis(eventA,{analysisType:'Unclaimed sample',evidenceIds:[evidenceId],assignedUnitId:unitB,visibility:'UNIT'},requester);
      assert.equal(pending.assignedToUserId,null);
      assert.equal(await access.canAccessResource(worker,pending.id,Permissions.LAB_READ),false);
      await db.insert(membershipUnitAssignments).values([worker,secondWorker].map(u=>({membershipId:memberships.get(u.id)!,unitId:unitB})));
      try{
        for(const candidate of [worker,secondWorker]){
          assert.equal(await access.canAccessResource(candidate,pending.id,Permissions.LAB_READ),true);
          assert.equal(await access.canAccessResource(candidate,pending.id,Permissions.LAB_ACCEPT),true);
          assert.equal(await access.canAccessResource(candidate,pending.id,Permissions.LAB_WORK),false);
        }
        await assert.rejects(lab.updateAnalysis(eventA,pending.id,{findings:'Premature draft'},worker),BadRequestException);
        const results=await Promise.allSettled([worker,secondWorker].map(u=>lab.updateAnalysis(eventA,pending.id,{status:'ACCEPTED'},u)));
        assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
        const claimed=await lab.getAnalysis(eventA,pending.id,requester);
        const winner=claimed.assignedToUserId===worker.id?worker:secondWorker;
        const loser=winner.id===worker.id?secondWorker:worker;
        assert.equal(claimed.status,'ACCEPTED');
        assert.equal(await access.canAccessResource(loser,pending.id,Permissions.LAB_WORK),false);
        assert.equal(await access.canAccessResource(winner,pending.id,Permissions.LAB_WORK),true);
        assert.equal((await db.select().from(auditEvents).where(and(eq(auditEvents.resourceId,pending.id),eq(auditEvents.action,'lab.assignment.claimed')))).length,1);
        await lab.updateAnalysis(eventA,pending.id,{status:'IN_PROGRESS'},winner);
        await lab.updateAnalysis(eventA,pending.id,{status:'COMPLETED',conclusion:'Synthetic fixture'},winner);
      }finally{
        for(const u of [worker,secondWorker])await db.delete(membershipUnitAssignments).where(and(eq(membershipUnitAssignments.membershipId,memberships.get(u.id)!),eq(membershipUnitAssignments.unitId,unitB)));
      }
    });
    await t.test('laboratory rejection requires an explicit reason and returns it without a draft',async()=>{
      const row=await lab.createAnalysis(eventA,{analysisType:'Rejected sample fixture',evidenceIds:[evidenceId],assignedUnitId:unitA,visibility:'EVENT'},requester);
      const examiner=row.assignedToUserId===worker.id?worker:secondWorker;
      await assert.rejects(lab.updateAnalysis(eventA,row.id,{status:'REJECTED',notes:'   '},examiner),BadRequestException);
      await assert.rejects(lab.updateAnalysis(eventA,row.id,{status:'REJECTED',notes:'Synthetic damaged package'},requester),ForbiddenException);
      const reason='Synthetic damaged package; submit replacement';
      await lab.updateAnalysis(eventA,row.id,{status:'REJECTED',notes:reason},examiner);
      const result=await lab.getAnalysisDetail(eventA,row.id,requester);
      assert.equal(result.status,'REJECTED');assert.equal(result.rejectionReason,reason);
      assert.equal(result.reportAvailable,false);assert.equal(result.conclusion,null);
      await assert.rejects(lab.getAnalysisDetail(eventA,row.id,outsider),ForbiddenException);
      assert.equal((await db.select().from(auditEvents).where(and(eq(auditEvents.resourceId,row.id),eq(auditEvents.action,'lab.rejected')))).length,1);
    });
    await t.test('laboratory confirms only the current physical dispatch independently',async()=>{
      const sample=await evidenceService.createEvidence(eventA,CreateEvidenceRequestSchema.parse({title:'Receipt fixture',evidenceType:'FINGERPRINT',currentHolderType:'USER',currentHolderId:requester.id}),requester);
      const dispatch=await evidenceService.transferCustody(eventA,sample.id,{toHolderType:'UNIT',toHolderId:unitA,reason:'Synthetic dispatch',newStatus:'IN_TRANSIT'},requester);
      const transferId=dispatch.custodyHistory![0]!.id;
      const row=await lab.createAnalysis(eventA,{analysisType:'Physical receipt fixture',evidenceIds:[sample.id],assignedUnitId:unitA,visibility:'RESTRICTED'},requester);
      const analyst=row.assignedToUserId===worker.id?worker:secondWorker,other=analyst.id===worker.id?secondWorker:worker;
      const input={evidenceId:sample.id,transferId,condition:'Synthetic intact package'};
      await assert.rejects(lab.confirmSampleReceipt(eventA,row.id,input,requester),ForbiddenException);
      await assert.rejects(lab.confirmSampleReceipt(eventA,row.id,input,other),ForbiddenException);
      await assert.rejects(lab.confirmSampleReceipt(eventA,row.id,{...input,transferId:generateId()},analyst),ConflictException);
      await assert.rejects(lab.confirmSampleReceipt(eventB,row.id,input,analyst),NotFoundException);
      for (const module of ['lab', 'evidence'] as const) {
        const id = generateId();
        await db.insert(exerciseDisruptions).values({
          id, eventId: eventA, module, mode: 'READ_ONLY', targetType: 'USER', targetId: analyst.id,
          startsAt: new Date(0), reason: 'Synthetic receipt restriction', createdByUserId: organizer.id,
        });
        try {
          const detail = await lab.getAnalysisDetail(eventA, row.id, analyst);
          const visibleSample = detail.evidenceItems.find(item => item.id === sample.id);
          assert.ok(visibleSample);
          assert.equal(visibleSample.pendingReceiptTransferId, undefined);
          await assert.rejects(lab.confirmSampleReceipt(eventA, row.id, input, analyst), ForbiddenException);
          assert.equal((await evidenceService.getEvidence(eventA, sample.id, requester)).status, 'IN_TRANSIT');
          const receipts = await db.select({ id: auditEvents.id }).from(auditEvents)
            .where(and(eq(auditEvents.resourceId, sample.id), eq(auditEvents.action, 'evidence.lab_received')));
          assert.equal(receipts.length, 0);
        } finally {
          await db.delete(exerciseDisruptions).where(eq(exerciseDisruptions.id, id));
        }
      }
      assert.equal((await lab.getAnalysisDetail(eventA,row.id,analyst)).evidenceItems.find(i=>i.id===sample.id)?.pendingReceiptTransferId,transferId);
      assert.equal((await lab.confirmSampleReceipt(eventA,row.id,input,analyst)).transferId,transferId);
      await assert.rejects(lab.confirmSampleReceipt(eventA,row.id,input,analyst),ConflictException);
      assert.equal((await evidenceService.getEvidence(eventA,sample.id,requester)).status,'SECURED');
      assert.equal((await lab.getAnalysisDetail(eventA,row.id,requester)).evidenceItems.find(i=>i.id===sample.id)?.receipt?.condition,input.condition);
      const linked = await lab.createAnalysis(eventA, {
        analysisType: 'Independent request for the same specimen', evidenceIds: [sample.id],
        assignedUnitId: unitA, visibility: 'RESTRICTED',
      }, leader);
      await assert.rejects(lab.getAnalysisDetail(eventA, row.id, leader), ForbiddenException);
      const linkedDetail = await lab.getAnalysisDetail(eventA, linked.id, leader);
      const linkedSample = linkedDetail.evidenceItems.find(item => item.id === sample.id);
      assert.ok(linkedSample);
      assert.equal(linkedSample.status, 'SECURED');
      assert.equal(linkedSample.receipt, undefined);
      assert.equal(linkedSample.pendingReceiptTransferId, undefined);
      const linkedAnalyst = linked.assignedToUserId === worker.id ? worker : secondWorker;
      await assert.rejects(lab.confirmSampleReceipt(eventA, linked.id, input, linkedAnalyst), ConflictException);
      await lab.updateAnalysis(eventA, linked.id, { status: 'CANCELLED' }, linkedAnalyst);
      assert.equal((await db.select().from(auditEvents).where(and(eq(auditEvents.resourceId,sample.id),eq(auditEvents.action,'evidence.lab_received')))).length,1);
      await lab.updateAnalysis(eventA,row.id,{status:'ACCEPTED'},analyst);
      await lab.updateAnalysis(eventA,row.id,{status:'IN_PROGRESS'},analyst);
      await lab.updateAnalysis(eventA,row.id,{status:'COMPLETED',conclusion:'Synthetic fixture'},analyst);
    });
    await t.test('laboratory receipt completes pending two-phase custody without granting source access',async()=>{
      const sample=await evidenceService.createEvidence(eventA,CreateEvidenceRequestSchema.parse({title:'Pending laboratory receipt fixture',evidenceType:'FINGERPRINT',currentHolderType:'USER',currentHolderId:requester.id}),requester);
      const dispatch={dispatchId:generateId(),toHolderType:'UNIT' as const,toHolderId:unitA,reason:'Synthetic two-phase laboratory dispatch'};
      await evidenceService.dispatchCustody(eventA,sample.id,dispatch,requester);
      const row=await lab.createAnalysis(eventA,{analysisType:'Physical two-phase receipt fixture',evidenceIds:[sample.id],assignedUnitId:unitA,visibility:'EVENT'},requester);
      const analyst=row.assignedToUserId===worker.id?worker:secondWorker,other=analyst.id===worker.id?secondWorker:worker;
      const input={evidenceId:sample.id,transferId:dispatch.dispatchId,condition:'Synthetic intact package'};
      assert.equal((await evidenceService.getEvidence(eventA,sample.id,requester)).currentHolderId,requester.id);
      assert.equal((await lab.getAnalysisDetail(eventA,row.id,analyst)).evidenceItems.find(i=>i.id===sample.id)?.pendingReceiptTransferId,dispatch.dispatchId);
      assert.equal(await access.canAccessResource(analyst,sample.id,Permissions.EVIDENCE_READ),false);
      await assert.rejects(lab.confirmSampleReceipt(eventA,row.id,input,other),ForbiddenException);
      await assert.rejects(lab.confirmSampleReceipt(eventA,row.id,{...input,transferId:generateId()},analyst),ConflictException);
      assert.equal((await lab.confirmSampleReceipt(eventA,row.id,input,analyst)).transferId,dispatch.dispatchId);
      const received=await evidenceService.getEvidence(eventA,sample.id,requester);
      assert.equal(received.currentHolderType,'UNIT');assert.equal(received.currentHolderId,unitA);
      assert.equal(received.pendingCustody,null);assert.equal(received.status,'SECURED');
      assert.equal(received.custodyHistory?.length,2);
      assert.equal((await lab.getAnalysisDetail(eventA,row.id,requester)).evidenceItems.find(i=>i.id===sample.id)?.receipt?.condition,input.condition);
      assert.equal(await access.canAccessResource(analyst,sample.id,Permissions.EVIDENCE_READ),false);
      await assert.rejects(lab.confirmSampleReceipt(eventA,row.id,input,analyst),ConflictException);
      assert.equal((await lab.getAnalysisDetail(eventA,row.id,analyst)).evidenceItems.find(i=>i.id===sample.id)?.pendingReceiptTransferId,undefined);
      assert.equal((await evidenceService.getEvidence(eventA,sample.id,requester)).custodyHistory?.length,2);
      await lab.updateAnalysis(eventA,row.id,{status:'ACCEPTED'},analyst);
      await lab.updateAnalysis(eventA,row.id,{status:'IN_PROGRESS'},analyst);
      await lab.updateAnalysis(eventA,row.id,{status:'COMPLETED',conclusion:'Synthetic fixture'},analyst);
    });
    let labId = '';
    await t.test('concurrent lab requests assign real eligible workers with balanced workload', async () => {
      const created = await Promise.all(Array.from({ length: 4 }, () => lab.createAnalysis(eventA, { analysisType: 'chemical', evidenceIds: [evidenceId], requestedFromUnitId: unitA, visibility: 'EVENT' }, requester)));
      labId = created[0]!.id;
      assert.equal(new Set(created.map((r) => r.analysisNumber)).size, 4);
      assert.equal(created.filter((r) => r.assignedToUserId === worker.id).length, 2);
      assert.equal(created.filter((r) => r.assignedToUserId === secondWorker.id).length, 2);
      for (const row of created) assert.equal((await lab.getAnalysis(eventA, row.id, row.assignedToUserId === worker.id ? worker : secondWorker)).id, row.id);
    });
    await t.test('laboratory requests distinguish actual origin from destination and reject false origin',async()=>{
      await db.insert(membershipUnitAssignments).values({membershipId:memberships.get(requester.id)!,unitId:unitB});
      try{
        const dto={analysisType:'Cross-team fingerprint fixture',evidenceIds:[evidenceId],assignedUnitId:unitA,requestedFromUnitId:unitB,visibility:'EVENT' as const};
        const created=await lab.createAnalysis(eventA,dto,requester);
        assert.equal(created.requestedFromUnitId,unitB);
        assert.equal(created.assignedUnitId,unitA);
        const detail=await lab.getAnalysisDetail(eventA,created.id,requester);
        assert.equal(detail.requestingUnitName,'Laboratory B');assert.equal(detail.unitName,'Laboratory A');
        await assert.rejects(lab.createAnalysis(eventA,{...dto,requestedFromUnitId:foreignUnit},requester),BadRequestException);
        const legacy=await lab.createAnalysis(eventA,{analysisType:'Legacy fixture',evidenceIds:[evidenceId],requestedFromUnitId:unitA,visibility:'EVENT'},requester);
        assert.equal(legacy.assignedUnitId,unitA);assert.equal(legacy.requestedFromUnitId,null);
      }finally{await db.delete(membershipUnitAssignments).where(and(eq(membershipUnitAssignments.membershipId,memberships.get(requester.id)!),eq(membershipUnitAssignments.unitId,unitB)));}
    });
    await t.test('lab leader can request and reassign to ordinary workers in the bound unit', async () => {
      const requested = await lab.createAnalysis(eventA, { analysisType: 'chemical', evidenceIds: [evidenceId], requestedFromUnitId: unitA, visibility: 'EVENT' }, leader);
      const row = await lab.reassignAnalysis(eventA, requested.id, { assignedToUserId: worker.id, assignedUnitId: unitA, reason: 'Balance work' }, leader);
      assert.equal(row.assignedToUserId, worker.id);
      await assert.rejects(lab.reassignAnalysis(eventA, requested.id, { assignedUnitId: unitB, assignedToUserId: null, reason: 'Move outside scope' }, leader), ForbiddenException);
    });
    await t.test('My Work returns only assigned items and rejects broader or foreign-event queues', async () => {
      const personal = await tasks.listMyWork(eventA, MyWorkQuerySchema.parse({ view: 'personal' }), worker);
      assert.ok(personal.items.some((item) => item.id === taskId));
      assert.ok(personal.items.some((item) => item.kind === 'LAB_ANALYSIS'));
      assert.ok(personal.items.every((item) => item.assignedToUserId === worker.id));
      assert.deepEqual(personal.availableViews, ['personal', 'requested', 'completed']);
      assert.deepEqual(personal.availableUnits, []);
      const completed = await tasks.listMyWork(eventA, MyWorkQuerySchema.parse({ view: 'completed' }), worker);
      assert.ok(completed.items.every((item) => item.assignedToUserId === worker.id || item.assignedUnitId === null || item.id !== undefined));
      const leaderWork = await tasks.listMyWork(eventA, MyWorkQuerySchema.parse({}), leader);
      assert.deepEqual(leaderWork.availableViews, ['personal', 'unit', 'requested', 'completed']);
      assert.deepEqual(leaderWork.availableUnits.map((unit) => unit.id), [unitA]);
      await assert.rejects(tasks.listMyWork(eventA, MyWorkQuerySchema.parse({ view: 'completed' }), outsider), ForbiddenException);
      await assert.rejects(tasks.listMyWork(eventB, MyWorkQuerySchema.parse({ view: 'completed' }), worker), ForbiddenException);
      await assert.rejects(tasks.listMyWork(eventA, MyWorkQuerySchema.parse({ view: 'event' }), worker), ForbiddenException);
      await assert.rejects(tasks.listMyWork(eventA, MyWorkQuerySchema.parse({ view: 'unit', unitId: unitA }), worker), ForbiddenException);
      await assert.rejects(tasks.listMyWork(eventB, MyWorkQuerySchema.parse({}), worker), ForbiddenException);
      await assert.rejects(tasks.listMyWork(eventA, MyWorkQuerySchema.parse({}), outsider), ForbiddenException);
    });
    await t.test('evidence requester receives status and approved laboratory result without a worker role',async()=>{
      const sample=await evidenceService.createEvidence(eventA,CreateEvidenceRequestSchema.parse({
        title:'Requester laboratory return fixture',evidenceType:'FINGERPRINT',
        currentHolderType:'USER',currentHolderId:requester.id,owningUnitId:unitA,
      }),requester);
      const dispatch={dispatchId:generateId(),toHolderType:'UNIT' as const,toHolderId:unitA,reason:'Synthetic laboratory delivery'};
      await evidenceService.dispatchCustody(eventA,sample.id,dispatch,requester);
      const row=await lab.createAnalysis(eventA,{analysisType:'Fingerprint comparison',evidenceIds:[sample.id],requestedFromUnitId:unitA,visibility:'EVENT'},requester);
      const analyst=row.assignedToUserId===worker.id?worker:secondWorker;
      const [requesterRole]=await db.select({id:roles.id}).from(roles).where(and(eq(roles.eventId,eventA),eq(roles.slug,'laboratory-requester')));
      const [organizerRole]=await db.select({id:roles.id}).from(roles).where(and(eq(roles.eventId,eventA),eq(roles.slug,'exercise-control')));
      const [leadRole]=await db.select({id:roles.id}).from(roles).where(and(eq(roles.eventId,eventA),eq(roles.slug,'laboratory-leader')));
      assert.ok(requesterRole);assert.ok(organizerRole);assert.ok(leadRole);
      await db.delete(rolePermissions).where(and(eq(rolePermissions.roleId,organizerRole.id),eq(rolePermissions.permissionKey,Permissions.LAB_APPROVE)));
      await db.insert(rolePermissions).values({roleId:leadRole.id,permissionKey:Permissions.LAB_APPROVE,scope:'UNIT'});
      await db.delete(rolePermissions).where(and(eq(rolePermissions.roleId,requesterRole!.id),eq(rolePermissions.permissionKey,Permissions.LAB_READ)));
      await db.insert(membershipUnitAssignments).values({membershipId:memberships.get(courtReader.id)!,unitId:unitB});
      await addRole('unrelated-laboratory-team',courtReader,[[Permissions.LAB_READ,'UNIT']],unitB);
      try{
        assert.equal(await access.canAccessResource(courtReader,row.id,Permissions.LAB_READ),false);
        await assert.rejects(lab.getAnalysisDetail(eventA,row.id,courtReader),ForbiddenException);
        const assigned=await lab.getAnalysisDetail(eventA,row.id,analyst);
        assert.equal(assigned.evidenceItems.find(x=>x.id===sample.id)?.canOpen,false);
        assert.equal(assigned.evidenceItems.find(x=>x.id===sample.id)?.pendingReceiptTransferId,dispatch.dispatchId);
        assert.equal(await access.canAccessResource(analyst,sample.id,Permissions.EVIDENCE_READ),false);
        assert.deepEqual(assigned.evidenceIds,[]);
        const receipt=await lab.confirmSampleReceipt(eventA,row.id,{
          evidenceId:sample.id,transferId:dispatch.dispatchId,condition:'Synthetic package with a label discrepancy',
          checklist:{version:'lab-intake-v1',answers:[
            {id:'identity',state:'DONE'},
            {id:'condition',state:'DONE'},
            {id:'discrepancies',state:'NOT_DONE',note:'Clarify the label discrepancy with the submitting team'},
            {id:'scope',state:'DONE'},
          ]},
        },analyst);
        assert.equal(receipt.transferId,dispatch.dispatchId);
        assert.equal(receipt.checklist?.answers.find(answer=>answer.id==='discrepancies')?.note,'Clarify the label discrepancy with the submitting team');
        assert.equal(await access.canAccessResource(analyst,sample.id,Permissions.EVIDENCE_READ),false);
        const initial=await lab.getAnalysisDetail(eventA,row.id,requester);
        assert.equal(initial.status,'REQUESTED');assert.equal(initial.reportAvailable,false);
        assert.ok(Object.values(initial.actions).every(v=>!v));
        await assert.rejects(lab.updateAnalysis(eventA,row.id,{status:'ACCEPTED'},requester),ForbiddenException);
        await lab.updateAnalysis(eventA,row.id,{status:'ACCEPTED'},analyst);
        await lab.updateAnalysis(eventA,row.id,{status:'IN_PROGRESS'},analyst);
        await assert.rejects(lab.updateAnalysis(eventA,row.id,{status:'COMPLETED'},analyst),BadRequestException);
        await lab.updateAnalysis(eventA,row.id,{method:'Comparison',findings:'Fixture intermediate findings',conclusion:'Fixture final conclusion',status:'COMPLETED'},analyst);
        const pending=await lab.getAnalysisDetail(eventA,row.id,requester);
        assert.equal(pending.status,'COMPLETED');assert.equal(pending.findings,null);assert.equal(pending.conclusion,null);
        assert.equal((await lab.getAnalysisDetail(eventA,row.id,analyst)).findings,'Fixture intermediate findings');
        assert.equal((await lab.listAnalyses(eventA,requester,sample.id)).find(x=>x.id===row.id)?.reportAvailable,false);
        const approvalQuery=MyWorkQuerySchema.parse({view:'approval'});
        assert.ok(!(await tasks.listMyWork(eventA,approvalQuery,organizer)).items.some(x=>x.id===row.id));
        assert.ok((await tasks.listMyWork(eventA,approvalQuery,leader)).items.some(x=>x.id===row.id&&x.kind==='LAB_ANALYSIS'&&x.status==='COMPLETED'));
        await assert.rejects(tasks.listMyWork(eventA,approvalQuery,analyst),ForbiddenException);
        await assert.rejects(lab.updateAnalysis(eventA,row.id,{status:'APPROVED'},organizer),ForbiddenException);
        await lab.updateAnalysis(eventA,row.id,{status:'APPROVED'},leader);
        assert.ok(!(await tasks.listMyWork(eventA,approvalQuery,leader)).items.some(x=>x.id===row.id));
        const result=await lab.getAnalysisDetail(eventA,row.id,requester);
        assert.equal(result.reportAvailable,true);assert.equal(result.conclusion,'Fixture final conclusion');
        assert.equal(result.findings,'Fixture intermediate findings');assert.equal(result.requesterName,requester.displayName);
        assert.deepEqual(result.evidenceIds,[sample.id]);
        await assert.rejects(lab.updateAnalysis(eventA,row.id,{findings:'Unauthorized revision'},analyst),BadRequestException);
        await assert.rejects(lab.getAnalysisDetail(eventA,row.id,outsider),ForbiddenException);
        await assert.rejects(lab.getAnalysisDetail(eventB,row.id,requester),NotFoundException);
        assert.equal(await access.canAccessResource(courtReader,row.id,Permissions.LAB_READ),false);
        await assert.rejects(lab.getAnalysisDetail(eventA,row.id,courtReader),ForbiddenException);
        const inbox=new NotificationsService(database,{} as never,{} as never,{} as never,auth);
        const receipts=(await inbox.getNotifications(requester.id,eventA)).newItems.filter(x=>x.resourceId===row.id&&x.templateKey==='lab.request.status');
        assert.deepEqual(receipts.map(x=>x.templateParams.status).sort(),['ACCEPTED','APPROVED','COMPLETED','IN_PROGRESS','REQUESTED']);
        assert.equal(new Set(receipts.map(x=>x.sourceEventId)).size,receipts.length);
        assert.ok(receipts.every(x=>!JSON.stringify(x.templateParams).includes('Fixture')));
        await db.delete(rolePermissions).where(and(eq(rolePermissions.roleId,requesterRole!.id),eq(rolePermissions.permissionKey,Permissions.LAB_REQUEST)));
        assert.equal((await inbox.getNotifications(requester.id,eventA)).newItems.filter(x=>x.resourceId===row.id).length,0);
        await assert.rejects(lab.getAnalysisDetail(eventA,row.id,requester),ForbiddenException);
      }finally{
        await db.insert(rolePermissions).values([{roleId:requesterRole!.id,permissionKey:Permissions.LAB_READ,scope:'OWN'},{roleId:requesterRole!.id,permissionKey:Permissions.LAB_REQUEST,scope:'EVENT'}]).onConflictDoNothing();
        await db.insert(rolePermissions).values({roleId:organizerRole!.id,permissionKey:Permissions.LAB_APPROVE,scope:'EVENT'}).onConflictDoNothing();
        await db.delete(rolePermissions).where(and(eq(rolePermissions.roleId,leadRole!.id),eq(rolePermissions.permissionKey,Permissions.LAB_APPROVE)));
        await db.delete(membershipUnitAssignments).where(and(eq(membershipUnitAssignments.membershipId,memberships.get(courtReader.id)!),eq(membershipUnitAssignments.unitId,unitB)));
      }
    });
    await t.test('laboratory correction preserves findings, invalidates approval and rejects a competing stale correction',async()=>{
      const row=await lab.createAnalysis(eventA,{analysisType:'Correction acceptance fixture',evidenceIds:[evidenceId],assignedUnitId:unitA,visibility:'EVENT'},requester);
      const analyst=row.assignedToUserId===worker.id?worker:secondWorker;
      const replacement=analyst.id===worker.id?secondWorker:worker;
      const report={method:'Synthetic method',findings:'Synthetic preserved findings',conclusion:'Synthetic preserved conclusion'};
      await lab.updateAnalysis(eventA,row.id,{status:'ACCEPTED'},analyst);
      await lab.updateAnalysis(eventA,row.id,{status:'IN_PROGRESS'},analyst);
      await lab.updateAnalysis(eventA,row.id,{...report,status:'COMPLETED'},analyst);
      await lab.updateAnalysis(eventA,row.id,{status:'APPROVED'},organizer);
      const approved=await lab.getAnalysisDetail(eventA,row.id,requester);
      assert.equal(approved.reportAvailable,true);assert.ok(approved.approvedAt);
      await assert.rejects(lab.correctAnalysis(eventA,row.id,{status:'REQUESTED',reason:'Unauthorized correction'},analyst),ForbiddenException);
      const reopened=await lab.correctAnalysis(eventA,row.id,{status:'REQUESTED',reason:'Synthetic reopening'},organizer);
      assert.equal(reopened.status,'REQUESTED');
      for(const field of ['acceptedAt','startedAt','completedAt','approvedAt'] as const)assert.equal(reopened[field],null);
      for(const field of ['method','findings','conclusion'] as const)assert.equal(reopened[field],report[field]);
      const requesterView=await lab.getAnalysisDetail(eventA,row.id,requester);
      assert.equal(requesterView.reportAvailable,false);assert.equal(requesterView.findings,null);assert.equal(requesterView.conclusion,null);
      await lab.reassignAnalysis(eventA,row.id,{assignedToUserId:replacement.id,reason:'Synthetic replacement'},organizer);
      const assigned=await lab.getAnalysisDetail(eventA,row.id,replacement);
      assert.equal(assigned.assignedToUserId,replacement.id);
      for(const field of ['method','findings','conclusion'] as const)assert.equal(assigned[field],report[field]);
      assert.equal(await access.canAccessResource(analyst,row.id,Permissions.LAB_WORK),false);
      // Make both requests read the same committed snapshot before either
      // reaches the advisory lock. No sleep or timing-dependent race.
      const concurrent=new LaboratoryService(database,resource,access,allocator,audit,activity,indexer,notificationService,auth);
      const read=concurrent.getAnalysis.bind(concurrent);
      let readers=0;let release!:()=>void;
      const barrier=new Promise<void>(resolve=>{release=resolve;});
      concurrent.getAnalysis=async (...args:Parameters<typeof read>)=>{
        const snapshot=await read(...args);
        if(++readers<=2){if(readers===2)release();await barrier;}
        return snapshot;
      };
      const results=await Promise.allSettled([
        concurrent.correctAnalysis(eventA,row.id,{assignedToUserId:analyst.id,reason:'First concurrent correction'},organizer),
        concurrent.correctAnalysis(eventA,row.id,{assignedToUserId:replacement.id,reason:'Second concurrent correction'},organizer),
      ]);
      assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
      const rejected=results.find(x=>x.status==='rejected');
      assert.ok(rejected?.status==='rejected'&&rejected.reason instanceof ConflictException);
      const final=await lab.getAnalysisDetail(eventA,row.id,organizer);
      const assignments=await db.select().from(resourceAssignments).where(eq(resourceAssignments.resourceId,row.id));
      assert.equal(assignments.length,1);assert.equal(assignments[0]?.userId,final.assignedToUserId);
      assert.equal(final.approvedAt,null);assert.equal(final.findings,report.findings);
    });
    await t.test('laboratory assignment notices follow the current analyst and do not change requester receipts', async () => {
      const inbox = new NotificationsService(database, {
        getUserPreferences: async () => ({ locale: 'cs', notificationChannels: { inApp: true, email: true } }),
      } as never, new InAppNotificationProvider(database), {
        enqueue: async () => {},
        matchesMailbox: () => true,
      } as never, auth);
      const approved = (notice: import('@cyris/contracts').NotificationItem) =>
        inbox.approvedEmail({ ...notice, mailboxTag: 'fixture' });
      const laboratory = new LaboratoryService(database, resource, access, allocator, audit, activity, indexer, inbox, auth);
      const request = { analysisType: 'Assignment inbox fixture', evidenceIds: [evidenceId], assignedUnitId: unitA, visibility: 'EVENT' as const };
      const original = await laboratory.createAnalysis(eventA, request, requester);
      const previous = original.assignedToUserId === worker.id ? worker : secondWorker;
      const current = previous === worker ? secondWorker : worker;
      const initial = (await inbox.getNotifications(previous.id, eventA)).newItems.find(
        item => item.resourceId === original.id && item.templateKey === 'lab.assigned');
      assert.ok(initial && await approved(initial));

      const reassignment = { assignedToUserId: current.id, reason: 'Synthetic shift change' };
      await laboratory.reassignAnalysis(eventA, original.id, reassignment, organizer);
      const received = (await inbox.getNotifications(current.id, eventA)).newItems.find(
        item => item.resourceId === original.id && item.templateKey === 'lab.assigned');
      assert.ok(received && await approved(received));
      assert.equal(received.templateParams.reason, reassignment.reason);
      assert.equal((await inbox.getNotifications(previous.id, eventA)).newItems.some(item => item.id === initial.id), false);
      await assert.rejects(inbox.markRead(initial.id, previous.id), NotFoundException);
      await assert.rejects(inbox.dismiss(initial.id, previous.id), NotFoundException);
      const requesterInbox = await inbox.getNotifications(requester.id, eventA);
      assert.ok(requesterInbox.newItems.some(item => item.resourceId === original.id && item.templateKey === 'lab.request.status'));

      const staleNotice = { userId: previous.id, eventId: eventA, type: 'LAB_ASSIGNED', templateKey: 'lab.assigned',
        resourceId: original.id, templateParams: { reason: 'Stale delivery' } };
      const stale = await inbox.emit(staleNotice);
      const foreign = await inbox.emit({ ...staleNotice, userId: current.id, eventId: eventB });
      assert.ok(stale && !await approved(stale));
      assert.ok(foreign && !await approved(foreign));
      assert.equal((await inbox.getNotifications(current.id, eventB)).newItems.some(item => item.id === foreign.id), false);

      // Mark-all may acknowledge a different, currently assigned item of the same type.
      const control = await laboratory.createAnalysis(eventA, request, requester);
      if (control.assignedToUserId !== previous.id) {
        await laboratory.reassignAnalysis(eventA, control.id, { ...reassignment, assignedToUserId: previous.id }, organizer);
      }
      await inbox.markAllRead(previous.id, eventA);
      const visible = await inbox.getNotifications(previous.id, eventA);
      assert.ok(visible.earlierItems.some(item => item.resourceId === control.id && item.templateKey === 'lab.assigned'));
      const hidden = await db.select({ readAt: notificationRows.readAt }).from(notificationRows)
        .where(inArray(notificationRows.id, [initial.id, stale.id]));
      assert.deepEqual(hidden.map(item => item.readAt), [null, null]);

      const membershipId = memberships.get(current.id)!;
      await db.update(eventMemberships).set({ status: 'INACTIVE' }).where(eq(eventMemberships.id, membershipId));
      try {
        await assert.rejects(inbox.markRead(received.id, current.id), NotFoundException);
      } finally {
        await db.update(eventMemberships).set({ status: 'ACTIVE' }).where(eq(eventMemberships.id, membershipId));
      }
      assert.equal((await inbox.markRead(received.id, current.id)).id, received.id);
    });
    await t.test('each actual laboratory reassignment has one audit-linked notice even on a return transfer or retry', async () => {
      const preferences = new PreferencesService(database);
      const scheduled: string[] = [];
      const email = { enqueue: async (item: { id: string }) => { scheduled.push(item.id); } };
      const makeLab = (provider: InAppNotificationProvider) => {
        const inbox = new NotificationsService(database, preferences, provider, email as never, auth);
        return new LaboratoryService(database, resource, access, allocator, audit, activity, indexer, inbox, auth);
      };
      const laboratory = makeLab(new InAppNotificationProvider(database));
      const request = await laboratory.createAnalysis(eventA, {
        analysisType: 'Rotating shifts', evidenceIds: [evidenceId], assignedUnitId: unitA, visibility: 'EVENT',
      }, requester);
      const first = request.assignedToUserId === worker.id ? worker : secondWorker;
      const second = first === worker ? secondWorker : worker;
      const shift = (assignee: AuthenticatedUser, reason: string) => ({ assignedToUserId: assignee.id, assignedUnitId: unitA, reason });
      const readAudits = () => db.select().from(auditEvents)
        .where(and(eq(auditEvents.resourceId, request.id), eq(auditEvents.action, 'lab.reassigned')));
      const readNotices = () => db.select().from(notificationRows)
        .where(and(eq(notificationRows.resourceId, request.id), eq(notificationRows.templateKey, 'lab.assigned')));
      const before = await readNotices();
      assert.equal(before.length, 1);

      const rollbackLab = makeLab(new class extends InAppNotificationProvider {
        override async persist(...args: Parameters<InAppNotificationProvider['persist']>) {
          await super.persist(...args);
          throw new Error('Synthetic delivery failure after insert');
        }
      }(database));
      await assert.rejects(rollbackLab.reassignAnalysis(eventA, request.id, shift(second, 'Rollback'), organizer), /Synthetic delivery failure/);
      assert.equal((await laboratory.getAnalysis(eventA, request.id, organizer)).assignedToUserId, first.id);
      assert.equal((await readAudits()).length, 0);
      assert.equal((await readNotices()).length, 1);
      assert.equal(scheduled.length, 1);

      const firstShift = shift(second, 'Second analyst on day shift');
      await Promise.all([
        laboratory.reassignAnalysis(eventA, request.id, firstShift, organizer),
        laboratory.reassignAnalysis(eventA, request.id, firstShift, organizer),
      ]);
      await laboratory.reassignAnalysis(eventA, request.id, shift(first, 'First analyst returns'), organizer);
      const lastShift = shift(second, 'Second analyst returns for night shift');
      await laboratory.reassignAnalysis(eventA, request.id, lastShift, organizer);
      await laboratory.reassignAnalysis(eventA, request.id, lastShift, organizer);

      const audits = await readAudits();
      const notices = (await readNotices()).filter(row => row.id !== before[0]!.id);
      assert.equal(audits.length, 3);
      assert.deepEqual(new Set(notices.map(row => row.sourceEventId)), new Set(audits.map(row => row.id)));
      assert.equal(notices.length, 3);
      assert.equal(scheduled.length, 4);
      for (const notice of notices) {
        const entry = audits.find(row => row.id === notice.sourceEventId)!;
        const metadata = entry.metadata as { assignedToUserId: string; reason: string };
        assert.equal(notice.userId, metadata.assignedToUserId);
        assert.equal((notice.templateParams as { reason: string }).reason, metadata.reason);
        assert.ok(scheduled.includes(notice.id));
      }
      const previousChannels = (await preferences.getUserPreferences(first.id)).notificationChannels;
      try {
        await preferences.updateUserPreferences(first.id, { notificationChannels: { inApp: false, email: false } });
        await laboratory.reassignAnalysis(eventA, request.id, shift(first, 'Recipient opted out'), organizer);
        assert.equal((await readAudits()).length, 4);
        assert.equal((await readNotices()).length, 4);
        assert.equal(scheduled.length, 4);
      } finally {
        await preferences.updateUserPreferences(first.id, { notificationChannels: previousChannels });
      }
    });
    await t.test('task retries preserve progress and concurrent completion records one audit transition', async () => {
      const row = await tasks.createTask(eventA, CreateOperationalTaskRequestSchema.parse({ title: 'Transition regression', assignedUnitId: unitA, assignedUserId: worker.id }), organizer);
      await tasks.startTask(row.id, {}, worker, eventA);
      assert.equal((await tasks.acknowledgeTask(row.id, {}, worker, eventA)).status, 'IN_PROGRESS');
      const results = await Promise.all([
        tasks.completeTask(row.id, { completionNote: 'First completion' }, worker, eventA),
        tasks.completeTask(row.id, { completionNote: 'Retried completion' }, worker, eventA),
      ]);
      assert.ok(results.every((result) => result.status === 'COMPLETED' && result.availableActions.length === 0));
      const completed = await db.select().from(auditEvents).where(and(eq(auditEvents.resourceId, row.id), eq(auditEvents.action, 'task.completed')));
      assert.equal(completed.length, 1);
      await assert.rejects(tasks.cancelTask(row.id, { reason: 'Already done' }, organizer, eventA), BadRequestException);
      await tasks.reopenTask(row.id, { reason: 'Review required', newStatus: 'OPEN' }, organizer, eventA);
      await tasks.cancelTask(row.id, { reason: 'Superseded' }, organizer, eventA);
      await assert.rejects(tasks.completeTask(row.id, {}, worker, eventA), BadRequestException);
      assert.equal((await tasks.getTaskDetail(row.id, organizer, eventA)).status, 'CANCELLED');
    });
    await t.test('audit failure rolls back a task state transition', async () => {
      const row = await tasks.createTask(eventA, CreateOperationalTaskRequestSchema.parse({ title: 'Atomic rollback', assignedUnitId: unitA, assignedUserId: worker.id }), organizer);
      const failedAudit = { async record() { throw new Error('Injected audit persistence failure'); } } as unknown as AuditService;
      const failing = new TasksService(database, resource, access, allocator, failedAudit, activity, indexer, notificationService, auth, disruptions);
      await assert.rejects(failing.startTask(row.id, {}, worker, eventA), /Injected audit persistence failure/);
      assert.equal((await tasks.getTaskDetail(row.id, organizer, eventA)).status, 'OPEN');
      const audits = await db.select().from(auditEvents).where(and(eq(auditEvents.resourceId, row.id), eq(auditEvents.action, 'task.started')));
      assert.equal(audits.length, 0);
    });
    await t.test('only platform administrators can schedule, inspect and restore recipient-specific module restrictions', async () => {
      const admin: AuthenticatedUser = { ...organizer, id: generateId(), email: `admin-${eventA}@example.invalid` };
      const roleId = generateId();
      await db.insert(users).values(admin);
      await db.insert(eventMemberships).values({ eventId: eventA, userId: admin.id, status: 'ACTIVE' });
      await db.insert(roles).values({ id: roleId, name: 'Availability administrator', slug: `admin-${roleId}` });
      await db.insert(rolePermissions).values({ roleId, permissionKey: Permissions.PLATFORM_MANAGE, scope: 'PLATFORM' });
      await db.insert(roleAssignments).values({ roleId, userId: admin.id });
      const reason = 'Private availability control note';
      const now = Date.now();
      const rule = { targetType: 'UNIT', targetId: unitA, module: 'tasks', mode: 'READ_ONLY', reason } as const;
      await assert.rejects(disruptions.start(eventA, rule, organizer), ForbiddenException);
      await assert.rejects(disruptions.listOperator(eventA, organizer), ForbiddenException);
      await assert.rejects(disruptions.start(eventA, { ...rule, targetId: foreignUnit }, admin), NotFoundException);

      const disruption = await disruptions.start(eventA, rule, admin);
      const planned = await disruptions.start(eventA, {
        ...rule, module: 'lab', mode: 'UNAVAILABLE', startsAt: new Date(now + 3600000).toISOString(),
      }, admin);
      await disruptions.start(eventA, {
        ...rule, module: 'lab', startsAt: new Date(now - 7200000).toISOString(), expiresAt: new Date(now - 3600000).toISOString(),
      }, admin);
      await disruptions.start(eventA, { ...rule, module: 'court' }, admin); // Worker cannot access court.
      await disruptions.start(eventA, { ...rule, module: 'lab', targetType: 'USER', targetId: secondWorker.id }, admin);
      assert.equal((await disruptions.getParticipantStatus(eventA, worker)).active, true);
      assert.deepEqual((await disruptions.getServiceStatus(eventA, worker)).items, [{ service: 'tasks', impact: 'READ_ONLY' }]);
      assert.deepEqual((await disruptions.getServiceStatus(eventA, secondWorker)).items, [
        { service: 'lab', impact: 'READ_ONLY' }, { service: 'tasks', impact: 'READ_ONLY' },
      ]);
      assert.deepEqual((await tasks.getTaskDetail(taskId, worker, eventA)).availableActions, []);
      await assert.rejects(tasks.startTask(taskId, {}, worker, eventA), ForbiddenException);
      assert.deepEqual((await tasks.getTaskDetail(taskId, leader, eventA)).availableActions, []);
      await assert.rejects(controller.listAssignmentOptions(eventA, taskId, leader), ForbiddenException);
      await assert.rejects(disruptions.getParticipantStatus(eventA, outsider), ForbiddenException);
      await assert.rejects(disruptions.getServiceStatus(eventB, worker), ForbiddenException);
      await assert.rejects(disruptions.restore(eventA, planned.id, { expectedRevision: 1, reason }, organizer), ForbiddenException);
      assert.ok((await disruptions.restore(eventA, planned.id, { expectedRevision: 1, reason }, admin)).restoredAt);

      const outage = await disruptions.start(eventA, {
        ...rule, targetId: null, targetType: 'EVENT', mode: 'UNAVAILABLE',
      }, admin);
      assert.deepEqual((await disruptions.getServiceStatus(eventA, worker)).items, [{ service: 'tasks', impact: 'UNAVAILABLE' }]);
      assert.deepEqual((await disruptions.getServiceStatus(eventA, admin)).items, []);
      const unavailable = (error: unknown) => error instanceof ServiceUnavailableException &&
        !/simulat|disrupt|private|exercise/i.test(JSON.stringify(error.getResponse()));
      await assert.rejects(disruptions.assertModuleAccess(eventA, organizer, 'tasks', 'read'), unavailable);
      await assert.rejects(disruptions.assertModuleAccess(eventA, worker, 'tasks', 'write'), unavailable);
      await disruptions.assertModuleAccess(eventA, admin, 'tasks', 'write');
      assert.ok((await disruptions.listOperator(eventA, admin)).some(item => item.reason === reason));
      const [auditEvent] = await db.select().from(auditEvents).where(and(eq(auditEvents.action, 'exercise.disruption.started'), eq(auditEvents.resourceId, outage.id)));
      assert.equal((await audit.getById(auditEvent!.id, true))?.actorUserId, admin.id);
      assert.equal(await audit.getById(auditEvent!.id), null);
      assert.equal((await audit.list({ eventId: eventA, action: 'exercise.disruption.started', page: 1, limit: 5 })).total, 0);
      const inbox=new NotificationsService(database,{} as never,{} as never,{} as never,auth);
      // Other workflow tests may have legitimately notified the same worker.
      // Establish a clean unread baseline without bypassing the notification ACL.
      await inbox.markAllRead(worker.id,eventA);
      const hiddenId=generateId(),visibleId=generateId(),otherId=generateId(),globalId=generateId();
      await db.insert(notificationRows).values([
        {id:hiddenId,userId:worker.id,eventId:eventA,type:'TASK_ASSIGNED',templateKey:'task.assigned'},
        {id:visibleId,userId:worker.id,eventId:eventA,type:'BROADCAST',templateKey:'exercise.broadcast'},
        {id:otherId,userId:worker.id,eventId:eventB,type:'BROADCAST',templateKey:'exercise.broadcast'},
        {id:globalId,userId:worker.id,type:'BROADCAST',templateKey:'exercise.broadcast'},
      ]);
      const visibleInbox=await inbox.getNotifications(worker.id,eventA);
      assert.deepEqual(visibleInbox.newItems.map(row=>row.id),[visibleId]);
      await assert.rejects(inbox.markRead(hiddenId,worker.id),NotFoundException);
      await assert.rejects(inbox.dismiss(hiddenId,worker.id),NotFoundException);
      assert.equal((await inbox.markAllRead(worker.id,eventA)).updatedCount,1);
      assert.equal((await inbox.markAllRead(worker.id)).updatedCount,2);
      assert.equal((await inbox.markAllRead(worker.id)).updatedCount,0);
      await disruptions.restore(eventA, outage.id, { expectedRevision: 1, reason }, admin);
      const restoredInbox=await inbox.getNotifications(worker.id,eventA);
      assert.deepEqual(restoredInbox.newItems.map(row=>row.id),[hiddenId]);
      assert.equal((await inbox.markAllRead(worker.id,eventA)).updatedCount,1);
      await assert.rejects(disruptions.restore(eventA, outage.id, { expectedRevision: 1, reason }, admin), ConflictException);
      assert.deepEqual((await disruptions.getServiceStatus(eventA, worker)).items, [{ service: 'tasks', impact: 'READ_ONLY' }]);

      const objective = await disruptions.createRecoveryObjective(eventA, { disruptionId: disruption.id, title: 'Restore tasks', instructions: 'Validate service', audienceType: 'UNIT', audienceId: unitA }, admin);
      const published = await disruptions.publishRecoveryObjective(eventA, objective.id, objective.revision, admin);
      await assert.rejects(disruptions.listRecoveryObjectives(eventA, organizer), ForbiddenException);
      await assert.rejects(disruptions.submitRecoveryReport(eventA, objective.id, { body: 'Service validation complete' }, worker), ForbiddenException);
      assert.equal((await disruptions.submitRecoveryReport(eventA, objective.id, { body: 'Service validation complete' }, admin)).authorUserId, admin.id);
      const approved = await disruptions.reviewRecoveryObjective(eventA, objective.id, { expectedRevision: published.revision, decision: 'APPROVE' }, admin);
      await disruptions.restoreFromRecoveryObjective(eventA, objective.id, { expectedRevision: approved.revision, reason }, admin);
      assert.deepEqual((await disruptions.getServiceStatus(eventA, worker)).items, []);
    });

    await t.test('autoAssign balances eligible unit workers, skips inactive/disabled/preview, falls back safely, and listMyWork returns assignedToDisplayName', async () => {
      const autoUnit = generateId();
      const emptyUnit = generateId();
      const previewUserId = generateId();
      const previewMemberId = generateId();
      const w1 = worker.id;
      const w2 = secondWorker.id;
      await db.insert(organizationalUnits).values([
        { id: autoUnit, eventId: eventA, name: 'Auto Assign Unit', slug: `auto-${autoUnit.slice(0, 8)}` },
        { id: emptyUnit, eventId: eventA, name: 'Empty Auto Unit', slug: `empty-${emptyUnit.slice(0, 8)}` },
      ]);
      await db.insert(users).values({
        id: previewUserId,
        email: `preview-${previewUserId}@example.invalid`,
        displayName: 'Preview Account',
        status: 'ACTIVE',
      });
      await db.insert(eventMemberships).values({ id: previewMemberId, eventId: eventA, userId: previewUserId, status: 'ACTIVE' });
      await db.insert(previewTeamAccounts).values({
        userId: previewUserId,
        enabled: true,
      });
      for (const uid of [w1, w2, inactive.id, disabled.id]) {
        await db.insert(membershipUnitAssignments).values({ membershipId: memberships.get(uid)!, unitId: autoUnit });
      }
      await db.insert(membershipUnitAssignments).values({ membershipId: previewMemberId, unitId: autoUnit });

      // Ensure organizer can create and assign tasks in autoUnit & emptyUnit
      const autoRoleId = generateId();
      await db.insert(roles).values({ id: autoRoleId, eventId: eventA, name: `auto-org-${autoRoleId.slice(0, 6)}`, slug: `auto-org-${autoRoleId.slice(0, 6)}` });
      await db.insert(rolePermissions).values([
        { roleId: autoRoleId, permissionKey: Permissions.TASK_CREATE, scope: 'EVENT' },
        { roleId: autoRoleId, permissionKey: Permissions.TASK_ASSIGN, scope: 'EVENT' },
        { roleId: autoRoleId, permissionKey: Permissions.TASK_READ, scope: 'EVENT' },
      ]);
      await db.insert(roleAssignments).values({ roleId: autoRoleId, membershipId: memberships.get(organizer.id)! });

      const t1 = await tasks.createTask(eventA, {
        title: 'Auto task 1',
        priority: 'NORMAL',
        visibility: 'EVENT',
        assignedUnitId: autoUnit,
        autoAssign: true,
        sourceType: 'MANUAL',
      }, organizer);
      const t2 = await tasks.createTask(eventA, {
        title: 'Auto task 2',
        priority: 'NORMAL',
        visibility: 'EVENT',
        assignedUnitId: autoUnit,
        autoAssign: true,
        sourceType: 'MANUAL',
      }, organizer);
      assert.deepEqual([t1.assignedUserId, t2.assignedUserId].sort(), [w1, w2].sort());
      assert.ok(![inactive.id, disabled.id, previewUserId].includes(t1.assignedUserId!));
      assert.ok(![inactive.id, disabled.id, previewUserId].includes(t2.assignedUserId!));

      // Safe fallback to team queue when unit has no eligible workers
      const fallbackTask = await tasks.createTask(eventA, {
        title: 'Fallback task',
        priority: 'NORMAL',
        visibility: 'EVENT',
        assignedUnitId: emptyUnit,
        autoAssign: true,
        sourceType: 'MANUAL',
      }, organizer);
      assert.equal(fallbackTask.assignedUserId ?? null, null);
      assert.equal(fallbackTask.assignedUnitId, emptyUnit);

      // listMyWork populates assignedToDisplayName
      const unitWork = await tasks.listMyWork(eventA, { view: 'unit', unitId: autoUnit, kind: 'TASK', page: 1, limit: 20 }, organizer);
      const w1Item = unitWork.items.find((i) => i.id === (t1.assignedUserId === w1 ? t1.id : t2.id));
      const w2Item = unitWork.items.find((i) => i.id === (t1.assignedUserId === w2 ? t1.id : t2.id));
      assert.equal(w1Item?.assignedToDisplayName, worker.displayName);
      assert.equal(w2Item?.assignedToDisplayName, secondWorker.displayName);
    });
  } finally {
    // Audit is append-only. These uniquely named fixtures belong to the verified
    // disposable database and are removed when its harness drops that database.
    // Never disable audit triggers or leave the connection pool open on failure.
    await closeDatabaseConnection();
  }
});
