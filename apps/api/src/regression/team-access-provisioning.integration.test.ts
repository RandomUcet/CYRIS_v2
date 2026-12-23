import 'reflect-metadata';
import assert from 'node:assert/strict';
import { NotFoundException, BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { EVENT_PERMISSION_SPECS, PLATFORM_ONLY_PERMISSION_KEYS } from '@cyris/contracts';
import { eq, and, sql } from 'drizzle-orm';
import { recordRemovedExerciseReceipt } from '../scripts/retention-audit-receipt.js';
import {
  getDbClient,
  closeDatabaseConnection,
  users,
  events,
  eventMemberships,
  organizationalUnits,
  roles,
  rolePermissions,
  roleAssignments,
  resources,
  resourceAssignments,
} from '@cyris/db';
import { Permissions, PermissionScopes, generateId } from '@cyris/shared';
import { EventsService } from '../modules/events/events.service.js';
import { AuthorizationService } from '../modules/authorization/authorization.service.js';
import { AuthorizationController } from '../modules/authorization/authorization.controller.js';
import { AuditService } from '../modules/audit/audit.service.js';
import type { DatabaseService } from '../modules/database/database.service.js';
import type { SearchIndexerService } from '../modules/search/search-indexer.service.js';
import type { AuthenticatedUser } from '../modules/auth/session.service.js';
import { requireVerifiedIsolatedDatabase, skipWithoutVerifiedDatabase } from './isolated-postgres-harness.js';

function makeActor(id: string, email: string, displayName: string): AuthenticatedUser {
  return {
    id,
    email,
    displayName,
    status: 'ACTIVE',
  };
}

skipWithoutVerifiedDatabase(
  'team provisioning, access checker, effective permissions, optimistic concurrency and audit labels',
  async () => {
    const db = getDbClient({ url: requireVerifiedIsolatedDatabase()! });
    const eventId = generateId();
    const adminId = generateId();
    const orgId = generateId();
    const userAId = generateId();
    const userBId = generateId();
    const userNoRoleId = generateId();
    const taskId = generateId();
    const otherTaskId = generateId();
    const platformRoleId = generateId();
    const orgRoleId = generateId();

    const fakeIndexer = {
      emitSearchUpsert: async () => undefined,
      emitSearchDelete: async () => undefined,
    } as unknown as SearchIndexerService;

    const dbSvc = { client: db } as unknown as DatabaseService;
    const authz = new AuthorizationService(dbSvc);
    const audit = new AuditService(dbSvc);
    const eventsService = new EventsService(dbSvc, authz, audit, fakeIndexer);
    const authzController = new AuthorizationController(dbSvc, authz);

    const admin = makeActor(adminId, `admin-${adminId}@example.test`, 'Admin 274');
    const org = makeActor(orgId, `org-${orgId}@example.test`, 'Limited Org');

    try {
      await db.insert(events).values({
        id: eventId,
        name: 'Provisioning Fixture Event',
        slug: `prov-${eventId}`,
        status: 'ACTIVE',
      });
      await db.insert(users).values([
        { id: adminId, email: admin.email, displayName: admin.displayName, status: 'ACTIVE' },
        { id: orgId, email: org.email, displayName: org.displayName, status: 'ACTIVE' },
        { id: userAId, email: `a-${userAId}@example.test`, displayName: 'Analyst Assigned', status: 'ACTIVE' },
        { id: userBId, email: `b-${userBId}@example.test`, displayName: 'Lead Unit', status: 'ACTIVE' },
        { id: userNoRoleId, email: `n-${userNoRoleId}@example.test`, displayName: 'No Role Member', status: 'ACTIVE' },
      ]);
      await db.insert(roles).values({
        id: platformRoleId,
        eventId: null,
        name: 'Fixture Platform Admin',
        slug: `plat-admin-${platformRoleId}`,
      });
      await db.insert(rolePermissions).values({
        id: generateId(),
        roleId: platformRoleId,
        permissionKey: Permissions.PLATFORM_MANAGE,
        scope: PermissionScopes.PLATFORM,
      });
      await db.insert(roleAssignments).values({
        id: generateId(),
        roleId: platformRoleId,
        userId: adminId,
        membershipId: null,
        unitId: null,
      });

      // Limited organizer can manage units & roles, but NOT task.assign or platform permissions
      const [orgMembership] = await db
        .insert(eventMemberships)
        .values({ id: generateId(), eventId, userId: orgId, status: 'ACTIVE' })
        .returning();
      await db.insert(roles).values({
        id: orgRoleId,
        eventId,
        name: 'Limited Unit Manager',
        slug: `limited-mgr-${orgRoleId}`,
      });
      await db.insert(rolePermissions).values([
        { id: generateId(), roleId: orgRoleId, permissionKey: Permissions.UNIT_MANAGE, scope: PermissionScopes.EVENT },
        { id: generateId(), roleId: orgRoleId, permissionKey: Permissions.ROLE_MANAGE, scope: PermissionScopes.EVENT },
        { id: generateId(), roleId: orgRoleId, permissionKey: Permissions.ROLE_READ, scope: PermissionScopes.EVENT },
      ]);
      await db.insert(roleAssignments).values({
        id: generateId(),
        roleId: orgRoleId,
        userId: null,
        membershipId: orgMembership!.id,
        unitId: null,
      });

      // 0. Drift guard: every key in contracts permission-enforcement exists in @cyris/shared Permissions
      const knownPerms = new Set<string>(Object.values(Permissions));
      for (const spec of EVENT_PERMISSION_SPECS) {
        assert.ok(knownPerms.has(spec.permissionKey), `Unknown permission in EVENT_PERMISSION_SPECS: ${spec.permissionKey}`);
      }
      for (const pk of PLATFORM_ONLY_PERMISSION_KEYS) {
        assert.ok(knownPerms.has(pk), `Unknown permission in PLATFORM_ONLY_PERMISSION_KEYS: ${pk}`);
      }

      // 1. Atomic rollback on invalid PLATFORM scope in event role
      await assert.rejects(
        () =>
          eventsService.provisionTeam(
            eventId,
            {
              name: 'Should Rollback',
              slug: 'should-rollback',
              kind: 'TEAM',
              capabilityKeys: ['investigation'],
              newRoles: [
                {
                  tempKey: 'bad',
                  name: 'Bad Platform Role',
                  slug: 'bad-platform-role',
                  permissions: [{ permissionKey: Permissions.TASK_READ, scope: 'PLATFORM' }],
                },
              ],
              members: [],
            },
            adminId
          ),
        BadRequestException
      );
      const rolledBack = await db
        .select()
        .from(organizationalUnits)
        .where(and(eq(organizationalUnits.eventId, eventId), eq(organizationalUnits.slug, 'should-rollback')));
      assert.equal(rolledBack.length, 0);

      // 2. Non-escalation: limited organizer cannot create a role with TASK_ASSIGN
      await assert.rejects(
        () =>
          eventsService.provisionTeam(
            eventId,
            {
              name: 'Escalated Team',
              slug: 'escalated-team',
              kind: 'TEAM',
              capabilityKeys: ['investigation'],
              newRoles: [
                {
                  tempKey: 'esc',
                  name: 'Escalated Role',
                  slug: 'escalated-role',
                  permissions: [{ permissionKey: Permissions.TASK_ASSIGN, scope: 'EVENT' }],
                },
              ],
              members: [],
            },
            orgId
          ),
        ForbiddenException
      );

      // 3. Provision custom team with 2 distinct roles + 1 member without role
      const payload = {
        name: 'Custom Alpha Team',
        slug: 'custom-alpha-team',
        kind: 'TEAM',
        capabilityKeys: ['investigation', 'evidence'],
        newRoles: [
          {
            tempKey: 'analyst',
            name: 'Alpha Analyst',
            slug: 'alpha-analyst',
            permissions: [
              { permissionKey: Permissions.TASK_READ, scope: 'ASSIGNED' as const },
              { permissionKey: Permissions.FORENSICS_READ, scope: 'UNIT' as const }, // hidden agenda warning!
            ],
          },
          {
            tempKey: 'lead',
            name: 'Alpha Lead',
            slug: 'alpha-lead',
            permissions: [
              { permissionKey: Permissions.TASK_READ, scope: 'UNIT' as const },
              { permissionKey: Permissions.TASK_ASSIGN, scope: 'UNIT' as const },
            ],
          },
        ],
        members: [
          { userId: userAId, createMembership: true, newRoleTempKey: 'analyst', roleBinding: 'UNIT' as const },
          { userId: userBId, createMembership: true, newRoleTempKey: 'lead', roleBinding: 'UNIT' as const },
          { userId: userNoRoleId, createMembership: true, roleBinding: 'UNIT' as const },
        ],
      };

      const created = await eventsService.provisionTeam(eventId, payload, adminId);
      assert.equal(created.createdUnit, true);
      assert.equal(created.createdRoleIds.length, 2);
      assert.equal(created.assignedMemberCount, 3);
      assert.equal(created.assignedRoleCount, 2);
      assert.equal(created.idempotentReplay, false);

      // 4. Double-submit idempotency
      const replay = await eventsService.provisionTeam(eventId, payload, adminId);
      assert.equal(replay.unitId, created.unitId);
      assert.equal(replay.createdUnit, false);
      assert.equal(replay.createdRoleIds.length, 0);
      assert.equal(replay.assignedMemberCount, 0);
      assert.equal(replay.assignedRoleCount, 0);
      assert.equal(replay.idempotentReplay, true);

      // 5. Real resources for contextual access check
      await db.insert(resources).values([
        { id: taskId, eventId, resourceType: 'operational_task', visibility: 'UNIT', owningUnitId: created.unitId },
        { id: otherTaskId, eventId, resourceType: 'operational_task', visibility: 'UNIT', owningUnitId: created.unitId },
      ]);
      await db.insert(resourceAssignments).values({
        id: generateId(),
        eventId,
        resourceId: taskId,
        userId: userAId,
      });

      // User A (ASSIGNED): without record -> NEEDS_RECORD; assigned task -> ALLOWED; other task -> DENIED
      const aNoRec = await authzController.checkAccess(
        eventId,
        { userId: userAId, permissionKey: Permissions.TASK_READ },
        admin
      );
      assert.equal(aNoRec.decision, 'NEEDS_RECORD');
      assert.equal(aNoRec.reasonCode, 'NEEDS_RECORD_FOR_CONTEXTUAL_SCOPE');

      const aAssigned = await authzController.checkAccess(
        eventId,
        { userId: userAId, permissionKey: Permissions.TASK_READ, resourceType: 'TASK', resourceId: taskId },
        admin
      );
      assert.equal(aAssigned.decision, 'ALLOWED');
      assert.equal(aAssigned.reasonCode, 'ALLOWED_RESOURCE_ASSIGNEE');

      const aOther = await authzController.checkAccess(
        eventId,
        { userId: userAId, permissionKey: Permissions.TASK_READ, resourceType: 'TASK', resourceId: otherTaskId },
        admin
      );
      assert.equal(aOther.decision, 'DENIED');

      // User B (UNIT): allowed on any task in the unit
      const bOther = await authzController.checkAccess(
        eventId,
        { userId: userBId, permissionKey: Permissions.TASK_READ, resourceType: 'TASK', resourceId: otherTaskId },
        admin
      );
      assert.equal(bOther.decision, 'ALLOWED');
      assert.equal(bOther.reasonCode, 'ALLOWED_UNIT_GRANT');

      // 6. Effective access warnings
      const effA = await authzController.getEffectiveUserAccess(eventId, userAId, admin);
      assert.ok(
        effA.warnings.some((w) => w.code === 'PERMISSION_WITHOUT_VISIBLE_AGENDA' && w.agendaKey === 'digital_forensics'),
        'Expected hidden agenda warning for digital_forensics'
      );
      const effNoRole = await authzController.getEffectiveUserAccess(eventId, userNoRoleId, admin);
      assert.ok(
        effNoRole.warnings.some((w) => w.code === 'VISIBLE_AGENDA_WITHOUT_PERMISSION'),
        'Expected visible agenda without permission warning'
      );

      // 7. Optimistic concurrency check on role update + structured permission diff in audit
      const roleList = await eventsService.listRoles(eventId);
      const analystRole = roleList.find((r) => r.slug === 'alpha-analyst')!;
      assert.ok(analystRole.updatedAt);
      assert.equal(analystRole.assignmentCount, 1);

      const staleTimestamp = new Date(new Date(analystRole.updatedAt).getTime() - 60_000).toISOString();
      await assert.rejects(
        () =>
          eventsService.updateRole(
            eventId,
            analystRole.id,
            {
              name: 'Renamed Stale',
              expectedUpdatedAt: staleTimestamp,
            },
            adminId
          ),
        ConflictException
      );

      await eventsService.updateRole(
        eventId,
        analystRole.id,
        {
          name: 'Alpha Analyst v2',
          expectedUpdatedAt: analystRole.updatedAt,
          permissions: [
            { permissionKey: Permissions.TASK_READ, scope: 'ASSIGNED' },
            { permissionKey: Permissions.CASE_READ, scope: 'UNIT' },
          ],
        },
        adminId
      );

      // Audit log resolves canonical label AND keeps historical label!
      const auditPage = await audit.list({ eventId, resourceType: 'role', resourceId: analystRole.id, limit: 20 }, true);
      const updatedEvent = auditPage.items.find((i) => i.action === 'role.updated');
      assert.ok(updatedEvent);
      assert.equal(updatedEvent.resourceDisplayName, 'Alpha Analyst v2');
      assert.ok(updatedEvent.changes && 'permissions' in updatedEvent.changes);

      const createdEvent = auditPage.items.find((i) => i.action === 'role.created');
      assert.ok(createdEvent);
      assert.equal(createdEvent.resourceDisplayName, 'Alpha Analyst v2');
      assert.equal(createdEvent.historicalResourceLabel, 'Alpha Analyst');

      // 8. Cross-event privacy: non-platform-admin org cannot inspect a non-member's effective access
      const nonMemberId = generateId();
      await db.insert(users).values({ id: nonMemberId, email: `nm-${nonMemberId}@example.test`, displayName: 'Foreign User', status: 'ACTIVE' });
      try {
        await assert.rejects(
          () => authzController.getEffectiveUserAccess(eventId, nonMemberId, org),
          NotFoundException
        );
        const nonMemCheck = await authzController.checkAccess(
          eventId,
          { userId: nonMemberId, permissionKey: Permissions.TASK_READ },
          org
        );
        assert.equal(nonMemCheck.decision, 'DENIED');
        assert.equal(nonMemCheck.reasonCode, 'DENIED_NO_MEMBERSHIP');
        assert.deepEqual(nonMemCheck.sources, []);
      } finally {
        await db.delete(users).where(eq(users.id, nonMemberId));
      }

      // 9. Removing unit membership preserves event membership & audits cleanly
      const [memA] = await db
        .select()
        .from(eventMemberships)
        .where(and(eq(eventMemberships.eventId, eventId), eq(eventMemberships.userId, userAId)));
      const removed = await eventsService.removeMembershipFromUnit(eventId, created.unitId, memA!.id, adminId);
      assert.equal(removed.removed, true);
      const aAfterRemove = await authzController.checkAccess(
        eventId,
        { userId: userAId, permissionKey: Permissions.TASK_READ, resourceType: 'TASK', resourceId: taskId },
        admin
      );
      assert.equal(aAfterRemove.decision, 'DENIED');
      assert.equal(aAfterRemove.reasonCode, 'DENIED_UNIT_ARCHIVED_OR_UNASSIGNED');
    } finally {
      // Audit events are intentionally immutable in PostgreSQL; archive & record removal receipt to clean up event cleanly.
      try {
        await db.transaction(async (tx) => {
          await tx.execute(sql`UPDATE events SET status='ARCHIVED' WHERE id=${eventId}`);
          await recordRemovedExerciseReceipt(tx, eventId);
          await tx.delete(events).where(eq(events.id, eventId));
          await tx.execute(sql`SET CONSTRAINTS removed_exercise_receipt_requires_removal IMMEDIATE`);
        });
      } catch {
        // Ignore cleanup failure if event was never inserted or already removed.
      }
      await db.delete(roles).where(eq(roles.id, platformRoleId));
      // Users referenced by immutable audit_events cannot be deleted in PostgreSQL (ON DELETE SET NULL).
      await closeDatabaseConnection();
    }
  }
);
