import 'reflect-metadata';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException } from '@nestjs/common';
import { inArray } from 'drizzle-orm';
import { SupportInboxQuerySchema } from '@cyris/contracts';
import {
  closeDatabaseConnection, eventMemberships, events, getDbClient,
  roleAssignments, rolePermissions, roles, supportRequests, users,
} from '@cyris/db';
import { generateId, Permissions } from '@cyris/shared';
import { AuditService } from '../modules/audit/audit.service.js';
import type { AuthenticatedUser } from '../modules/auth/session.service.js';
import { AuthorizationService } from '../modules/authorization/authorization.service.js';
import type { DatabaseService } from '../modules/database/database.service.js';
import { SupportService } from '../modules/support/support.service.js';
import { requireVerifiedIsolatedDatabase } from './isolated-postgres-harness.js';

const databaseUrl = requireVerifiedIsolatedDatabase();

describe('Support request search and filtering contract', () => {
  it('accepts permitted category and bounded plain-text search', () => {
    const parsed = SupportInboxQuerySchema.parse({
      page: '2', status: 'OPEN', category: 'TECHNICAL', queue: 'UNASSIGNED', q: ' lost access ',
    });
    assert.deepEqual(parsed, { page: 2, status: 'OPEN', category: 'TECHNICAL', queue: 'UNASSIGNED', q: 'lost access' });
  });
  it('rejects malformed, oversized, and cross-domain query values', () => {
    for (const candidate of [
      { category: 'ADMIN' }, { q: 'x' }, { q: 'x'.repeat(81) },
      { page: '0' }, { status: 'UNASSIGNED' }, { queue: 'OTHER' },
    ]) {
      assert.equal(SupportInboxQuerySchema.safeParse(candidate).success, false);
    }
  });
  it('keeps old clients valid without optional filters', () => {
    assert.ok(SupportInboxQuerySchema.safeParse({ page: '1' }).success);
    assert.ok(SupportInboxQuerySchema.safeParse({}).success);
  });
});

it('counts and pages active and assigned requests within the authorized operation', {
  skip: databaseUrl ? false : 'Requires explicitly isolated local PostgreSQL',
}, async () => {
  const db = getDbClient({ url: databaseUrl! });
  const database = { client: db } as DatabaseService;
  const service = new SupportService(database, new AuthorizationService(database), new AuditService(database));
  const eventId = generateId();
  const foreignId = generateId();
  const managerRoleId = generateId();
  const managerMembershipId = generateId();
  const makeUser = (displayName: string): AuthenticatedUser => ({
    id: generateId(), email: `${generateId()}@example.invalid`, displayName, status: 'ACTIVE',
  });
  const manager = makeUser('Support manager');
  const participant = makeUser('Support participant');
  const other = makeUser('Independent responder');
  const baseThread = { eventId, requesterId: participant.id, category: 'TECHNICAL', assignedToUserId: manager.id };
  const oldest = { ...baseThread, id: generateId(), subject: 'Urgent radio queue', status: 'OPEN', updatedAt: new Date('2026-03-01T08:00:00Z') };
  const closed = { ...baseThread, id: generateId(), subject: 'Closed radio queue', status: 'RESOLVED' };
  const notMine = { ...baseThread, id: generateId(), requesterId: other.id, assignedToUserId: other.id, subject: 'Other open request', status: 'OPEN' };
  const foreign = { ...baseThread, id: generateId(), eventId: foreignId, subject: 'Foreign request', status: 'OPEN' };
  try {
    await db.insert(events).values([
      { id: eventId, slug: `support-${eventId}`, name: 'Support workflow' },
      { id: foreignId, slug: `support-${foreignId}`, name: 'Independent operation' },
    ]);
    await db.insert(users).values([manager, participant, other]);
    await db.insert(eventMemberships).values([
      { id: managerMembershipId, eventId, userId: manager.id },
      { eventId, userId: participant.id },
    ]);
    await db.insert(roles).values({ id: managerRoleId, eventId, name: 'Support managers', slug: 'support-manager' });
    await db.insert(rolePermissions).values({ roleId: managerRoleId, permissionKey: Permissions.SCENARIO_MANAGE, scope: 'EVENT' });
    await db.insert(roleAssignments).values({ roleId: managerRoleId, membershipId: managerMembershipId });
    await db.insert(supportRequests).values([
      oldest, closed, notMine, foreign,
      ...Array.from({ length: 25 }, (_, index) => ({
        ...baseThread, subject: `Routine radio queue ${index}`, status: 'ANSWERED',
      })),
    ]);

    const active = await service.list(eventId, manager, { queue: 'ACTIVE', page: 1 });
    const assigned = await service.list(eventId, manager, { queue: 'ASSIGNED_TO_ME', page: 1, threadId: closed.id });
    const assignedSecondPage = await service.list(eventId, manager, { queue: 'ASSIGNED_TO_ME', page: 2 });
    assert.equal(active.total, 27);
    assert.equal(active.threads[0]?.id, oldest.id);
    assert.ok(active.threads.some(thread => thread.id === notMine.id));
    assert.equal(assigned.total, 26);
    assert.equal(assigned.threads.length, 25);
    assert.equal(assignedSecondPage.threads.length, 1);
    assert.equal(assigned.waiting, 2);
    assert.equal(assigned.queueRevision, active.queueRevision);
    assert.equal(assigned.selectedThread?.id, closed.id);
    assert.ok([...assigned.threads, ...assignedSecondPage.threads]
      .every(thread => thread.assignedToUserId === manager.id && thread.status !== 'RESOLVED' && thread.eventId === eventId));
    assert.equal((await service.list(eventId, manager, { queue: 'ASSIGNED_TO_ME', q: 'Urgent radio', category: 'TECHNICAL', page: 1 })).total, 1);
    assert.equal((await service.list(eventId, manager, { queue: 'ASSIGNED_TO_ME', status: 'OPEN', page: 1 })).total, 1);
    assert.ok((await service.list(eventId, manager)).threads.some(thread => thread.id === closed.id));

    await assert.rejects(service.list(eventId, participant, { queue: 'ASSIGNED_TO_ME' }), ForbiddenException);
    const triage = { ...baseThread, id: generateId(), assignedToUserId: null, subject: 'Unassigned technical request', status: 'OPEN' };
    await db.insert(supportRequests).values([
      triage,
      { ...triage, id: generateId(), subject: 'Unassigned already resolved', status: 'RESOLVED' },
      { ...triage, id: generateId(), eventId: foreignId, subject: 'Foreign unassigned request' },
    ]);
    const unassigned = await service.list(eventId, manager, { queue: 'UNASSIGNED', page: 1, category: 'TECHNICAL' });
    assert.equal(unassigned.total, 1);
    assert.deepEqual(unassigned.threads.map(thread => thread.id), [triage.id]);
    await assert.rejects(service.list(eventId, participant, { queue: 'UNASSIGNED' }), ForbiddenException);
    const participantView = await service.list(eventId, participant, { queue: 'ACTIVE', page: 1, threadId: notMine.id });
    assert.equal(participantView.total, 27);
    assert.equal(participantView.selectedThread, null);
    assert.equal((await service.list(eventId, manager, { page: 1, threadId: foreign.id })).selectedThread, null);
  } finally {
    await db.delete(events).where(inArray(events.id, [eventId, foreignId]));
    await db.delete(users).where(inArray(users.id, [manager.id, participant.id, other.id]));
    await closeDatabaseConnection();
  }
});
