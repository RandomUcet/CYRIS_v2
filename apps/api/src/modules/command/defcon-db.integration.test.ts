import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { eq, and, sql } from 'drizzle-orm';
import { getDbClient, closeDatabaseConnection, users, events, eventMemberships,
  roles, rolePermissions, roleAssignments, commandDefconStates, notifications, auditEvents, outboxEvents } from '@cyris/db';
import { generateId, Permissions } from '@cyris/shared';
import { CommandService } from './command.service.js';
import { CommandController } from './command.controller.js';
import { AuditService } from '../audit/audit.service.js';
import { AuthorizationService } from '../authorization/authorization.service.js';
import type { DatabaseService } from '../database/database.service.js';
import type { AuthenticatedUser } from '../auth/session.service.js';
import { requireVerifiedIsolatedDatabase } from '../../regression/isolated-postgres-harness.js';

const url=requireVerifiedIsolatedDatabase();
test('DEFCON database concurrency, event isolation and atomic rollback', {
  skip: !url && 'Requires explicitly isolated local PostgreSQL',
}, async(t)=>{
  const db=getDbClient({url:url!,max:8});
  const database={client:db} as DatabaseService;
  const auth=new AuthorizationService(database);
  const audit=new AuditService(database);
  const makeController=(writer:AuditService)=>new CommandController(new CommandService(
    database,null!,null!,null!,null!,writer,null!,null!,auth));
  const command=makeController(audit);
  const [a,b]=[generateId(),generateId()];
  const user=(label:string):AuthenticatedUser=>({id:generateId(),email:`${generateId()}@example.invalid`,displayName:label,status:'ACTIVE'});
  const alice=user('Command A'),bob=user('Command B'),participant=user('Participant A');
  const grant=async(eventId:string,principal:AuthenticatedUser,staff:boolean)=>{
    const membershipId=generateId();
    await db.insert(eventMemberships).values({id:membershipId,eventId,userId:principal.id,status:'ACTIVE'});
    if(!staff)return;
    const roleId=generateId();
    await db.insert(roles).values({id:roleId,eventId,name:roleId,slug:roleId});
    await db.insert(rolePermissions).values([Permissions.COMMAND_READ,Permissions.COMMAND_DEFCON_CHANGE].map(permissionKey=>({roleId,permissionKey,scope:'EVENT'})));
    await db.insert(roleAssignments).values({roleId,membershipId});
  };
  const change=(expectedRevision:number,level:2|3|4|5,reason:string)=>({level,expectedRevision,reason,publicMessage:'Synthetic public '+reason});
  const snapshot=async(eventId:string)=>({
    states:await db.select().from(commandDefconStates).where(eq(commandDefconStates.eventId,eventId)),
    notices:(await db.select().from(notifications).where(eq(notifications.eventId,eventId))).sort((x,y)=>x.id.localeCompare(y.id)),
    audits:(await db.select().from(auditEvents).where(and(eq(auditEvents.eventId,eventId),eq(auditEvents.action,'command.defcon.changed')))).sort((x,y)=>x.id.localeCompare(y.id)),
    outbox:(await db.select().from(outboxEvents).where(and(eq(outboxEvents.eventType,'audit.archival'),sql`${outboxEvents.payload}->>'eventId' = ${eventId}`,sql`${outboxEvents.payload}->>'action' = 'command.defcon.changed'`))).sort((x,y)=>x.id.localeCompare(y.id)),
  });
  const race=async(eventId:string,revision:number,principal:AuthenticatedUser)=>{
    const outcomes=await Promise.allSettled([
      command.changeDefcon(eventId,change(revision,2,`First synthetic change at revision ${revision}`),principal),
      command.changeDefcon(eventId,change(revision,4,`Second synthetic change at revision ${revision}`),principal),
    ]);
    const successes=outcomes.filter(x=>x.status==='fulfilled');
    const failures=outcomes.filter(x=>x.status==='rejected');
    assert.equal(successes.length,1);
    assert.equal(failures.length,1);
    assert.ok(failures[0]?.reason instanceof ConflictException);
    return command.getDefcon(eventId,principal);
  };
  try{
    await db.insert(events).values([{id:a,name:'DEFCON A',slug:a},{id:b,name:'DEFCON B',slug:b}]);
    await db.insert(users).values([alice,bob,participant]);
    await grant(a,alice,true);await grant(b,bob,true);await grant(a,participant,false);
    await t.test('independent concurrent initializations and revisions admit exactly one writer',async()=>{
      const initial=await race(a,0,alice);
      assert.equal(initial.revision,1);
      const first=await snapshot(a);
      assert.equal(first.audits.length,1);assert.equal(first.outbox.length,1);assert.equal(first.notices.length,2);
      const next=await race(a,1,alice);
      assert.equal(next.revision,2);
      const final=await snapshot(a);
      assert.equal(final.audits.length,2);assert.equal(final.outbox.length,2);
      assert.equal(final.notices.length,4);
      assert.equal(final.states[0]?.level,next.level);
      assert.equal(final.states[0]?.publicRevision,2);
      assert.deepEqual(final.notices.map(n=>n.userId).sort(),[alice.id,alice.id,participant.id,participant.id].sort());
      assert.equal((await snapshot(b)).states.length,0);
    });
    await t.test('read/write controller paths preserve exercise boundaries',async()=>{
      await command.changeDefcon(b,change(0,5,'Independent exercise'),bob);
      const beforeA=await snapshot(a),beforeB=await snapshot(b);
      await assert.rejects(command.getDefcon(b,alice),ForbiddenException);
      await assert.rejects(command.getReadiness(b,alice),ForbiddenException);
      await assert.rejects(command.changeDefcon(b,change(1,3,'Forbidden change'),alice),ForbiddenException);
      await assert.rejects(command.changeDefcon(a,change(2,3,'Forbidden change'),bob),ForbiddenException);
      await assert.rejects(command.getDefcon(a,participant),ForbiddenException);
      await assert.rejects(command.changeDefcon(a,change(2,3,'Forbidden change'),participant),ForbiddenException);
      const publicView=await command.getReadiness(a,participant);
      assert.equal(publicView.eventId,a);
      assert.equal(publicView.revision,2);
      assert.equal('reason' in publicView,false);
      assert.equal('history' in publicView,false);
      assert.deepEqual(await snapshot(a),beforeA);assert.deepEqual(await snapshot(b),beforeB);
    });
    await t.test('failure after real audit and outbox writes rolls back state, notices, audit and outbox',async()=>{
      const beforeA=await snapshot(a),beforeB=await snapshot(b);
      const failingAudit=new AuditService(database);
      const original=failingAudit.record.bind(failingAudit);
      const failure=new Error('Injected failure after audit archival write');
      let reached=false;
      failingAudit.record=async(params)=>{
        const id=await original(params);
        if(params.action==='command.defcon.changed'){reached=true;throw failure;}
        return id;
      };
      await assert.rejects(makeController(failingAudit).changeDefcon(a,change(2,3,'Rollback fixture'),alice),error=>error===failure);
      assert.equal(reached,true);
      assert.deepEqual(await snapshot(a),beforeA);assert.deepEqual(await snapshot(b),beforeB);
      const retried=await command.changeDefcon(a,change(2,3,'Successful retry'),alice);
      assert.equal(retried.revision,3);
      const final=await snapshot(a);
      assert.equal(final.audits.length,3);assert.equal(final.outbox.length,3);assert.equal(final.notices.length,6);
      assert.deepEqual(await snapshot(b),beforeB);
    });
  }finally{await closeDatabaseConnection();}
});
