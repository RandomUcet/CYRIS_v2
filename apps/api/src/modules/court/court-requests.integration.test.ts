import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { and, eq, inArray } from 'drizzle-orm';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { getDbClient, closeDatabaseConnection, events, eventMemberships,
  organizationalUnits, membershipUnitAssignments, users, resources, courtCases,
  courtRequests, roles, roleAssignments, rolePermissions, notifications, forensicAnalyses,
  analysisReportRevisions } from '@cyris/db';
import { generateId, Permissions, PermissionScopes } from '@cyris/shared';
import type { AuthenticatedUser } from '../auth/session.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { AuthorizationService } from '../authorization/authorization.service.js';
import { AuditService } from '../audit/audit.service.js';
import { CourtRequestsService } from '../court/court-requests.service.js';
import { listCourtWork } from './court-work.js';
import { requireVerifiedIsolatedDatabase } from '../../regression/isolated-postgres-harness.js';

const url = requireVerifiedIsolatedDatabase();
test('formal prosecution/tribunal requests reject cross-event unit links and stale replies', {
  skip: !url && 'Requires verified disposable PostgreSQL',
}, async () => {
  const db=getDbClient({url:url!,max:5});
  const eventA=generateId(),eventB=generateId(),caseA=generateId(),otherResource=generateId();
  const requesterId=generateId(),responderId=generateId(),strangerId=generateId();
  const reportId=generateId(),documentId=generateId();
  let requesterReportAccess=false,responderCaseAccess=true;
  const unitId=generateId(),wrongUnitId=generateId(),otherUnit=generateId(),memberId=generateId(),responderRoleId=generateId();
  const actor=(id:string):AuthenticatedUser=>({id,status:'ACTIVE',email:id+'@example.test',
    displayName:id} as AuthenticatedUser);
  const requester=actor(requesterId),responder=actor(responderId),stranger=actor(strangerId);
  const database={client:db} as any;
  const realAuth=new AuthorizationService(database);
  const authz={
    eventCapabilities:realAuth.eventCapabilities.bind(realAuth),
    assertAuthorized:async({user,permission}:any)=>{
      if(![requesterId,responderId].includes(user.id) ||
        (permission===Permissions.COURT_REQUEST_CREATE&&user.id!==requesterId) ||
        (permission===Permissions.COURT_REQUEST_RESPOND&&user.id!==responderId))
        throw new ForbiddenException('Not authorised');
    },
    authorize:async({user,permission,context}:any)=>context?.eventId===eventA&&((permission===Permissions.COURT_REQUEST_CREATE&&user.id===requesterId)||(permission===Permissions.COURT_REQUEST_READ&&[requesterId,responderId].includes(user.id))||(permission===Permissions.COURT_REQUEST_RESPOND&&user.id===responderId)),
  };
  const access={
    assertCanAccessResource:async(user:AuthenticatedUser,id:string)=>{
      if(id!==caseA||user.id===strangerId||(user.id===responderId&&!responderCaseAccess))throw new ForbiddenException('Restricted matter');
    },
    canAccessResource:async(user:AuthenticatedUser,id:string)=>
      (id===caseA&&user.id!==strangerId&&(user.id!==responderId||responderCaseAccess))||(id===reportId&&(user.id===responderId||(user.id===requesterId&&requesterReportAccess)))||(id===documentId&&user.id===responderId),
  };
  const audit=new AuditService(database);
  const service=new CourtRequestsService(database,authz as any,access as any,audit);
  try {
    await db.insert(users).values([requester,responder,stranger].map(x=>({
      id:x.id,email:x.email,displayName:x.displayName,
    })));
    await db.insert(events).values([
      {id:eventA,name:'Legal Test A',slug:eventA},
      {id:eventB,name:'Legal Test B',slug:eventB},
    ]);
    await db.insert(organizationalUnits).values([
      {id:unitId,eventId:eventA,name:'Expert Office',slug:'expert'},
      {id:wrongUnitId,eventId:eventB,name:'Other Expert Office',slug:'other-expert'},
      {id:otherUnit,eventId:eventA,name:'Second Office',slug:'second-office'},
    ]);
    await db.insert(resources).values([
      {id:caseA,eventId:eventA,resourceType:'court_case'},
      {id:otherResource,eventId:eventB,resourceType:'document'},
      {id:reportId,eventId:eventA,resourceType:'forensic_analysis'},
      {id:documentId,eventId:eventA,resourceType:'document'},
    ]);
    await db.insert(forensicAnalyses).values({id:reportId,eventId:eventA,analysisNumber:'FOR-001',status:'COMPLETED',conclusion:'Fixture conclusion'});
    await db.insert(courtCases).values({
      id:caseA,eventId:eventA,courtCaseNumber:'CRT-001',title:'Protected Court Matter',
    });
    await db.insert(eventMemberships).values({
      id:memberId,eventId:eventA,userId:responderId,status:'ACTIVE',
    });
    await db.insert(membershipUnitAssignments).values({
      id:generateId(),membershipId:memberId,unitId,
    });
    await db.insert(roles).values({
      id:responderRoleId,eventId:eventA,name:'Expert responder',slug:'expert-responder',
    });
    await db.insert(rolePermissions).values([Permissions.COURT_REQUEST_READ,Permissions.COURT_REQUEST_RESPOND].map(permissionKey=>({id:generateId(),roleId:responderRoleId,permissionKey,scope:PermissionScopes.EVENT})));
    await db.insert(roleAssignments).values({
      id:generateId(),roleId:responderRoleId,membershipId:memberId,unitId,
    });
    const input={
      kind:'FORENSIC_REPORT' as const,subject:'Independent expert assessment',
      details:'Please assess the submitted simulated evidence.',
    };
    await assert.rejects(()=>service.create(eventA,caseA,{
      ...input,requestedFromUnitId:wrongUnitId,
    },requester),BadRequestException);
    await assert.rejects(()=>service.create(eventB,caseA,input,requester),NotFoundException);
    const created=await service.create(eventA,caseA,{
      ...input,requestedFromUnitId:unitId,
    },requester);
    assert.equal(created.status,'OPEN');
    const work=(user:AuthenticatedUser,view:'personal'|'requested',event=eventA)=>listCourtWork(db,authz as any,access as any,event,user,view);
    assert.deepEqual((await work(responder,'personal')).map(x=>x.id),[created.id]);
    assert.deepEqual((await work(requester,'requested')).map(x=>[x.id,x.href]),[[created.id,`/events/${eventA}/court/${caseA}?tab=requests&request=${created.id}`]]);
    assert.equal((await work(responder,'requested')).length,0);
    assert.equal((await work(requester,'personal')).length,0);
    assert.equal((await work(stranger,'personal')).length,0);
    assert.equal((await work(responder,'personal',eventB)).length,0);
    await db.delete(membershipUnitAssignments).where(eq(membershipUnitAssignments.membershipId,memberId));
    assert.equal((await work(responder,'personal')).length,0);
    await db.insert(membershipUnitAssignments).values({id:generateId(),membershipId:memberId,unitId});
    const newAlerts=await db.select().from(notifications).where(eq(notifications.eventId,eventA));
    assert.equal(newAlerts.filter(row=>row.type==='COURT_REQUEST_CREATED').length,1);
    assert.equal(newAlerts[0]?.userId,responderId);
    assert.deepEqual(newAlerts[0]?.templateParams,{});
    assert.equal(newAlerts[0]?.actionUrl,'/events/'+eventA+'/legal-requests?request='+created.id);
    // Exercise the production notification ACL, not the mocked court service ACL.
    await db.insert(rolePermissions).values([Permissions.COURT_READ].map(permissionKey=>({id:generateId(),roleId:responderRoleId,permissionKey,scope:PermissionScopes.EVENT})));
    const inbox=new NotificationsService(database,{} as never,{} as never,{} as never,new AuthorizationService(database));
    const noticeId=newAlerts[0]!.id;
    assert.ok((await inbox.getNotifications(responderId,eventA)).newItems.some(x=>x.id===noticeId));
    const unrelatedId=generateId();
    await db.insert(notifications).values({id:unrelatedId,userId:responderId,eventId:eventA,type:'COURT_REQUEST_CREATED',templateKey:'court.request.created',resourceId:caseA,sourceEventId:generateId()});
    assert.ok(!(await inbox.getNotifications(responderId,eventA)).newItems.some(x=>x.id===unrelatedId));
    assert.equal((await inbox.markAllRead(responderId,eventA)).updatedCount,1);
    const [hiddenNotice]=await db.select().from(notifications).where(eq(notifications.id,unrelatedId));
    assert.equal(hiddenNotice?.readAt,null);
    await inbox.markRead(noticeId,responderId,false);
    await db.delete(membershipUnitAssignments).where(eq(membershipUnitAssignments.membershipId,memberId));
    try{
      assert.ok(!(await inbox.getNotifications(responderId,eventA)).newItems.some(x=>x.id===noticeId));
      await assert.rejects(inbox.markRead(noticeId,responderId),NotFoundException);
      await assert.rejects(inbox.dismiss(noticeId,responderId),NotFoundException);
    }finally{await db.insert(membershipUnitAssignments).values({id:generateId(),membershipId:memberId,unitId});}
    await db.delete(notifications).where(eq(notifications.id,unrelatedId));
    assert.equal((await service.list(eventA,caseA,requester)).length,1);
    assert.equal((await service.list(eventA,caseA,responder)).length,1);
    await db.update(organizationalUnits).set({archivedAt:new Date()}).where(eq(organizationalUnits.id,unitId));
    try {
      assert.equal((await work(responder,'personal')).length,0);
      assert.equal((await service.list(eventA,caseA,responder)).length,0);
      assert.equal((await service.listEvent(eventA,responder)).length,0);
      assert.equal((await service.list(eventA,caseA,requester)).length,1,'Requester retains historical oversight');
      await assert.rejects(()=>service.reply(eventA,caseA,created.id,{
        expectedRevision:1,status:'IN_PROGRESS',response:'Archived recipient must not respond',
      },responder),ForbiddenException);
      const [unchanged]=await db.select().from(courtRequests).where(eq(courtRequests.id,created.id));
      assert.equal(unchanged?.revision,1);
      assert.equal(unchanged?.status,'OPEN');
    } finally {await db.update(organizationalUnits).set({archivedAt:null}).where(eq(organizationalUnits.id,unitId));}
    assert.equal((await service.list(eventA,caseA,responder)).length,1);
    responderCaseAccess=false;
    await assert.rejects(service.list(eventA,caseA,responder),ForbiddenException);
    const assigned=(await service.listEvent(eventA,responder))[0]!;
    assert.equal(assigned.id,created.id);assert.equal(assigned.canOpenCase,false);assert.equal(assigned.canRespond,true);
    assert.equal((await work(responder,'personal'))[0]?.identifier,'—');
    assert.equal((await work(responder,'personal'))[0]?.href,'/events/'+eventA+'/legal-requests?request='+created.id);
    await assert.rejects(service.replyAssigned(eventA,created.id,{expectedRevision:1,status:'IN_PROGRESS',response:'Unauthorized response'},stranger),ForbiddenException);
    await db.delete(membershipUnitAssignments).where(eq(membershipUnitAssignments.membershipId,memberId));
    try{assert.equal((await service.listEvent(eventA,responder)).length,0);await assert.rejects(service.replyAssigned(eventA,created.id,{expectedRevision:1,status:'IN_PROGRESS',response:'Revoked membership'},responder),NotFoundException);}finally{await db.insert(membershipUnitAssignments).values({id:generateId(),membershipId:memberId,unitId});}
    // Membership in a second unit alone does not carry the first unit's role.
    await db.insert(membershipUnitAssignments).values({id:generateId(),membershipId:memberId,unitId:otherUnit});
    const other=await service.create(eventA,caseA,{...input,requestedFromUnitId:otherUnit},requester);
    assert.ok(!(await service.listEvent(eventA,responder)).some(x=>x.id===other.id));
    assert.ok(!(await work(responder,'personal')).some(x=>x.id===other.id));
    await assert.rejects(service.replyAssigned(eventA,other.id,{expectedRevision:1,status:'IN_PROGRESS',response:'Wrong unit'},responder),NotFoundException);
    // Put both older requests beyond the default window without granting case access.
    const newer = Array.from({ length: 300 }, () => ({
      ...input, id: generateId(), eventId: eventA, courtCaseId: caseA, requestedByUserId: requesterId,
      requestedFromUnitId: otherUnit, createdAt: new Date(Date.now() + 60_000),
    }));
    await db.insert(courtRequests).values(newer);
    try {
      assert.equal((await service.listEvent(eventA, responder)).length, 0);
      const addressed = await service.listEvent(eventA, responder, created.id);
      assert.deepEqual(addressed.map(row => [row.id, row.canOpenCase]), [[created.id, false]]);
      assert.equal((await service.listEvent(eventA, responder, other.id)).length, 0);
    } finally {
      await db.delete(courtRequests).where(inArray(courtRequests.id, newer.map(row => row.id)));
    }
    await db.delete(courtRequests).where(eq(courtRequests.id,other.id));
    await db.delete(membershipUnitAssignments).where(and(eq(membershipUnitAssignments.membershipId,memberId),eq(membershipUnitAssignments.unitId,otherUnit)));
    responderCaseAccess=true;
    await db.update(courtCases).set({status:'CLOSED'}).where(eq(courtCases.id,caseA));
    try{
      const closedReply={expectedRevision:1,status:'IN_PROGRESS' as const,response:'Closed matter'};
      await assert.rejects(service.replyAssigned(eventA,created.id,closedReply,responder),ConflictException);
      await assert.rejects(service.reply(eventA,caseA,created.id,closedReply,responder),ConflictException);
    }finally{await db.update(courtCases).set({status:'PREPARATION'}).where(eq(courtCases.id,caseA));}

    await assert.rejects(()=>service.reply(eventA,caseA,created.id,{
      expectedRevision:1,status:'FULFILLED',response:'Unauthorised reply',
    },requester),ForbiddenException);
    await assert.rejects(()=>service.reply(eventB,caseA,created.id,{
      expectedRevision:1,status:'FULFILLED',response:'Wrong exercise',
    },responder),NotFoundException);
    await assert.rejects(()=>service.reply(eventA,caseA,created.id,{
      expectedRevision:1,status:'FULFILLED',response:'Wrong evidence',
      linkedResourceId:otherResource,
    },responder),NotFoundException);
    responderCaseAccess=false;
    const progress=await service.replyAssigned(eventA,created.id,{
      expectedRevision:1,status:'IN_PROGRESS',response:'Expert team is preparing the report.',
    },responder);
    assert.equal(progress.revision,2);
    responderCaseAccess=true;
    assert.equal(progress.history.length,1);
    assert.equal(progress.history[0]?.status,'IN_PROGRESS');
    await assert.rejects(()=>service.reply(eventA,caseA,created.id,{
      expectedRevision:1,status:'DECLINED',response:'Stale pending update.',
    },responder),ConflictException);
    const deliver={expectedRevision:2,status:'FULFILLED' as const,response:'Signed simulated expert opinion.',linkedResourceId:reportId};
    await assert.rejects(()=>service.reply(eventA,caseA,created.id,{...deliver,linkedResourceId:documentId},responder),BadRequestException);
    await assert.rejects(()=>service.reply(eventA,caseA,created.id,deliver,responder),BadRequestException);
    await db.update(forensicAnalyses).set({status:'APPROVED',approvedAt:new Date()}).where(eq(forensicAnalyses.id,reportId));
    const [rev1]=await db.insert(analysisReportRevisions).values({
      id:generateId(),eventId:eventA,analysisType:'forensic_analysis',analysisId:reportId,
      revisionNumber:1,status:'ACTIVE',approvedAt:new Date(),
      snapshot:{analysisNumber:'FOR-001',conclusion:'Fixture conclusion v1'},legacyUntracked:false,
    }).returning();
    await assert.rejects(()=>service.reply(eventA,caseA,created.id,deliver,responder),ForbiddenException);
    requesterReportAccess=true;
    // Authorized picker returns the approved report with its active revision without raw UUID entry
    const pickable=await service.listLinkableResources(eventA,responder,'FORENSIC_REPORT','FOR-001');
    assert.equal(pickable.length,1);
    assert.equal(pickable[0]?.id,reportId);
    assert.equal(pickable[0]?.revisionId,rev1!.id);
    assert.equal(pickable[0]?.revisionNumber,1);
    responderCaseAccess=false;
    const returned=await service.replyAssigned(eventA,created.id,{
      expectedRevision:2,status:'FULFILLED',response:'Signed simulated expert opinion.',linkedResourceId:reportId,
    },responder);
    assert.equal(returned.revision,3);
    assert.equal(returned.linkedRevisionId,rev1!.id);
    // Later supersede/re-approval as v2 MUST preserve pinned v1 on the submitted legal request
    await db.update(analysisReportRevisions).set({status:'SUPERSEDED'}).where(eq(analysisReportRevisions.id,rev1!.id));
    const [rev2]=await db.insert(analysisReportRevisions).values({
      id:generateId(),eventId:eventA,analysisType:'forensic_analysis',analysisId:reportId,
      revisionNumber:2,status:'ACTIVE',approvedAt:new Date(),
      snapshot:{analysisNumber:'FOR-001',conclusion:'Fixture conclusion v2'},legacyUntracked:false,
    }).returning();
    const afterUpdate=(await service.list(eventA,caseA,requester))[0]!;
    assert.equal(afterUpdate.linkedRevisionId,rev1!.id);
    assert.equal(afterUpdate.linkedResource?.linkedRevisionNumber,1);
    assert.equal(afterUpdate.linkedResource?.linkedRevisionStatus,'SUPERSEDED');
    assert.equal(afterUpdate.linkedResource?.currentActiveRevisionId,rev2!.id);
    assert.equal(afterUpdate.linkedResource?.currentActiveRevisionNumber,2);
    responderCaseAccess=true;
    assert.equal((await work(responder,'personal')).length,0);
    assert.deepEqual((await work(requester,'requested')).map(x=>[x.id,x.status,x.href]),[[created.id,'FULFILLED',`/events/${eventA}/court/${caseA}?tab=requests&request=${created.id}`]]);
    assert.deepEqual(returned.history.map(x=>x.status),['IN_PROGRESS','FULFILLED']);
    assert.equal(returned.history[0]?.response,'Expert team is preparing the report.');
    assert.equal(returned.respondedByUserId,responderId);
    assert.equal((await service.list(eventA,caseA,requester))[0]?.linkedResourceId,reportId);
    requesterReportAccess=false;
    const redacted=(await service.list(eventA,caseA,requester))[0]!;
    assert.equal(redacted.linkedResourceId,null);assert.equal(redacted.linkedRevisionId,null);assert.equal(redacted.history.at(-1)?.linkedResourceId,null);
    const replyAlerts=await db.select().from(notifications).where(eq(notifications.eventId,eventA));
    const respondedAlerts=replyAlerts.filter(row=>row.type==='COURT_REQUEST_RESPONDED');
    assert.equal(respondedAlerts.length,2);
    assert.ok(respondedAlerts.every(row=>row.userId===requesterId));
    assert.ok(respondedAlerts.every(row=>row.actionUrl===`/events/${eventA}/court/${caseA}?tab=requests&request=${created.id}`));
    await assert.rejects(()=>service.reply(eventA,caseA,created.id,{
      expectedRevision:1,status:'FULFILLED',response:'Late, stale response.',
    },responder),ConflictException);
    assert.equal((await db.select().from(courtRequests)
      .where(and(eq(courtRequests.eventId,eventA),eq(courtRequests.id,created.id)))).length,1);
  } finally {
    await db.delete(events).where(eq(events.id,eventA)).catch(()=>undefined);
    await db.delete(events).where(eq(events.id,eventB)).catch(()=>undefined);
    await db.delete(users).where(eq(users.id,requesterId)).catch(()=>undefined);
    await db.delete(users).where(eq(users.id,responderId)).catch(()=>undefined);
    await db.delete(users).where(eq(users.id,strangerId)).catch(()=>undefined);
    await closeDatabaseConnection();
  }
});
