import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { and, eq, inArray, sql } from 'drizzle-orm';
import {
  getDbClient, closeDatabaseConnection, users, events, eventMemberships,
  roles, rolePermissions, roleAssignments, resources, resourceAccessControl,
  courtCases, courtDisclosures, auditEvents, MembershipStatus, ResourceVisibility,
} from '@cyris/db';
import { generateId, Permissions, PermissionScopes } from '@cyris/shared';
import { AuthorizationService } from '../authorization/authorization.service.js';
import { ResourceAccessService } from '../resources/resource-access.service.js';
import type { DatabaseService } from '../database/database.service.js';
import type { AuthenticatedUser } from '../auth/session.service.js';
import { requireVerifiedIsolatedDatabase } from '../../regression/isolated-postgres-harness.js';

const url = requireVerifiedIsolatedDatabase();

test('0047 historical disclosure backfill must never create or retain access absent from current ACL', {
  skip: !url && 'Requires verified isolated local PostgreSQL',
}, async () => {
  const db = getDbClient({ url: url!, max: 5 });
  const database = { client: db } as DatabaseService;
  const access = new ResourceAccessService(database, new AuthorizationService(database));
  const rollback = new Error('rollback synthetic migration fixture');
  try {
    await db.transaction(async tx => {
      const eventId = generateId(), foreignEventId = generateId();
      const ownerId = generateId(), recipientId = generateId();
      const membershipId = generateId(), roleId = generateId(), caseId = generateId();
      const absent = generateId(), independent = generateId(), malformed = generateId(), foreign = generateId();
      const actor: AuthenticatedUser = {
        id: recipientId, email: recipientId + '@example.invalid',
        displayName: 'Synthetic recipient', status: 'ACTIVE',
      };
      await tx.insert(users).values([
        { id: ownerId, email: ownerId + '@example.invalid', displayName: 'Synthetic owner' },
        { id: recipientId, email: actor.email, displayName: actor.displayName },
      ]);
      await tx.insert(events).values([
        { id: eventId, slug: eventId, name: 'Migration fixture' },
        { id: foreignEventId, slug: foreignEventId, name: 'Foreign fixture' },
      ]);
      await tx.insert(eventMemberships).values({ id: membershipId, eventId, userId: recipientId, status: MembershipStatus.ACTIVE });
      await tx.insert(roles).values({ id: roleId, eventId, slug: 'migration-recipient', name: 'Migration recipient' });
      await tx.insert(rolePermissions).values({ roleId, permissionKey: Permissions.DOCUMENT_READ, scope: PermissionScopes.EVENT });
      await tx.insert(roleAssignments).values({ roleId, membershipId });
      await tx.insert(resources).values([
        { id: caseId, eventId, resourceType: 'court_case', ownerUserId: ownerId },
        ...[absent, independent, malformed].map(id => ({
          id, eventId, resourceType: 'document', visibility: ResourceVisibility.RESTRICTED, ownerUserId: ownerId,
        })),
        { id: foreign, eventId: foreignEventId, resourceType: 'document', visibility: ResourceVisibility.RESTRICTED, ownerUserId: ownerId },
      ]);
      await tx.insert(courtCases).values({ id: caseId, eventId, courtCaseNumber: 'MIG-001', title: 'Synthetic proceeding' });
      await tx.insert(resourceAccessControl).values({ resourceId: independent, principalType: 'USER', principalId: recipientId });
      const auditIds = Array.from({ length: 5 }, () => generateId());
      await tx.insert(auditEvents).values([
        [absent, 'USER'], [absent, 'USER'], [independent, 'USER'], [malformed, 'UNKNOWN'], [foreign, 'USER'],
      ].map(([targetResourceId, principalType], i) => ({
        id: auditIds[i], eventId, actorUserId: ownerId, action: 'court.resource.disclosed',
        category: 'court', resourceType: 'court_case', resourceId: caseId,
        metadata: { targetResourceId, targetResourceType: 'document', targetIdentifier: 'MIG-DOC',
          targetTitle: 'Synthetic restricted document', principalType, principalId: recipientId, reason: 'Historical receipt' },
      })));
      const snapshotAudit = () => tx.select().from(auditEvents).where(inArray(auditEvents.id, auditIds)).orderBy(auditEvents.id);
      const auditBefore = await snapshotAudit();
      const ids = [absent, independent, malformed, foreign];
      const inspect = async () => {
        const single = await Promise.all(ids.map(id => access.canAccessResource(actor, id, Permissions.DOCUMENT_READ, tx)));
        const batch = await access.filterAccessibleResourceIds(actor, eventId, ids, Permissions.DOCUMENT_READ, tx);
        return { single, batch: ids.map(id => batch.has(id)) };
      };
      const before = await inspect();
      const expected = { single: [false, true, false, false], batch: [false, true, false, false] };
      assert.deepEqual(before, expected, 'fixture must prove current direct-ACL baseline first');

      // Replay the actual data migration statement against synthetic historical audit rows
      // on the already migrated, isolated database. This is a focused backfill regression,
      // not a full pre-0047 schema upgrade or production recovery rehearsal.
      const migration = readFileSync(new URL('../../../../../packages/db/migrations/0047_court_disclosures.sql', import.meta.url), 'utf8');
      const backfill = migration.split('--> statement-breakpoint').find(part => /INSERT\s+INTO\s+"?court_disclosures"?\s*\(/i.test(part));
      assert.ok(backfill, 'expected actual 0047 backfill; adapt this replay if migration architecture changes');
      await tx.execute(sql.raw(backfill));
      await tx.execute(sql.raw(backfill));
      const historicalRows = await tx.select().from(courtDisclosures).where(inArray(courtDisclosures.id, auditIds));
      assert.deepEqual(historicalRows.map(row => row.id).sort(), auditIds.slice(0, 3).sort());
      assert.ok(historicalRows.every(row => row.historyOnly && row.revokedAt === null));
      const after = await inspect();
      const auditAfter = await snapshotAudit();
      await tx.delete(resourceAccessControl).where(and(eq(resourceAccessControl.resourceId, independent),
        eq(resourceAccessControl.principalType, 'USER'), eq(resourceAccessControl.principalId, recipientId)));
      const afterRemoval = await inspect();
      assert.deepEqual(auditAfter, auditBefore, 'migration must not modify immutable audit receipts');
      assert.deepEqual({ after, afterRemoval }, {
        after: expected,
        afterRemoval: { single: [false, false, false, false], batch: [false, false, false, false] },
      }, 'historical audit must not resurrect access, duplicate authority, or coerce unknown principals');
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  } finally {
    await closeDatabaseConnection();
  }
});
