import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { getDbClient, closeDatabaseConnection, users, events, eventMemberships, roles,
  roleAssignments, rolePermissions, resources, persons, resourceRelationships, auditEvents } from '@cyris/db';
import { generateId, Permissions, type PermissionKey } from '@cyris/shared';
import { DatabaseService } from '../modules/database/database.service.js';
import { AuthorizationService } from '../modules/authorization/authorization.service.js';
import { ResourceAccessService } from '../modules/resources/resource-access.service.js';
import { ResourceService } from '../modules/resources/resource.service.js';
import { AuditService } from '../modules/audit/audit.service.js';
import { ActivityService } from '../modules/resources/activity.service.js';
import { SearchIndexerService } from '../modules/search/search-indexer.service.js';
import { ResourcesController } from '../modules/resources/resources.controller.js';
import { RootResourcesController } from '../modules/resources/root-resources.controller.js';
import type { AuthenticatedUser } from '../modules/auth/session.service.js';
import { requireVerifiedIsolatedDatabase } from './isolated-postgres-harness.js';

const url = requireVerifiedIsolatedDatabase();
test('relationship authorization and exercise integrity against isolated PostgreSQL', {
  skip: !url && 'Requires explicitly isolated local PostgreSQL',
}, async (t) => {
  const db = getDbClient({url:url!,max:5});
  const database = {client:db} as DatabaseService;
  const auth = new AuthorizationService(database);
  const access = new ResourceAccessService(database,auth);
  const audit = new AuditService(database);
  const activity = new ActivityService(database,auth,access);
  const registry = new ResourceService(database,audit,activity,new SearchIndexerService(database,{} as never));
  const root = new RootResourcesController(registry,access);
  const scoped = new ResourcesController(registry,activity,access);
  const [a,b,a1,a2,privateA,b1,b2,badA,badB] = Array.from({length:9},()=>generateId()) as [string,string,string,string,string,string,string,string,string];
  const principal=(name:string):AuthenticatedUser=>({id:generateId(),email:`${generateId()}@example.invalid`,displayName:name,status:'ACTIVE'});
  const manager=principal('Relationship manager'),reader=principal('Relationship reader'),outsider=principal('Unrelated user');
  const grant=async (user:AuthenticatedUser,eventId:string,keys:PermissionKey[])=>{
    const membershipId=generateId(),roleId=generateId();
    await db.insert(eventMemberships).values({id:membershipId,eventId,userId:user.id,status:'ACTIVE'});
    await db.insert(roles).values({id:roleId,eventId,name:roleId,slug:roleId});
    await db.insert(rolePermissions).values(keys.map(permissionKey=>({roleId,permissionKey,scope:'EVENT'})));
    await db.insert(roleAssignments).values({roleId,membershipId});
  };
  const payload=(targetResourceId:string)=>({targetResourceId,relationshipType:'RELATED_TO'});
  const ids=(rows:{id:string}[])=>rows.map(row=>row.id).sort();
  const snapshot=async()=>({
    edges:(await db.select().from(resourceRelationships).where(inArray(resourceRelationships.eventId,[a,b]))).sort((x,y)=>x.id.localeCompare(y.id)),
    audits:ids(await db.select({id:auditEvents.id}).from(auditEvents).where(inArray(auditEvents.eventId,[a,b]))),
  });
  try {
    await db.insert(users).values([manager,reader,outsider]);
    await db.insert(events).values([{id:a,slug:a,name:'Relationship A'},{id:b,slug:b,name:'Relationship B'}]);
    const read=[Permissions.EVENT_READ,Permissions.REGISTRY_READ];
    await grant(manager,a,[...read,Permissions.REGISTRY_RELATIONSHIP_MANAGE]);
    await grant(manager,b,[...read,Permissions.REGISTRY_RELATIONSHIP_MANAGE]);
    await grant(reader,a,read);
    await db.insert(resources).values([
      {id:a1,eventId:a,resourceType:'person'},{id:a2,eventId:a,resourceType:'person'},
      {id:privateA,eventId:a,resourceType:'person',visibility:'RESTRICTED',ownerUserId:manager.id},
      {id:b1,eventId:b,resourceType:'person'},{id:b2,eventId:b,resourceType:'person'},
    ]);
    await db.insert(persons).values([a1,a2,privateA,b1,b2].map(id=>({id,displayName:'Synthetic '+id})));
    const publicLink=await root.createRelationship(a1,payload(a2),manager);
    const privateLink=await scoped.createRelationship(a,a1,payload(privateA),manager);
    const foreignLink=await root.createRelationship(b1,payload(b2),manager);
    // Simulate inconsistent legacy rows: the database has independent endpoint FKs.
    await db.insert(resourceRelationships).values([
      {id:badA,eventId:a,sourceResourceId:a1,targetResourceId:b1,relationshipType:'LEGACY_LINK'},
      {id:badB,eventId:b,sourceResourceId:a1,targetResourceId:a2,relationshipType:'LEGACY_LINK'},
    ]);
    await t.test('both relationship endpoints require read access and belong to the same exercise',async()=>{
      assert.deepEqual(ids(await root.listRelationships(a1,reader)),[publicLink.id]);
      assert.deepEqual(ids(await scoped.listRelationships(a1,a,reader)),[publicLink.id]);
      assert.deepEqual(ids(await scoped.listEventRelationships(a,reader)),[publicLink.id]);
      assert.deepEqual(ids(await root.listRelationships(a1,manager)),ids([publicLink,privateLink]));
      assert.deepEqual(ids(await scoped.listEventRelationships(a,manager)),ids([publicLink,privateLink]));
      assert.deepEqual(ids(await scoped.listEventRelationships(b,manager)),[foreignLink.id]);
      assert.deepEqual(ids(await root.listRelationships(b1,manager)),[foreignLink.id]);
      await assert.rejects(root.listRelationships(privateA,reader),ForbiddenException);
      await assert.rejects(root.listRelationships(a1,outsider),ForbiddenException);
      await assert.rejects(scoped.listRelationships(a1,b,manager),NotFoundException);
      assert.equal(await registry.getRelationship(badA),null);
      assert.equal(await registry.getRelationship(badB),null);
    });
    await t.test('cross-exercise creation is rejected without graph or audit mutation',async()=>{
      const before=await snapshot();
      await assert.rejects(root.createRelationship(a1,payload(b1),manager),BadRequestException);
      await assert.rejects(scoped.createRelationship(a,a1,payload(b1),manager),BadRequestException);
      await assert.rejects(scoped.createRelationship(b,a1,payload(a2),manager),BadRequestException);
      assert.deepEqual(await snapshot(),before);
    });
    await t.test('read-only and unrelated users cannot create or remove relationships',async()=>{
      const before=await snapshot();
      await assert.rejects(root.createRelationship(a2,payload(a1),reader),ForbiddenException);
      await assert.rejects(scoped.createRelationship(a,a2,payload(a1),reader),ForbiddenException);
      await assert.rejects(scoped.removeRelationship(a,publicLink.id,reader),ForbiddenException);
      await assert.rejects(root.createRelationship(a2,payload(a1),outsider),ForbiddenException);
      await assert.rejects(scoped.removeRelationship(a,publicLink.id,outsider),ForbiddenException);
      assert.deepEqual(await snapshot(),before);
    });
    await t.test('authorized removal preserves historical row and other exercises',async()=>{
      const before=await snapshot();
      await assert.rejects(scoped.removeRelationship(b,publicLink.id,manager),NotFoundException);
      await assert.rejects(scoped.removeRelationship(a,badA,manager),NotFoundException);
      await assert.rejects(scoped.removeRelationship(b,badB,manager),NotFoundException);
      assert.deepEqual(await snapshot(),before);
      assert.deepEqual(await scoped.removeRelationship(a,publicLink.id,manager),{success:true});
      const [removed]=await db.select().from(resourceRelationships).where(eq(resourceRelationships.id,publicLink.id));
      assert.ok(removed?.removedAt);
      assert.equal(await registry.getRelationship(publicLink.id),null);
      assert.deepEqual(ids(await root.listRelationships(a1,reader)),[]);
      assert.deepEqual(ids(await root.listRelationships(a1,manager)),[privateLink.id]);
      assert.deepEqual(ids(await scoped.listEventRelationships(b,manager)),[foreignLink.id]);
      const auditRows=await db.select().from(auditEvents).where(and(eq(auditEvents.eventId,a),eq(auditEvents.action,'relationship.removed'),eq(auditEvents.resourceId,publicLink.id)));
      assert.equal(auditRows.length,1);
      await assert.rejects(scoped.removeRelationship(a,publicLink.id,manager),NotFoundException);
    });
  } finally { await closeDatabaseConnection(); }
});
