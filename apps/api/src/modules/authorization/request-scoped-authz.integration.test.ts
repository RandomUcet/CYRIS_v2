import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { and, eq } from 'drizzle-orm';
import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import {
  getDbClient,
  closeDatabaseConnection,
  users,
  events,
  organizationalUnits,
  eventMemberships,
  membershipUnitAssignments,
  roles,
  rolePermissions,
  roleAssignments,
  resources,
  operationalTasks,
  labAnalyses,
  forensicAnalyses,
  medicalEncounters,
  MembershipStatus,
  ResourceVisibility,
} from '@cyris/db';
import { generateId, Permissions, PermissionScopes } from '@cyris/shared';
import type { MyWorkQuery } from '@cyris/contracts';
import type { DatabaseService } from '../database/database.service.js';
import {
  AuthorizationService,
  beginAuthorizationRequest,
} from './authorization.service.js';
import {
  ResourceAccessService,
  beginResourceAccessRequest,
} from '../resources/resource-access.service.js';
import { ResourceService } from '../resources/resource.service.js';
import { IdentifierAllocatorService } from '../resources/identifier-allocator.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ActivityService } from '../resources/activity.service.js';
import { SearchIndexerService } from '../search/search-indexer.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { DisruptionsService } from '../disruptions/disruptions.service.js';
import {
  beginAvailabilityRequest,
  requestModuleImpacts,
} from '../disruptions/request-impacts.js';
import { TasksService } from '../tasks/tasks.service.js';
import { AuthGuard, type CyrisRequest } from '../auth/guards/auth.guard.js';
import { SessionService, type AuthenticatedUser } from '../auth/session.service.js';
import { ViewAsService } from '../auth/view-as.service.js';
import type { QueueService } from '../queue/queue.service.js';
import { requireVerifiedIsolatedDatabase } from '../../regression/isolated-postgres-harness.js';

const url = requireVerifiedIsolatedDatabase();

function withSqlTracker<T>(
  db: ReturnType<typeof getDbClient>,
  fn: () => Promise<T>
): Promise<{ result: T; queries: string[] }> {
  const session = (
    db as unknown as { session: { logger: { logQuery(query: string, params: unknown[]): void } } }
  ).session;
  const originalLogger = session.logger;
  const queries: string[] = [];
  session.logger = {
    logQuery(query: string) {
      queries.push(query);
    },
  };
  return fn()
    .then((result) => ({ result, queries }))
    .finally(() => {
      session.logger = originalLogger;
    });
}

function startHttpRequest(user: AuthenticatedUser): AuthenticatedUser {
  const fresh: AuthenticatedUser = { ...user };
  beginAvailabilityRequest(fresh);
  beginResourceAccessRequest(fresh);
  beginAuthorizationRequest(fresh);
  return fresh;
}

test(
  'request-scoped authorization reuse, My Work SQL reduction, isolation, and immediate revocation',
  { skip: !url && 'Requires explicitly isolated local PostgreSQL' },
  async (t) => {
    const db = getDbClient({ url: url!, max: 8 });
    const database = { client: db } as DatabaseService;
    const authz = new AuthorizationService(database);
    const access = new ResourceAccessService(database, authz);
    const audit = new AuditService(database);
    const indexer = new SearchIndexerService(database, {} as never);
    const activity = new ActivityService(database, authz, access);
    const resourceService = new ResourceService(database, audit, activity, indexer);
    const allocator = new IdentifierAllocatorService(database);
    const notifications = {} as NotificationsService;
    const disruptions = new DisruptionsService(database, authz, audit);
    const tasksService = new TasksService(
      database,
      resourceService,
      access,
      allocator,
      audit,
      activity,
      indexer,
      notifications,
      authz,
      disruptions
    );

    const eventA = generateId();
    const eventB = generateId();
    const unitA1 = generateId();
    const unitA2 = generateId();
    const unitA3 = generateId();
    const unitAArchived = generateId();
    const unitB1 = generateId();

    const makeUser = (name: string, status: AuthenticatedUser['status'] = 'ACTIVE'): AuthenticatedUser => ({
      id: generateId(),
      email: `req-authz-${name}-${generateId()}@example.test`,
      displayName: name,
      status,
    });

    const admin = makeUser('admin');
    const organizer = makeUser('organizer');
    const worker = makeUser('worker');
    const unitLead = makeUser('unit-lead');
    const revocable = makeUser('revocable');
    const disabledUser = makeUser('disabled', 'DISABLED');
    const allUsers = [admin, organizer, worker, unitLead, revocable, disabledUser];

    const memOrganizerA = generateId();
    const memWorkerA = generateId();
    const memWorkerB = generateId();
    const memLeadA = generateId();
    const memRevocableA = generateId();
    const memDisabledA = generateId();

    const rolePlatformAdmin = generateId();
    const roleOrganizerA = generateId();
    const roleWorkerA = generateId();
    const roleWorkerB = generateId();
    const roleLeadA = generateId();
    const roleRevocableA = generateId();
    const roleDisabledA = generateId();

    const taskOwnedByWorker = generateId();
    const taskAssignedToWorker = generateId();
    const taskAssignedOtherRestricted = generateId();
    const taskScenarioSecret = generateId();
    const taskCompletedWorker = generateId();
    const labAssignedWorker = generateId();
    const labCompletedA = generateId();
    const forensicCompletedA = generateId();
    const medUnitA1 = generateId();

    try {
      await db.insert(events).values([
        { id: eventA, name: 'ReqAuthz Event A', slug: `req-authz-a-${eventA}`, status: 'ACTIVE' },
        { id: eventB, name: 'ReqAuthz Event B', slug: `req-authz-b-${eventB}`, status: 'ACTIVE' },
      ]);
      await db.insert(users).values(allUsers);
      await db.insert(organizationalUnits).values([
        { id: unitA1, eventId: eventA, name: 'Alpha 1', slug: 'alpha-1' },
        { id: unitA2, eventId: eventA, name: 'Alpha 2', slug: 'alpha-2' },
        { id: unitA3, eventId: eventA, name: 'Alpha 3', slug: 'alpha-3' },
        { id: unitAArchived, eventId: eventA, name: 'Alpha Archived', slug: 'alpha-arch', archivedAt: new Date() },
        { id: unitB1, eventId: eventB, name: 'Beta 1', slug: 'beta-1' },
      ]);
      await db.insert(eventMemberships).values([
        { id: memOrganizerA, eventId: eventA, userId: organizer.id, status: MembershipStatus.ACTIVE },
        { id: memWorkerA, eventId: eventA, userId: worker.id, status: MembershipStatus.ACTIVE },
        { id: memWorkerB, eventId: eventB, userId: worker.id, status: MembershipStatus.ACTIVE },
        { id: memLeadA, eventId: eventA, userId: unitLead.id, status: MembershipStatus.ACTIVE },
        { id: memRevocableA, eventId: eventA, userId: revocable.id, status: MembershipStatus.ACTIVE },
        { id: memDisabledA, eventId: eventA, userId: disabledUser.id, status: MembershipStatus.ACTIVE },
      ]);
      await db.insert(membershipUnitAssignments).values([
        { membershipId: memOrganizerA, unitId: unitA1 },
        { membershipId: memWorkerA, unitId: unitA1 },
        { membershipId: memWorkerA, unitId: unitAArchived },
        { membershipId: memWorkerB, unitId: unitB1 },
        { membershipId: memLeadA, unitId: unitA1 },
        { membershipId: memRevocableA, unitId: unitA1 },
        { membershipId: memDisabledA, unitId: unitA1 },
      ]);
      await db.insert(roles).values([
        { id: rolePlatformAdmin, eventId: null, name: 'ReqAuthz Admin', slug: `req-admin-${rolePlatformAdmin}` },
        { id: roleOrganizerA, eventId: eventA, name: 'Organizer', slug: 'req-org' },
        { id: roleWorkerA, eventId: eventA, name: 'Worker A', slug: 'req-worker-a' },
        { id: roleWorkerB, eventId: eventB, name: 'Worker B', slug: 'req-worker-b' },
        { id: roleLeadA, eventId: eventA, name: 'Unit Lead A', slug: 'req-lead-a' },
        { id: roleRevocableA, eventId: eventA, name: 'Revocable A', slug: 'req-revocable-a' },
        { id: roleDisabledA, eventId: eventA, name: 'Disabled Role', slug: 'req-disabled-a' },
      ]);
      await db.insert(rolePermissions).values([
        { roleId: rolePlatformAdmin, permissionKey: Permissions.PLATFORM_MANAGE, scope: PermissionScopes.PLATFORM },
        ...[
          Permissions.EVENT_READ,
          Permissions.TASK_READ,
          Permissions.TASK_CREATE,
          Permissions.LAB_READ,
          Permissions.LAB_APPROVE,
          Permissions.FORENSICS_READ,
          Permissions.FORENSICS_APPROVE,
          Permissions.MEDICAL_READ,
        ].map((permissionKey) => ({ roleId: roleOrganizerA, permissionKey, scope: PermissionScopes.EVENT })),
        { roleId: roleWorkerA, permissionKey: Permissions.EVENT_READ, scope: PermissionScopes.EVENT },
        { roleId: roleWorkerA, permissionKey: Permissions.TASK_READ, scope: PermissionScopes.ASSIGNED },
        { roleId: roleWorkerA, permissionKey: Permissions.TASK_UPDATE, scope: PermissionScopes.OWN },
        { roleId: roleWorkerA, permissionKey: Permissions.TASK_CREATE, scope: PermissionScopes.OWN },
        { roleId: roleWorkerA, permissionKey: Permissions.LAB_READ, scope: PermissionScopes.ASSIGNED },
        { roleId: roleWorkerA, permissionKey: Permissions.MEDICAL_READ, scope: PermissionScopes.UNIT },
        // In Event B, worker ONLY has LAB_READ (not TASK_READ, not EVENT_READ)
        { roleId: roleWorkerB, permissionKey: Permissions.LAB_READ, scope: PermissionScopes.EVENT },
        // Unit Lead has UNIT-scoped permissions on unitA1 only
        { roleId: roleLeadA, permissionKey: Permissions.EVENT_READ, scope: PermissionScopes.EVENT },
        { roleId: roleLeadA, permissionKey: Permissions.TASK_READ, scope: PermissionScopes.UNIT },
        { roleId: roleLeadA, permissionKey: Permissions.LAB_READ, scope: PermissionScopes.UNIT },
        // Revocable user has UNIT-scoped TASK_READ on unitA1 and EVENT-scoped EVENT_READ
        { roleId: roleRevocableA, permissionKey: Permissions.EVENT_READ, scope: PermissionScopes.EVENT },
        { roleId: roleRevocableA, permissionKey: Permissions.TASK_READ, scope: PermissionScopes.UNIT },
        // Disabled user has EVENT-scoped TASK_READ (must still be denied because DB user is DISABLED)
        { roleId: roleDisabledA, permissionKey: Permissions.TASK_READ, scope: PermissionScopes.EVENT },
      ]);
      await db.insert(roleAssignments).values([
        { roleId: rolePlatformAdmin, userId: admin.id },
        { roleId: roleOrganizerA, membershipId: memOrganizerA },
        { roleId: roleWorkerA, membershipId: memWorkerA },
        { roleId: roleWorkerB, membershipId: memWorkerB },
        { roleId: roleLeadA, membershipId: memLeadA, unitId: unitA1 },
        { roleId: roleRevocableA, membershipId: memRevocableA, unitId: unitA1 },
        { roleId: roleDisabledA, membershipId: memDisabledA },
      ]);

      // Seed operational resources across domains
      await db.insert(resources).values([
        { id: taskOwnedByWorker, eventId: eventA, resourceType: 'operational_task', visibility: ResourceVisibility.UNIT, owningUnitId: unitA1, ownerUserId: worker.id },
        { id: taskAssignedToWorker, eventId: eventA, resourceType: 'operational_task', visibility: ResourceVisibility.RESTRICTED, owningUnitId: unitA2, ownerUserId: organizer.id },
        { id: taskAssignedOtherRestricted, eventId: eventA, resourceType: 'operational_task', visibility: ResourceVisibility.RESTRICTED, owningUnitId: unitA2, ownerUserId: organizer.id },
        { id: taskScenarioSecret, eventId: eventA, resourceType: 'operational_task', visibility: ResourceVisibility.SCENARIO, owningUnitId: unitA1, ownerUserId: organizer.id },
        { id: taskCompletedWorker, eventId: eventA, resourceType: 'operational_task', visibility: ResourceVisibility.EVENT, owningUnitId: unitA1, ownerUserId: organizer.id },
        { id: labAssignedWorker, eventId: eventA, resourceType: 'lab_analysis', visibility: ResourceVisibility.UNIT, owningUnitId: unitA1, ownerUserId: organizer.id },
        { id: labCompletedA, eventId: eventA, resourceType: 'lab_analysis', visibility: ResourceVisibility.EVENT, owningUnitId: unitA1, ownerUserId: organizer.id },
        { id: forensicCompletedA, eventId: eventA, resourceType: 'forensic_analysis', visibility: ResourceVisibility.EVENT, owningUnitId: unitA1, ownerUserId: organizer.id },
        { id: medUnitA1, eventId: eventA, resourceType: 'medical_encounter', visibility: ResourceVisibility.UNIT, owningUnitId: unitA1, ownerUserId: organizer.id },
      ]);
      await db.insert(operationalTasks).values([
        { id: taskOwnedByWorker, eventId: eventA, taskNumber: 'TASK-0001', title: 'Owned task', status: 'OPEN', priority: 'NORMAL', owningUnitId: unitA1, assignedUnitId: unitA1, assignedUserId: worker.id, createdByUserId: worker.id },
        { id: taskAssignedToWorker, eventId: eventA, taskNumber: 'TASK-0002', title: 'Restricted assigned', status: 'IN_PROGRESS', priority: 'HIGH', owningUnitId: unitA2, assignedUnitId: unitA2, assignedUserId: worker.id, createdByUserId: organizer.id },
        { id: taskAssignedOtherRestricted, eventId: eventA, taskNumber: 'TASK-0003', title: 'Restricted other', status: 'OPEN', priority: 'NORMAL', owningUnitId: unitA2, assignedUnitId: unitA2, assignedUserId: organizer.id, createdByUserId: organizer.id },
        { id: taskScenarioSecret, eventId: eventA, taskNumber: 'TASK-0004', title: 'Scenario secret', status: 'OPEN', priority: 'NORMAL', owningUnitId: unitA1, assignedUnitId: unitA1, assignedUserId: worker.id, createdByUserId: organizer.id },
        { id: taskCompletedWorker, eventId: eventA, taskNumber: 'TASK-0005', title: 'Completed task', status: 'COMPLETED', priority: 'NORMAL', owningUnitId: unitA1, assignedUnitId: unitA1, assignedUserId: worker.id, createdByUserId: organizer.id },
      ]);
      await db.insert(labAnalyses).values([
        { id: labAssignedWorker, analysisNumber: 'LAB-0001', status: 'IN_PROGRESS', requestedByUserId: organizer.id, assignedToUserId: worker.id, assignedUnitId: unitA1, analysisType: 'TOX' },
        { id: labCompletedA, analysisNumber: 'LAB-0002', status: 'COMPLETED', requestedByUserId: organizer.id, assignedToUserId: organizer.id, assignedUnitId: unitA1, analysisType: 'DNA' },
      ]);
      await db.insert(forensicAnalyses).values([
        { id: forensicCompletedA, eventId: eventA, analysisNumber: 'FOR-0001', status: 'COMPLETED', requestedByUserId: organizer.id, assignedToUserId: organizer.id, assignedUnitId: unitA1, analysisType: 'DISK' },
      ]);
      await db.insert(medicalEncounters).values([
        { id: medUnitA1, eventId: eventA, medicalNumber: 'MED-0001', status: 'TRIAGED', assignedUnitId: unitA1, assignedUserId: null },
      ]);

      await t.test('1. repeated authz + capability + impact checks execute once per (actor, eventId) within one request', async () => {
        const reqUser = startHttpRequest(worker);
        const { result, queries } = await withSqlTracker(db, async () => {
          const [a1, a2, a3, a4, c1, c2, batch, units, imp1, imp2] = await Promise.all([
            authz.authorize({ user: reqUser, permission: Permissions.EVENT_READ, context: { eventId: eventA } }),
            authz.authorize({ user: reqUser, permission: Permissions.TASK_READ, context: { eventId: eventA, resourceAssigneeId: reqUser.id } }),
            authz.authorize({ user: reqUser, permission: Permissions.TASK_UPDATE, context: { eventId: eventA, resourceOwnerId: reqUser.id } }),
            authz.authorize({ user: reqUser, permission: Permissions.PLATFORM_MANAGE }),
            authz.hasEventCapability({ user: reqUser, permission: Permissions.TASK_READ, eventId: eventA, resourceScopes: ['OWN', 'ASSIGNED'] }),
            authz.hasEventCapability({ user: reqUser, permission: Permissions.LAB_READ, eventId: eventA, resourceScopes: ['OWN', 'ASSIGNED'] }),
            authz.eventCapabilities({
              user: reqUser,
              eventId: eventA,
              permissions: [Permissions.TASK_READ, Permissions.LAB_READ, Permissions.MEDICAL_READ, Permissions.LAB_APPROVE],
              resourceScopes: ['OWN', 'ASSIGNED'],
            }),
            authz.getActiveEventUnitIds(reqUser, eventA),
            requestModuleImpacts(db, eventA, reqUser),
            requestModuleImpacts(db, eventA, reqUser),
          ]);
          return { a1, a2, a3, a4, c1, c2, batch: [...batch].sort(), units: [...units], imp1Size: imp1.size, imp2Size: imp2.size };
        });

        assert.equal(result.a1, true);
        assert.equal(result.a2, true);
        assert.equal(result.a3, true);
        assert.equal(result.a4, false);
        assert.equal(result.c1, true);
        assert.equal(result.c2, true);
        assert.deepEqual(result.batch, [Permissions.LAB_READ, Permissions.MEDICAL_READ, Permissions.TASK_READ]);
        assert.deepEqual(result.units, [unitA1]);
        assert.equal(result.imp1Size, 0);
        assert.equal(result.imp2Size, 0);
        // Exactly 4 authz queries (platform, membership+user, units, grants) + 1 disruption query = 5 total!
        assert.equal(queries.length, 5, `Expected 5 SQL queries, got ${queries.length}:\n${queries.join('\n')}`);

        // txClient must bypass the request cache and execute fresh SQL
        const txTrace = await withSqlTracker(db, () =>
          authz.authorize({ user: reqUser, permission: Permissions.EVENT_READ, context: { eventId: eventA }, txClient: db })
        );
        assert.equal(txTrace.result, true);
        assert.ok(txTrace.queries.length >= 4, 'txClient call must bypass request-scoped cache');
      });

      await t.test('2. listMyWork SQL reduction and exact parity across kinds and views', async () => {
        const personalTaskQuery: MyWorkQuery = { view: 'personal', kind: 'TASK', page: 1, limit: 25 };

        const uncachedPersonalTask = await tasksService.listMyWork(eventA, personalTaskQuery, { ...worker });
        const cachedPersonalTask = await withSqlTracker(db, () =>
          tasksService.listMyWork(eventA, personalTaskQuery, startHttpRequest(worker))
        );

        assert.deepEqual(cachedPersonalTask.result, uncachedPersonalTask);
        // Should return taskOwnedByWorker & taskAssignedToWorker, NOT taskCompletedWorker and NOT taskScenarioSecret!
        assert.deepEqual(
          cachedPersonalTask.result.items.map((i) => i.id).sort(),
          [taskAssignedToWorker, taskOwnedByWorker].sort()
        );
        // Bounded SQL count (<= 16 queries vs ~200+ before!)
        assert.ok(
          cachedPersonalTask.queries.length <= 16,
          `Expected <= 16 SQL queries for my-work?kind=TASK&view=personal, got ${cachedPersonalTask.queries.length}`
        );
        // Must NOT touch lab_analyses, forensic_analyses, medical_encounters, or court_requests when kind=TASK
        for (const forbiddenTable of ['"lab_analyses"', '"forensic_analyses"', '"medical_encounters"', '"court_requests"']) {
          assert.equal(
            cachedPersonalTask.queries.some((q) => q.includes(forbiddenTable)),
            false,
            `kind=TASK must not query ${forbiddenTable}`
          );
        }

        // Verify parity across all other views & kinds
        const viewCases: Array<{ label: string; user: AuthenticatedUser; query: MyWorkQuery }> = [
          { label: 'personal ALL (worker)', user: worker, query: { view: 'personal', page: 1, limit: 25 } },
          { label: 'unit ALL (unitLead)', user: unitLead, query: { view: 'unit', unitId: unitA1, page: 1, limit: 25 } },
          { label: 'event ALL (organizer)', user: organizer, query: { view: 'event', page: 1, limit: 25 } },
          { label: 'approval ALL (organizer)', user: organizer, query: { view: 'approval', page: 1, limit: 25 } },
          { label: 'requested ALL (worker)', user: worker, query: { view: 'requested', page: 1, limit: 25 } },
        ];
        for (const vc of viewCases) {
          const live = await tasksService.listMyWork(eventA, vc.query, { ...vc.user });
          const reqScoped = await withSqlTracker(db, () =>
            tasksService.listMyWork(eventA, vc.query, startHttpRequest(vc.user))
          );
          assert.deepEqual(reqScoped.result, live, `Response mismatch for ${vc.label}`);
          assert.ok(
            reqScoped.queries.length <= 35,
            `Too many SQL queries (${reqScoped.queries.length}) for ${vc.label}`
          );
        }
      });

      await t.test('3. cross-event isolation within the same request and across requests', async () => {
        const reqUser = startHttpRequest(worker);
        // Event A: has EVENT_READ & TASK_READ(ASSIGNED), does NOT have LAB_READ(EVENT)
        assert.equal(await authz.authorize({ user: reqUser, permission: Permissions.EVENT_READ, context: { eventId: eventA } }), true);
        assert.equal(
          await authz.authorize({ user: reqUser, permission: Permissions.TASK_READ, context: { eventId: eventA, resourceAssigneeId: reqUser.id } }),
          true
        );
        assert.equal(await authz.authorize({ user: reqUser, permission: Permissions.LAB_READ, context: { eventId: eventA } }), false);

        // Event B in the SAME request: does NOT have EVENT_READ or TASK_READ, DOES have LAB_READ(EVENT)
        assert.equal(await authz.authorize({ user: reqUser, permission: Permissions.EVENT_READ, context: { eventId: eventB } }), false);
        assert.equal(
          await authz.authorize({ user: reqUser, permission: Permissions.TASK_READ, context: { eventId: eventB, resourceAssigneeId: reqUser.id } }),
          false
        );
        assert.equal(await authz.authorize({ user: reqUser, permission: Permissions.LAB_READ, context: { eventId: eventB } }), true);

        // Unit lead has membership in Event A only -> denied in Event B
        const leadReq = startHttpRequest(unitLead);
        assert.equal(await authz.authorize({ user: leadReq, permission: Permissions.TASK_READ, context: { eventId: eventA, unitId: unitA1 } }), true);
        assert.equal(await authz.authorize({ user: leadReq, permission: Permissions.TASK_READ, context: { eventId: eventB, unitId: unitB1 } }), false);
        assert.equal(await authz.authorize({ user: leadReq, permission: Permissions.TASK_READ, context: { eventId: eventB, unitId: unitA1 } }), false);
      });

      await t.test('4. next-request revocation and grant mutation take effect immediately (zero cross-request cache)', async () => {
        // Request 1: allowed
        const req1 = startHttpRequest(revocable);
        assert.equal(await authz.authorize({ user: req1, permission: Permissions.TASK_READ, context: { eventId: eventA, unitId: unitA1 } }), true);
        assert.equal(await authz.authorize({ user: req1, permission: Permissions.EVENT_READ, context: { eventId: eventA } }), true);

        // (a) Remove TASK_READ permission from role -> next request immediately denies TASK_READ
        await db.delete(rolePermissions).where(and(eq(rolePermissions.roleId, roleRevocableA), eq(rolePermissions.permissionKey, Permissions.TASK_READ)));
        const req2 = startHttpRequest(revocable);
        assert.equal(await authz.authorize({ user: req2, permission: Permissions.TASK_READ, context: { eventId: eventA, unitId: unitA1 } }), false);
        assert.equal(await authz.authorize({ user: req2, permission: Permissions.EVENT_READ, context: { eventId: eventA } }), true);

        // Restore TASK_READ
        await db.insert(rolePermissions).values({ roleId: roleRevocableA, permissionKey: Permissions.TASK_READ, scope: PermissionScopes.UNIT });

        // (b) Deactivate membership -> next request immediately denies all event permissions
        await db.update(eventMemberships).set({ status: MembershipStatus.INACTIVE }).where(eq(eventMemberships.id, memRevocableA));
        const req3 = startHttpRequest(revocable);
        assert.equal(await authz.authorize({ user: req3, permission: Permissions.TASK_READ, context: { eventId: eventA, unitId: unitA1 } }), false);
        assert.equal(await authz.authorize({ user: req3, permission: Permissions.EVENT_READ, context: { eventId: eventA } }), false);
        assert.equal((await authz.getActiveEventUnitIds(req3, eventA)).size, 0);

        // Restore membership
        await db.update(eventMemberships).set({ status: MembershipStatus.ACTIVE }).where(eq(eventMemberships.id, memRevocableA));

        // (c) Archive unitA1 -> next request immediately denies unit-bound grant
        await db.update(organizationalUnits).set({ archivedAt: new Date() }).where(eq(organizationalUnits.id, unitA1));
        try {
          const req4 = startHttpRequest(revocable);
          assert.equal(await authz.authorize({ user: req4, permission: Permissions.TASK_READ, context: { eventId: eventA, unitId: unitA1 } }), false);
          assert.equal((await authz.getActiveEventUnitIds(req4, eventA)).has(unitA1), false);
          // Uncached direct caller reusing the SAME object also sees archival immediately
          assert.equal(await authz.authorize({ user: revocable, permission: Permissions.TASK_READ, context: { eventId: eventA, unitId: unitA1 } }), false);
        } finally {
          await db.update(organizationalUnits).set({ archivedAt: null }).where(eq(organizationalUnits.id, unitA1));
        }

        // Next request after unarchiving immediately allows again
        const req5 = startHttpRequest(revocable);
        assert.equal(await authz.authorize({ user: req5, permission: Permissions.TASK_READ, context: { eventId: eventA, unitId: unitA1 } }), true);
      });

      await t.test('5. AuthGuard + View As isolation and fresh principal per request', async () => {
        const redis = new Map<string, string>();
        const queue = {
          client: {
            async get(key: string) { return redis.get(key) ?? null; },
            async set(key: string, value: string) { redis.set(key, value); return 'OK'; },
            async del(key: string) { return Number(redis.delete(key)); },
          },
        } as unknown as QueueService;
        const viewAs = new ViewAsService(database, queue, authz, audit);
        const sessionToken = 'req-authz-admin-session';
        // Intentionally reuse the exact same admin object reference in mock SessionService
        // to prove AuthGuard still isolates each HTTP request with a fresh principal object!
        const sessions = {
          async validateSession(token: string) {
            return token === sessionToken ? { user: admin } : null;
          },
        } as SessionService;
        const guard = new AuthGuard(sessions, viewAs);
        const activate = (req: CyrisRequest) =>
          guard.canActivate({ switchToHttp: () => ({ getRequest: () => req }) } as ExecutionContext);

        // Expired/invalid session rejected immediately
        await assert.rejects(
          activate({ id: generateId(), url: `/events/${eventA}`, method: 'GET', params: { eventId: eventA }, query: {}, headers: {}, cookies: { cyris_session: 'expired' } } as unknown as CyrisRequest),
          UnauthorizedException
        );

        // Start View As preview as admin targeting worker
        const preview = await viewAs.start(admin, sessionToken, {
          reason: 'Verify request-scoped View As isolation',
          eventId: eventA,
          targetUserId: worker.id,
        });

        const viewAsReq = {
          id: generateId(),
          url: `/events/${eventA}/tasks/my-work`,
          method: 'GET',
          params: { eventId: eventA },
          query: {},
          headers: { 'x-cyris-view-as': preview.id },
          cookies: { cyris_session: sessionToken },
        } as unknown as CyrisRequest;

        assert.equal(await activate(viewAsReq), true);
        assert.equal(viewAsReq.user?.id, worker.id);
        assert.equal(viewAsReq.viewAs?.actorUserId, admin.id);
        assert.equal(viewAsReq.viewAs?.targetUserId, worker.id);

        // Inside the View As request: effective principal is worker (NOT platform admin),
        // and repeated authz checks reuse the request-scoped cache (4 SQL queries total).
        const viewAsTrace = await withSqlTracker(db, async () => {
          const isAdmin = await authz.authorize({ user: viewAsReq.user!, permission: Permissions.PLATFORM_MANAGE });
          const canReadEvent = await authz.authorize({ user: viewAsReq.user!, permission: Permissions.EVENT_READ, context: { eventId: eventA } });
          const canReadEventAgain = await authz.authorize({ user: viewAsReq.user!, permission: Permissions.EVENT_READ, context: { eventId: eventA } });
          const canReadTaskEventWide = await authz.authorize({ user: viewAsReq.user!, permission: Permissions.TASK_READ, context: { eventId: eventA } });
          const canReadAssignedTask = await authz.authorize({
            user: viewAsReq.user!,
            permission: Permissions.TASK_READ,
            context: { eventId: eventA, resourceAssigneeId: worker.id },
          });
          return { isAdmin, canReadEvent, canReadEventAgain, canReadTaskEventWide, canReadAssignedTask };
        });
        assert.deepEqual(viewAsTrace.result, {
          isAdmin: false,
          canReadEvent: true,
          canReadEventAgain: true,
          canReadTaskEventWide: false,
          canReadAssignedTask: true,
        });
        assert.equal(viewAsTrace.queries.length, 4, `Expected 4 authz SQL queries in View As request, got ${viewAsTrace.queries.length}`);

        // Real admin request through AuthGuard gets PLATFORM_MANAGE = true
        const adminReq1 = {
          id: generateId(),
          url: `/events/${eventA}`,
          method: 'GET',
          params: { eventId: eventA },
          query: {},
          headers: {},
          cookies: { cyris_session: sessionToken },
        } as unknown as CyrisRequest;
        assert.equal(await activate(adminReq1), true);
        assert.equal(await authz.authorize({ user: adminReq1.user!, permission: Permissions.PLATFORM_MANAGE }), true);

        // Revoke platform admin role -> next AuthGuard request (even with reused mock user object!) immediately denies!
        await db.delete(roleAssignments).where(eq(roleAssignments.roleId, rolePlatformAdmin));
        try {
          const adminReq2 = {
            id: generateId(),
            url: `/events/${eventA}`,
            method: 'GET',
            params: { eventId: eventA },
            query: {},
            headers: {},
            cookies: { cyris_session: sessionToken },
          } as unknown as CyrisRequest;
          assert.equal(await activate(adminReq2), true);
          assert.notEqual(adminReq1.user, adminReq2.user, 'AuthGuard must allocate a fresh principal per request');
          assert.equal(await authz.authorize({ user: adminReq2.user!, permission: Permissions.PLATFORM_MANAGE }), false);
        } finally {
          await db.insert(roleAssignments).values({ roleId: rolePlatformAdmin, userId: admin.id });
        }
      });

      await t.test('6. disabled user and resource-specific scopes (OWN, ASSIGNED, UNIT, RESTRICTED, SCENARIO)', async () => {
        // Disabled user object denied immediately with 0 SQL
        const disabledTrace = await withSqlTracker(db, () =>
          authz.authorize({ user: startHttpRequest(disabledUser), permission: Permissions.TASK_READ, context: { eventId: eventA } })
        );
        assert.equal(disabledTrace.result, false);
        assert.equal(disabledTrace.queries.length, 0);

        // Spoofed/stale ACTIVE status on DB-disabled user is still denied by DB check!
        const staleActive = startHttpRequest({ ...disabledUser, status: 'ACTIVE' });
        assert.equal(await authz.authorize({ user: staleActive, permission: Permissions.TASK_READ, context: { eventId: eventA } }), false);
        assert.equal(
          await authz.hasEventCapability({ user: staleActive, permission: Permissions.TASK_READ, eventId: eventA, resourceScopes: ['OWN', 'ASSIGNED'] }),
          false
        );

        // Resource-specific decisions within one request
        const workerReq = startHttpRequest(worker);
        // OWN scope: owner matches vs does not match
        assert.equal(
          await authz.authorize({ user: workerReq, permission: Permissions.TASK_UPDATE, context: { eventId: eventA, resourceOwnerId: worker.id } }),
          true
        );
        assert.equal(
          await authz.authorize({ user: workerReq, permission: Permissions.TASK_UPDATE, context: { eventId: eventA, resourceOwnerId: organizer.id } }),
          false
        );
        // ASSIGNED scope: assignee matches vs does not match
        assert.equal(
          await authz.authorize({ user: workerReq, permission: Permissions.TASK_READ, context: { eventId: eventA, resourceAssigneeId: worker.id } }),
          true
        );
        assert.equal(
          await authz.authorize({ user: workerReq, permission: Permissions.TASK_READ, context: { eventId: eventA, resourceAssigneeId: organizer.id } }),
          false
        );
        // UNIT scope: matching active unit vs non-member unit vs archived unit
        const leadReq = startHttpRequest(unitLead);
        assert.equal(await authz.authorize({ user: leadReq, permission: Permissions.TASK_READ, context: { eventId: eventA, unitId: unitA1 } }), true);
        assert.equal(await authz.authorize({ user: leadReq, permission: Permissions.TASK_READ, context: { eventId: eventA, unitId: unitA2 } }), false);
        assert.equal(await authz.authorize({ user: leadReq, permission: Permissions.TASK_READ, context: { eventId: eventA, unitId: unitAArchived } }), false);

        // RESTRICTED & SCENARIO visibility via ResourceAccessService
        assert.equal(await access.canAccessResource(workerReq, taskAssignedToWorker, Permissions.TASK_READ), true);
        assert.equal(await access.canAccessResource(workerReq, taskAssignedOtherRestricted, Permissions.TASK_READ), false);
        assert.equal(await access.canAccessResource(workerReq, taskScenarioSecret, Permissions.TASK_READ), false);
      });

      await t.test('7. rejected promises are evicted and do not poison subsequent calls in the same request', async () => {
        const reqUser = startHttpRequest(worker);
        let failNextAuthz = true;
        const flakyDb = {
          select(...args: Parameters<typeof db.select>) {
            if (failNextAuthz) {
              failNextAuthz = false;
              throw new Error('transient authz db failure');
            }
            return db.select(...args);
          },
        };
        const flakyAuthz = new AuthorizationService({ client: flakyDb } as unknown as DatabaseService);

        await assert.rejects(
          flakyAuthz.authorize({ user: reqUser, permission: Permissions.EVENT_READ, context: { eventId: eventA } }),
          /transient authz db failure/
        );
        // Subsequent call on the same request user must retry cleanly and succeed
        assert.equal(
          await flakyAuthz.authorize({ user: reqUser, permission: Permissions.EVENT_READ, context: { eventId: eventA } }),
          true
        );

        let selectCalls = 0;
        const flakyImpactsDb = {
          select(...args: Parameters<typeof db.select>) {
            selectCalls += 1;
            if (selectCalls === 2) {
              return {
                from() {
                  return {
                    innerJoin() {
                      return {
                        where() {
                          return Promise.reject(new Error('transient disruption db failure'));
                        },
                      };
                    },
                  };
                },
              };
            }
            return db.select(...args);
          },
        };
        await assert.rejects(
          requestModuleImpacts(flakyImpactsDb as unknown as typeof db, eventA, reqUser),
          /transient disruption db failure/
        );
        const recovered = await requestModuleImpacts(db, eventA, reqUser);
        assert.equal(recovered.size, 0);
      });
    } finally {
      await closeDatabaseConnection();
    }
  }
);
