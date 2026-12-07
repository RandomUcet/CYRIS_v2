import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { eq, and } from 'drizzle-orm';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import {
  getDbClient, closeDatabaseConnection, users, events, eventMemberships,
  membershipUnitAssignments, organizationalUnits, unitCapabilities,
  roles, rolePermissions, roleAssignments, resources, medicalEncounters, medicalInterventions, medicalObservations, locations, notifications, auditEvents,
} from '@cyris/db';
import { generateId, Permissions } from '@cyris/shared';
import { MyWorkQuerySchema, UnitCapabilityKeys } from '@cyris/contracts';
import { DatabaseService } from '../modules/database/database.service.js';
import { AuthorizationService } from '../modules/authorization/authorization.service.js';
import { ResourceAccessService } from '../modules/resources/resource-access.service.js';
import { ResourceService } from '../modules/resources/resource.service.js';
import { NotificationsService } from '../modules/notifications/notifications.service.js';
import { TasksService } from '../modules/tasks/tasks.service.js';
import { MedicalService } from '../modules/medical/medical.service.js';
import { WorkspaceResolverService } from '../modules/events/workspace-resolver.service.js';
import { AuditService } from '../modules/audit/audit.service.js';
import { ActivityService } from '../modules/resources/activity.service.js';
import { SearchIndexerService } from '../modules/search/search-indexer.service.js';
import type { AuthenticatedUser } from '../modules/auth/session.service.js';
import { requireVerifiedIsolatedDatabase } from './isolated-postgres-harness.js';

const url = requireVerifiedIsolatedDatabase();
test('medical team routing and patient handoff keep ACL ownership in sync', {
  skip: !url && 'Requires explicitly isolated local PostgreSQL',
}, async (t) => {
  const db = getDbClient({url:url!,max:6});
  const database = {client:db} as DatabaseService;
  const authz = new AuthorizationService(database);
  const access = new ResourceAccessService(database,authz);
  const audit = new AuditService(database);
  const indexer = new SearchIndexerService(database,{} as never);
  const activity = new ActivityService(database,authz,access);
  const registry = new ResourceService(database,audit,activity,indexer);
  const medical = new MedicalService(database,registry,access,
    {allocate:async ()=>'MED-'+generateId()} as never,
    audit,activity,indexer,authz);
  const tasks=new TasksService(database,registry,access,{} as never,audit,activity,indexer,{} as never,authz,{getModuleImpacts:async()=>new Map()} as never);
  const eventA=generateId(),eventB=generateId();
  const queue=(eventId:string,user:AuthenticatedUser,view:'personal'|'unit'|'event'|'requested'='personal',unitId?:string)=>tasks.listMyWork(eventId,MyWorkQuerySchema.parse({view,unitId}),user);
  const medA=generateId(),medB=generateId(),medExtra=generateId(),otherEventUnit=generateId();
  const locationId=generateId(),actorId=generateId(),recipientId=generateId();
  const actor={id:actorId,status:'ACTIVE',email:`${actorId}@example.test`,displayName:'Medical A'} as AuthenticatedUser;
  const recipient={id:recipientId,status:'ACTIVE',email:`${recipientId}@example.test`,displayName:'Medical B'} as AuthenticatedUser;
  const membershipA=generateId(),membershipB=generateId(),roleA=generateId(),roleB=generateId();

  const lookup = async (id:string) => {
    const [record] = await db.select({assignedUnitId:medicalEncounters.assignedUnitId,assignedUserId:medicalEncounters.assignedUserId,
      status:medicalEncounters.status,locationId:medicalEncounters.locationId}).from(medicalEncounters)
      .where(eq(medicalEncounters.id,id));
    const [resource] = await db.select({owningUnitId:resources.owningUnitId,ownerUserId:resources.ownerUserId})
      .from(resources).where(eq(resources.id,id));
    return {record,resource};
  };

  try {
    await db.insert(users).values([actor,recipient]);
    await db.insert(events).values([{id:eventA,slug:eventA,name:'Medical team A and B'},{
      id:eventB,slug:eventB,name:'Unrelated medical event'}]);
    await db.insert(organizationalUnits).values([
      {id:medA,eventId:eventA,name:'Medical team A',slug:'medical-a'},
      {id:medB,eventId:eventA,name:'Medical team B',slug:'medical-b'},
      {id:medExtra,eventId:eventA,name:'Medical third team',slug:'medical-extra'},
      {id:otherEventUnit,eventId:eventB,name:'Foreign medical',slug:'medical-foreign'},
    ]);
    await db.insert(unitCapabilities).values([medA,medB,medExtra,otherEventUnit].map(unitId=>({
      unitId,capabilityKey:UnitCapabilityKeys.MEDICAL_OPERATIONS,
    })));
    await db.insert(eventMemberships).values([
      {id:membershipA,eventId:eventA,userId:actorId,status:'ACTIVE'},
      {id:membershipB,eventId:eventA,userId:recipientId,status:'ACTIVE'},
    ]);
    await db.insert(membershipUnitAssignments).values([
      {membershipId:membershipA,unitId:medA},
      {membershipId:membershipB,unitId:medB},
    ]);
    await db.insert(roles).values([
      {id:roleA,eventId:eventA,name:'Medical A operator',slug:'med-role-a'},
      {id:roleB,eventId:eventA,name:'Medical B reader',slug:'med-role-b'},
    ]);
    await db.insert(rolePermissions).values([
      ...[Permissions.MEDICAL_READ,Permissions.MEDICAL_CREATE,Permissions.MEDICAL_UPDATE,Permissions.MEDICAL_TRANSFER,Permissions.MEDICAL_OBSERVE,Permissions.MEDICAL_INTERVENE]
        .map(permissionKey=>({roleId:roleA,permissionKey,scope:'UNIT' as const})),
      ...[Permissions.MEDICAL_READ,Permissions.MEDICAL_INTERVENE,Permissions.MEDICAL_OBSERVE,Permissions.MEDICAL_CLOSE,
        Permissions.MEDICAL_TRIAGE,Permissions.MEDICAL_TRANSFER]
        .map(permissionKey=>({roleId:roleB,permissionKey,scope:'UNIT' as const})),
    ]);
    await db.insert(roleAssignments).values([
      {roleId:roleA,membershipId:membershipA,unitId:medA},
      {roleId:roleB,membershipId:membershipB,unitId:medB},
    ]);
    const hiddenLocation=generateId(),foreignLocation=generateId();
    await db.insert(resources).values([
      {id:locationId,eventId:eventA,resourceType:'location',visibility:'EVENT'},
      {id:hiddenLocation,eventId:eventA,resourceType:'location',visibility:'RESTRICTED'},
      {id:foreignLocation,eventId:eventB,resourceType:'location',visibility:'EVENT'},
    ]);
    await db.insert(locations).values([
      {id:locationId,name:'Field clinic'},{id:hiddenLocation,name:'Field clinic private'},{id:foreignLocation,name:'Field clinic foreign'},
    ]);

    await t.test('medical team unit-scope grants a visible medical workspace, never event-wide medical authority', async () => {
      assert.equal(await authz.authorize({user:recipient,permission:Permissions.MEDICAL_READ,context:{eventId:eventA}}),false);
      assert.equal(await authz.hasEventCapability({
        user:recipient,permission:Permissions.MEDICAL_READ,eventId:eventA,resourceScopes:['OWN','ASSIGNED'],
      }),true);
      const workspace=await new WorkspaceResolverService(database,authz).resolveWorkspace(recipient,eventA);
      assert(workspace.sections.some(section=>section.items.some(item=>item.href===`/events/${eventA}/medical`)));
      await assert.rejects(new WorkspaceResolverService(database,authz).resolveWorkspace(recipient,eventB),ForbiddenException);
    });

    await t.test('a single active medical membership is auto-selected without user team input', async () => {
      assert.equal(await medical.resolveIntakeUnit(eventA,actorId),medA);
      assert.equal(await medical.resolveIntakeUnit(eventB,actorId),null);
      const record=await medical.createEncounter(eventA,{triageCategory:'MINOR',visibility:'UNIT',assignedUserId:actorId,chiefComplaint:'Fictional casualty'},actor);
      const state=await lookup(record.id);
      assert.equal(state.record?.assignedUnitId,medA);
      assert.equal(state.resource?.owningUnitId,medA);
      assert.equal(await access.canAccessResource(actor,record.id,Permissions.MEDICAL_READ),true);
      assert.equal(await access.canAccessResource(recipient,record.id,Permissions.MEDICAL_READ),false);

      const own=(await queue(eventA,actor)).items.find(x=>x.id===record.id);
      assert.equal(own?.kind,'MEDICAL_ENCOUNTER');assert.equal(own?.title,record.medicalNumber);
      assert.ok(!JSON.stringify(own).includes('Fictional casualty'));
      assert.ok(!(await queue(eventA,recipient)).items.some(x=>x.id===record.id));
      assert.ok(!(await queue(eventA,actor,'requested')).items.some(x=>x.id===record.id));
      await assert.rejects(queue(eventA,actor,'unit',medB),ForbiddenException);
      await assert.rejects(queue(eventA,actor,'event'),ForbiddenException);
      await assert.rejects(queue(eventB,actor),ForbiddenException);
      // A plain update to another team's restricted medical record requires
      // handoff permissions, not just edit rights.
      const reassigned=await medical.updateEncounter(record.id,{assignedUnitId:medB},actor);
      assert.equal(reassigned.assignedUnitId,medB);
      const updated=await lookup(record.id);
      assert.equal(updated.record?.assignedUnitId,medB);
      assert.equal(updated.resource?.owningUnitId,medB);
      assert.equal(updated.resource?.ownerUserId,null);
      assert.equal(updated.record?.assignedUserId,null);
      assert.equal(await access.canAccessResource(actor,record.id,Permissions.MEDICAL_READ),false);
      assert.equal(await access.canAccessResource(recipient,record.id,Permissions.MEDICAL_READ),true);
      await assert.rejects(medical.getEncounterDetail(record.id,actor),ForbiddenException);
      assert.equal((await medical.getEncounterDetail(record.id,recipient)).assignedUnitId,medB);
      assert.ok(!(await queue(eventA,actor)).items.some(x=>x.id===record.id));
      assert.ok((await queue(eventA,recipient)).items.some(x=>x.id===record.id));
      assert.ok((await queue(eventA,recipient,'unit',medB)).items.some(x=>x.id===record.id));
    });

    await t.test('intake and its creation audit roll back when indexing fails', async () => {
      const getEncounters = () => db.select({id:medicalEncounters.id}).from(medicalEncounters)
        .where(eq(medicalEncounters.eventId,eventA));
      const getCreationAudits = () => db.select({id:auditEvents.id}).from(auditEvents)
        .where(and(eq(auditEvents.eventId,eventA),eq(auditEvents.action,'medical.encounter.created')));
      const before=(await getEncounters()).length;
      const beforeAudits=(await getCreationAudits()).length;
      const oldIndex=indexer.emitSearchUpsert.bind(indexer);
      indexer.emitSearchUpsert=async()=>{throw new Error('Intake outbox rollback');};
      try {
        await assert.rejects(medical.createEncounter(eventA,{triageCategory:'MINOR',visibility:'UNIT'},actor),/Intake outbox rollback/);
      } finally {indexer.emitSearchUpsert=oldIndex;}
      assert.equal((await getEncounters()).length,before);
      assert.equal((await getCreationAudits()).length,beforeAudits);
    });

    await t.test('intervention rechecks authority after a completed team reassignment', async () => {
      const record=await medical.createEncounter(eventA,{triageCategory:'MINOR',visibility:'UNIT'},actor);
      const oldAssert=access.assertCanAccessResource.bind(access);
      let reassigned=false;
      // Deterministically place a real committed ownership change between the
      // optimistic permission check and the intervention transaction.
      access.assertCanAccessResource=async (user,id,permission,tx)=>{
        await oldAssert(user,id,permission,tx);
        if (!reassigned && !tx && id===record.id && user.id===actorId &&
            permission===Permissions.MEDICAL_INTERVENE) {
          reassigned=true;
          await medical.updateEncounter(record.id,{assignedUnitId:medB},actor);
        }
      };
      try {
        await assert.rejects(medical.addIntervention(record.id,{
          interventionType:'ASSESSMENT',description:'Stale operator write',
        },actor),ForbiddenException);
      } finally {access.assertCanAccessResource=oldAssert;}
      assert.equal(reassigned,true);
      assert.equal((await lookup(record.id)).record?.assignedUnitId,medB);
      assert.equal((await db.select().from(medicalInterventions)
        .where(eq(medicalInterventions.encounterId,record.id))).length,0);
      assert.equal((await lookup(record.id)).record?.status,'RECEIVED');
    });

    await t.test('ambiguous multiple medical memberships do not auto-disclose to a random team', async () => {
      await db.insert(membershipUnitAssignments).values({membershipId:membershipA,unitId:medExtra});
      assert.equal(await medical.resolveIntakeUnit(eventA,actorId),null);
      await db.delete(membershipUnitAssignments).where(and(
        eq(membershipUnitAssignments.membershipId,membershipA),
        eq(membershipUnitAssignments.unitId,medExtra),
      ));
    });

    await t.test('failed handoff rolls back both domain and access-control ownership', async (handoff) => {
      const created=await medical.createEncounter(eventA,{triageCategory:'MINOR',visibility:'UNIT'},actor);
      assert.equal(await authz.authorize({user:actor,permission:Permissions.REGISTRY_READ,context:{eventId:eventA}}),false);
      const destinations=await medical.listTransferDestinations(eventA,created.id,{q:'Field clinic'},actor);
      assert.deepEqual(destinations.items,[{id:locationId,name:'Field clinic'}]);
      assert.equal(destinations.total,1);
      await assert.rejects(medical.listTransferDestinations(eventA,created.id,{},recipient),ForbiddenException);
      await assert.rejects(medical.transferEncounter(created.id,{targetLocationId:hiddenLocation,disposition:'Restricted'},actor),ForbiddenException);
      const original=await lookup(created.id);
      const originalEmit=indexer.emitSearchUpsert.bind(indexer);
      indexer.emitSearchUpsert=async()=>{throw new Error('Simulated search outbox failure');};
      try {
        await assert.rejects(medical.transferEncounter(created.id,{
          targetLocationId:locationId,receivingUnitId:medB,disposition:'Clinic B',
        },actor),/Simulated search outbox failure/);
      } finally { indexer.emitSearchUpsert=originalEmit; }
      const after=await lookup(created.id);
      assert.equal(after.record?.assignedUnitId,original.record?.assignedUnitId);
      assert.equal(after.resource?.owningUnitId,original.resource?.owningUnitId);
      assert.equal(after.resource?.ownerUserId,original.resource?.ownerUserId);
      assert.equal(after.record?.status,'RECEIVED');
      assert.equal(after.record?.locationId,null);
      assert.equal((await db.select().from(notifications).where(eq(notifications.resourceId,created.id))).length,0);

      const success=await medical.transferEncounter(created.id,{
        targetLocationId:locationId,receivingUnitId:medB,disposition:'Clinic B',
      },actor);
      assert.equal(success.status,'TRANSFERRED');
      const alerts=await db.select().from(notifications).where(eq(notifications.resourceId,created.id));
      assert.equal(alerts.length,1);assert.equal(alerts[0]?.userId,recipientId);assert.equal(alerts[0]?.templateKey,'medical.handoff');assert.deepEqual(alerts[0]?.templateParams,{});
      const inbox=new NotificationsService(database,{} as never,{} as never,{} as never,authz);
      assert.ok((await inbox.getNotifications(recipientId,eventA)).newItems.some(x=>x.id===alerts[0]?.id));
      await db.delete(rolePermissions).where(and(eq(rolePermissions.roleId,roleB),eq(rolePermissions.permissionKey,Permissions.MEDICAL_INTERVENE)));
      try{assert.ok(!(await inbox.getNotifications(recipientId,eventA)).newItems.some(x=>x.id===alerts[0]?.id));}
      finally{await db.insert(rolePermissions).values({roleId:roleB,permissionKey:Permissions.MEDICAL_INTERVENE,scope:'UNIT'});}
      assert.equal((await queue(eventA,recipient)).items.find(x=>x.id===created.id)?.status,'TRANSFERRED');
      assert.ok(!(await queue(eventA,actor)).items.some(x=>x.id===created.id));
      assert.equal(success.assignedUnitId,medB);
      const transferred=await lookup(created.id);
      assert.equal(transferred.resource?.owningUnitId,medB);
      assert.equal(transferred.resource?.ownerUserId,null);
      assert.equal(transferred.record?.status,'TRANSFERRED');
      assert.equal(await access.canAccessResource(actor,created.id,Permissions.MEDICAL_READ),false);
      assert.equal(await access.canAccessResource(recipient,created.id,Permissions.MEDICAL_READ),true);

      await handoff.test('only the receiving operator can acknowledge transferred patient', async () => {
        await assert.rejects(medical.receiveTransferredEncounter(created.id,actor),ForbiddenException);
        const observation={observationType:'HEART_RATE' as const,value:'80',unit:'bpm'};
        await assert.rejects(medical.addObservation(created.id,observation,actor),ForbiddenException);
        await assert.rejects(medical.addObservation(created.id,observation,recipient),ConflictException);
        await assert.rejects(medical.stabilizeEncounter(created.id,recipient),ConflictException);
        await assert.rejects(medical.addIntervention(created.id,{
          interventionType:'ASSESSMENT',description:'Must first accept handoff',
        },recipient),ConflictException);
        await assert.rejects(medical.triageEncounter(created.id,{triageCategory:'MINOR'},recipient),ConflictException);
        await assert.rejects(medical.transferEncounter(created.id,{
          targetLocationId:locationId,disposition:'Handoff replay',
        },recipient),ConflictException);

        const before=await db.select().from(medicalEncounters).where(eq(medicalEncounters.id,created.id));
        const previousEmit=indexer.emitSearchUpsert.bind(indexer);
        indexer.emitSearchUpsert=async()=>{throw new Error('Receipt outbox failure');};
        try {
          await assert.rejects(medical.receiveTransferredEncounter(created.id,recipient),/Receipt outbox failure/);
        } finally { indexer.emitSearchUpsert=previousEmit; }
        const [unchanged]=await db.select().from(medicalEncounters).where(eq(medicalEncounters.id,created.id));
        assert.equal(unchanged?.status,'TRANSFERRED');
        assert.deepEqual(unchanged?.transferredAt,before[0]?.transferredAt);

        const received=await medical.receiveTransferredEncounter(created.id,recipient);
        assert.equal(received.status,'UNDER_CARE');
        assert.equal((await queue(eventA,recipient)).items.find(x=>x.id===created.id)?.status,'UNDER_CARE');
        assert.equal(received.assignedUnitId,medB);
        assert.equal(received.locationId,locationId);
        assert.equal(received.transferredAt?.toString(),success.transferredAt?.toString());
        assert.equal(received.disposition,'Clinic B');
        assert.equal((await lookup(created.id)).resource?.owningUnitId,medB);
        await assert.rejects(medical.receiveTransferredEncounter(created.id,recipient),ConflictException);
        assert.equal(await access.canAccessResource(actor,created.id,Permissions.MEDICAL_READ),false);

        // The receiving team may continue treatment on the same patient record,
        // and a failing search/audit outbox must not leave a partial intervention.
        const prior=await db.select().from(medicalInterventions)
          .where(eq(medicalInterventions.encounterId,created.id));
        const oldIndex=indexer.emitSearchUpsert.bind(indexer);
        indexer.emitSearchUpsert=async()=>{throw new Error('Care outbox rollback');};
        try {
          await assert.rejects(medical.addIntervention(created.id,{
            interventionType:'ASSESSMENT',description:'Must roll back',
          },recipient),/Care outbox rollback/);
        } finally { indexer.emitSearchUpsert=oldIndex; }
        assert.equal((await db.select().from(medicalInterventions)
          .where(eq(medicalInterventions.encounterId,created.id))).length,prior.length);

        const after=await medical.addIntervention(created.id,{
          interventionType:'ASSESSMENT',description:'Simulated assessment after receipt',
        },recipient);
        assert.equal(after.interventionType,'ASSESSMENT');
        assert.equal((await medical.getEncounterDetail(created.id,recipient)).interventions.length,1);

        const priorObservations=await db.select().from(medicalObservations).where(eq(medicalObservations.encounterId,created.id));
        const oldAudit=audit.record.bind(audit);
        audit.record=async()=>{throw new Error('Observation audit rollback');};
        try {
          await assert.rejects(medical.addObservation(created.id,observation,recipient),/Observation audit rollback/);
        } finally {audit.record=oldAudit;}
        assert.equal((await db.select().from(medicalObservations).where(eq(medicalObservations.encounterId,created.id))).length,priorObservations.length);
        const observed=await medical.addObservation(created.id,observation,recipient);
        assert.equal(observed.observationType,'HEART_RATE');
        assert.equal((await medical.getEncounterDetail(created.id,recipient)).observations.length,priorObservations.length+1);

        const oldForClosure=indexer.emitSearchUpsert.bind(indexer);
        indexer.emitSearchUpsert=async()=>{throw new Error('Close outbox rollback');};
        try {
          await assert.rejects(medical.closeEncounter(created.id,{
            status:'CLOSED',disposition:'Failed simulated discharge',
          },recipient),/Close outbox rollback/);
        } finally { indexer.emitSearchUpsert=oldForClosure; }
        assert.equal((await db.select().from(medicalEncounters).where(eq(medicalEncounters.id,created.id)))[0]?.status,'UNDER_CARE');

        // A final disposition cannot be undone by ordinary triage or transfer endpoints.
        const final=await medical.closeEncounter(created.id,{status:'CLOSED',disposition:'Simulated discharge'},recipient);
        assert.equal(final.status,'CLOSED');
        assert.ok(!(await queue(eventA,recipient)).items.some(x=>x.id===created.id));
        await assert.rejects(medical.stabilizeEncounter(created.id,recipient),ConflictException);
        await assert.rejects(medical.triageEncounter(created.id,{triageCategory:'MINOR'},recipient),ConflictException);
        await assert.rejects(medical.transferEncounter(created.id,{
          targetLocationId:locationId,disposition:'Invalid post-close handoff',
        },recipient),ConflictException);
        await assert.rejects(medical.addIntervention(created.id,{
          interventionType:'AFTER_CLOSE',description:'Not allowed',
        },recipient),ConflictException);
        await assert.rejects(medical.addObservation(created.id,observation,recipient),ConflictException);
        await assert.rejects(medical.closeEncounter(created.id,{status:'CLOSED',disposition:'Duplicate close'},recipient),ConflictException);
        await assert.rejects(medical.receiveTransferredEncounter(created.id,recipient),ConflictException);
        assert.equal((await db.select().from(medicalEncounters).where(eq(medicalEncounters.id,created.id)))[0]?.status,'CLOSED');
      });
    });
  } finally {
    await closeDatabaseConnection();
  }
});
