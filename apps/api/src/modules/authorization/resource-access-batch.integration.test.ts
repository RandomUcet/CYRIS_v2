import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { and, eq, inArray } from 'drizzle-orm';
import { ForbiddenException } from '@nestjs/common';
import {
  getDbClient,
  closeDatabaseConnection,
  users,
  events,
  organizationalUnits,
  unitCapabilities,
  eventMemberships,
  membershipUnitAssignments,
  roles,
  rolePermissions,
  roleAssignments,
  resources,
  resourceAccessControl,
  resourceAssignments,
  operationalTasks,
  labAnalyses,
  labAnalysisEvidence,
  forensicAnalyses,
  evidence,
  MembershipStatus,
  ResourceVisibility,
} from '@cyris/db';
import { generateId, Permissions, PermissionScopes, type PermissionKey } from '@cyris/shared';
import { UnitCapabilityKeys } from '@cyris/contracts';
import type { DatabaseService } from '../database/database.service.js';
import { AuthorizationService } from './authorization.service.js';
import {
  ResourceAccessService,
  beginResourceAccessRequest,
} from '../resources/resource-access.service.js';
import { WorkspaceResolverService } from '../events/workspace-resolver.service.js';
import type { AuthenticatedUser } from '../auth/session.service.js';
import { requireVerifiedIsolatedDatabase } from '../../regression/isolated-postgres-harness.js';

const url = requireVerifiedIsolatedDatabase();

function withSqlQueryCounter<T>(
  db: ReturnType<typeof getDbClient>,
  fn: () => Promise<T>
): Promise<{ result: T; sqlCount: number }> {
  const session = (db as unknown as { session: { logger: { logQuery(query: string, params: unknown[]): void } } }).session;
  const originalLogger = session.logger;
  let sqlCount = 0;
  session.logger = {
    logQuery(_query: string, _params: unknown[]) {
      sqlCount += 1;
    },
  };
  return fn()
    .then((result) => ({ result, sqlCount }))
    .finally(() => {
      session.logger = originalLogger;
    });
}

test(
  'ResourceAccessService batch equivalence, SQL reduction, and WorkspaceResolverService batching',
  { skip: !url && 'Requires explicitly isolated local PostgreSQL' },
  async (t) => {
    const db = getDbClient({ url: url!, max: 6 });
    const database = { client: db } as DatabaseService;
    const authz = new AuthorizationService(database);
    const access = new ResourceAccessService(database, authz);
    const workspaceResolver = new WorkspaceResolverService(database, authz);

    const eventA = generateId();
    const eventB = generateId();

    const unitA = generateId();
    const unitB = generateId();
    const unitArchived = generateId();
    const unitForeign = generateId();

    const adminId = generateId();
    const organizerId = generateId();
    const unitMemberId = generateId();
    const ownOnlyId = generateId();
    const assignedOnlyId = generateId();
    const archivedUnitUserId = generateId();
    const outsiderId = generateId();
    const disabledId = generateId();
    const inactiveMemberId = generateId();
    const requesterId = generateId();

    const makeUser = (id: string, displayName: string, status: AuthenticatedUser['status'] = 'ACTIVE'): AuthenticatedUser => ({
      id,
      email: `acl-batch-${id}@example.test`,
      displayName,
      status,
    });

    const platformAdmin = makeUser(adminId, 'Platform Admin');
    const organizer = makeUser(organizerId, 'Organizer');
    const unitMember = makeUser(unitMemberId, 'Unit A Member');
    const ownOnlyUser = makeUser(ownOnlyId, 'Own Scope User');
    const assignedOnlyUser = makeUser(assignedOnlyId, 'Assigned Scope User');
    const archivedUnitUser = makeUser(archivedUnitUserId, 'Archived Unit User');
    const outsider = makeUser(outsiderId, 'Outsider');
    const disabledUser = makeUser(disabledId, 'Disabled User', 'DISABLED');
    const inactiveMember = makeUser(inactiveMemberId, 'Inactive Member');
    const requester = makeUser(requesterId, 'Analysis Requester');

    const allUsers = [
      platformAdmin,
      organizer,
      unitMember,
      ownOnlyUser,
      assignedOnlyUser,
      archivedUnitUser,
      outsider,
      disabledUser,
      inactiveMember,
      requester,
    ];

    const memOrganizerA = generateId();
    const memOrganizerB = generateId();
    const memUnitMemberA = generateId();
    const memUnitMemberB = generateId();
    const memOwnA = generateId();
    const memAssignedA = generateId();
    const memArchivedA = generateId();
    const memDisabledA = generateId();
    const memInactiveA = generateId();
    const memRequesterA = generateId();

    const rolePlatformAdmin = generateId();
    const roleOrganizerA = generateId();
    const roleOrganizerB = generateId();
    const roleUnitMemberA = generateId();
    const roleUnitMemberB = generateId();
    const roleOwnA = generateId();
    const roleAssignedA = generateId();
    const roleArchivedA = generateId();
    const roleRequesterA = generateId();

    // Resources covering all visibilities, grants, assignments, ownership, and domain rules
    const resEventUnitA = generateId();
    const resEventUnitB = generateId();
    const resUnitOwnUnitA = generateId();
    const resUnitOtherUnitB = generateId();
    const resUnitOtherWithUserGrant = generateId();
    const resUnitOtherWithUnitAGrant = generateId();
    const resUnitOtherWithArchivedUnitGrant = generateId();
    const resUnitOtherWithUserAssignment = generateId();
    const resUnitOtherWithUnitAAssignment = generateId();
    const resRestrictedOwnedByOwnUser = generateId();
    const resRestrictedAssignedToUser = generateId();
    const resRestrictedAssignedToUnitA = generateId();
    const resRestrictedUserGrant = generateId();
    const resRestrictedUnitAGrant = generateId();
    const resRestrictedNoAccess = generateId();
    const resScenarioNoGrant = generateId();
    const resScenarioUserGrant = generateId();
    const resScenarioUnitAGrant = generateId();
    const resPrivateControl = generateId();
    const resTaskAssignedUser = generateId();
    const resTaskAssignedUnitA = generateId();
    const resTaskUnassigned = generateId();
    const resForensicOwnedRequest = generateId();
    const resForensicOther = generateId();
    const resLabOwnedRequest = generateId();
    const resLabUnclaimedUnitA = generateId();
    const resLabRestricted = generateId();
    const resLabWithScenarioInput = generateId();
    const resEvidenceScenario = generateId();
    const resForeignEventB = generateId();

    try {
      await db.insert(users).values(
        allUsers.map((u) => ({
          id: u.id,
          email: u.email,
          displayName: u.displayName,
          status: u.status,
        }))
      );

      await db.insert(events).values([
        { id: eventA, slug: `acl-a-${eventA.slice(0, 8)}`, name: 'ACL Batch Event A' },
        { id: eventB, slug: `acl-b-${eventB.slice(0, 8)}`, name: 'ACL Batch Event B' },
      ]);

      await db.insert(organizationalUnits).values([
        { id: unitA, eventId: eventA, name: 'Unit Alpha', slug: 'unit-alpha' },
        { id: unitB, eventId: eventA, name: 'Unit Beta', slug: 'unit-beta' },
        { id: unitArchived, eventId: eventA, name: 'Archived Unit', slug: 'unit-archived', archivedAt: new Date() },
        { id: unitForeign, eventId: eventB, name: 'Foreign Unit', slug: 'unit-foreign' },
      ]);

      await db.insert(unitCapabilities).values([
        { unitId: unitA, capabilityKey: UnitCapabilityKeys.INVESTIGATION },
        { unitId: unitA, capabilityKey: UnitCapabilityKeys.EVIDENCE },
        { unitId: unitB, capabilityKey: UnitCapabilityKeys.CRISIS_MANAGEMENT },
      ]);

      await db.insert(eventMemberships).values([
        { id: memOrganizerA, eventId: eventA, userId: organizerId, status: MembershipStatus.ACTIVE },
        { id: memOrganizerB, eventId: eventB, userId: organizerId, status: MembershipStatus.ACTIVE },
        { id: memUnitMemberA, eventId: eventA, userId: unitMemberId, status: MembershipStatus.ACTIVE },
        { id: memUnitMemberB, eventId: eventB, userId: unitMemberId, status: MembershipStatus.ACTIVE },
        { id: memOwnA, eventId: eventA, userId: ownOnlyId, status: MembershipStatus.ACTIVE },
        { id: memAssignedA, eventId: eventA, userId: assignedOnlyId, status: MembershipStatus.ACTIVE },
        { id: memArchivedA, eventId: eventA, userId: archivedUnitUserId, status: MembershipStatus.ACTIVE },
        { id: memDisabledA, eventId: eventA, userId: disabledId, status: MembershipStatus.ACTIVE },
        { id: memInactiveA, eventId: eventA, userId: inactiveMemberId, status: MembershipStatus.INACTIVE },
        { id: memRequesterA, eventId: eventA, userId: requesterId, status: MembershipStatus.ACTIVE },
      ]);

      await db.insert(membershipUnitAssignments).values([
        { membershipId: memOrganizerA, unitId: unitA },
        { membershipId: memUnitMemberA, unitId: unitA },
        { membershipId: memUnitMemberB, unitId: unitForeign },
        { membershipId: memOwnA, unitId: unitA },
        { membershipId: memAssignedA, unitId: unitA },
        { membershipId: memArchivedA, unitId: unitArchived },
        { membershipId: memDisabledA, unitId: unitA },
        { membershipId: memInactiveA, unitId: unitA },
        { membershipId: memRequesterA, unitId: unitA },
      ]);

      await db.insert(roles).values([
        { id: rolePlatformAdmin, eventId: null, name: 'Platform Admin', slug: `pa-${rolePlatformAdmin.slice(0, 8)}` },
        { id: roleOrganizerA, eventId: eventA, name: 'Organizer A', slug: 'org-a' },
        { id: roleOrganizerB, eventId: eventB, name: 'Organizer B', slug: 'org-b' },
        { id: roleUnitMemberA, eventId: eventA, name: 'Unit A Investigator', slug: 'unit-a-inv' },
        { id: roleUnitMemberB, eventId: eventB, name: 'Foreign Investigator', slug: 'unit-b-inv' },
        { id: roleOwnA, eventId: eventA, name: 'Own Reader', slug: 'own-reader' },
        { id: roleAssignedA, eventId: eventA, name: 'Assigned Worker', slug: 'assigned-worker' },
        { id: roleArchivedA, eventId: eventA, name: 'Archived Role', slug: 'archived-role' },
        { id: roleRequesterA, eventId: eventA, name: 'Analysis Requester', slug: 'analysis-requester' },
      ]);

      await db.insert(rolePermissions).values([
        // Platform admin
        { roleId: rolePlatformAdmin, permissionKey: Permissions.PLATFORM_MANAGE, scope: PermissionScopes.PLATFORM },
        // Organizer A: EVENT-scoped permissions + SCENARIO_READ + LAB_CORRECT + admin
        { roleId: roleOrganizerA, permissionKey: Permissions.REGISTRY_READ, scope: PermissionScopes.EVENT },
        { roleId: roleOrganizerA, permissionKey: Permissions.SCENARIO_READ, scope: PermissionScopes.EVENT },
        { roleId: roleOrganizerA, permissionKey: Permissions.TASK_READ, scope: PermissionScopes.EVENT },
        { roleId: roleOrganizerA, permissionKey: Permissions.LAB_READ, scope: PermissionScopes.EVENT },
        { roleId: roleOrganizerA, permissionKey: Permissions.LAB_CORRECT, scope: PermissionScopes.EVENT },
        { roleId: roleOrganizerA, permissionKey: Permissions.FORENSICS_READ, scope: PermissionScopes.EVENT },
        { roleId: roleOrganizerA, permissionKey: Permissions.UNIT_MANAGE, scope: PermissionScopes.EVENT },
        { roleId: roleOrganizerA, permissionKey: Permissions.AUDIT_READ, scope: PermissionScopes.EVENT },
        { roleId: roleOrganizerA, permissionKey: Permissions.COMMAND_READ, scope: PermissionScopes.EVENT },
        // Organizer B
        { roleId: roleOrganizerB, permissionKey: Permissions.REGISTRY_READ, scope: PermissionScopes.EVENT },
        // Unit A member: EVENT REGISTRY_READ? No, test UNIT + ASSIGNED + OWN mix and also UNIT-scoped AUDIT_READ/COMMAND_READ for workspace test
        { roleId: roleUnitMemberA, permissionKey: Permissions.REGISTRY_READ, scope: PermissionScopes.UNIT },
        { roleId: roleUnitMemberA, permissionKey: Permissions.REGISTRY_READ, scope: PermissionScopes.ASSIGNED },
        { roleId: roleUnitMemberA, permissionKey: Permissions.CASE_READ, scope: PermissionScopes.UNIT },
        { roleId: roleUnitMemberA, permissionKey: Permissions.TASK_READ, scope: PermissionScopes.ASSIGNED },
        { roleId: roleUnitMemberA, permissionKey: Permissions.LAB_READ, scope: PermissionScopes.ASSIGNED },
        // UNIT-scoped AUDIT_READ & COMMAND_READ must NOT grant event-wide admin/command access in workspace resolver!
        { roleId: roleUnitMemberA, permissionKey: Permissions.AUDIT_READ, scope: PermissionScopes.UNIT },
        { roleId: roleUnitMemberA, permissionKey: Permissions.COMMAND_READ, scope: PermissionScopes.UNIT },
        // Foreign member in event B
        { roleId: roleUnitMemberB, permissionKey: Permissions.REGISTRY_READ, scope: PermissionScopes.EVENT },
        // Own-only user
        { roleId: roleOwnA, permissionKey: Permissions.REGISTRY_READ, scope: PermissionScopes.OWN },
        // Assigned-only user
        { roleId: roleAssignedA, permissionKey: Permissions.REGISTRY_READ, scope: PermissionScopes.ASSIGNED },
        { roleId: roleAssignedA, permissionKey: Permissions.TASK_READ, scope: PermissionScopes.ASSIGNED },
        // Archived-unit role
        { roleId: roleArchivedA, permissionKey: Permissions.REGISTRY_READ, scope: PermissionScopes.EVENT },
        // Analysis requester (LAB_REQUEST + FORENSICS_REQUEST at OWN/EVENT, NO LAB_READ/FORENSICS_READ)
        { roleId: roleRequesterA, permissionKey: Permissions.LAB_REQUEST, scope: PermissionScopes.OWN },
        { roleId: roleRequesterA, permissionKey: Permissions.FORENSICS_REQUEST, scope: PermissionScopes.OWN },
      ]);

      await db.insert(roleAssignments).values([
        { roleId: rolePlatformAdmin, userId: adminId, membershipId: null, unitId: null },
        { roleId: roleOrganizerA, userId: null, membershipId: memOrganizerA, unitId: null },
        { roleId: roleOrganizerB, userId: null, membershipId: memOrganizerB, unitId: null },
        { roleId: roleUnitMemberA, userId: null, membershipId: memUnitMemberA, unitId: unitA },
        { roleId: roleUnitMemberB, userId: null, membershipId: memUnitMemberB, unitId: unitForeign },
        { roleId: roleOwnA, userId: null, membershipId: memOwnA, unitId: null },
        { roleId: roleAssignedA, userId: null, membershipId: memAssignedA, unitId: null },
        { roleId: roleArchivedA, userId: null, membershipId: memArchivedA, unitId: unitArchived },
        { roleId: roleOrganizerA, userId: null, membershipId: memDisabledA, unitId: null },
        { roleId: roleOrganizerA, userId: null, membershipId: memInactiveA, unitId: null },
        { roleId: roleRequesterA, userId: null, membershipId: memRequesterA, unitId: null },
      ]);

      await db.insert(resources).values([
        { id: resEventUnitA, eventId: eventA, resourceType: 'person', visibility: ResourceVisibility.EVENT, owningUnitId: unitA, ownerUserId: organizerId },
        { id: resEventUnitB, eventId: eventA, resourceType: 'person', visibility: ResourceVisibility.EVENT, owningUnitId: unitB, ownerUserId: organizerId },
        { id: resUnitOwnUnitA, eventId: eventA, resourceType: 'person', visibility: ResourceVisibility.UNIT, owningUnitId: unitA, ownerUserId: organizerId },
        { id: resUnitOtherUnitB, eventId: eventA, resourceType: 'person', visibility: ResourceVisibility.UNIT, owningUnitId: unitB, ownerUserId: organizerId },
        { id: resUnitOtherWithUserGrant, eventId: eventA, resourceType: 'person', visibility: ResourceVisibility.UNIT, owningUnitId: unitB, ownerUserId: organizerId },
        { id: resUnitOtherWithUnitAGrant, eventId: eventA, resourceType: 'person', visibility: ResourceVisibility.UNIT, owningUnitId: unitB, ownerUserId: organizerId },
        { id: resUnitOtherWithArchivedUnitGrant, eventId: eventA, resourceType: 'person', visibility: ResourceVisibility.UNIT, owningUnitId: unitB, ownerUserId: organizerId },
        { id: resUnitOtherWithUserAssignment, eventId: eventA, resourceType: 'person', visibility: ResourceVisibility.UNIT, owningUnitId: unitB, ownerUserId: organizerId },
        { id: resUnitOtherWithUnitAAssignment, eventId: eventA, resourceType: 'person', visibility: ResourceVisibility.UNIT, owningUnitId: unitB, ownerUserId: organizerId },
        { id: resRestrictedOwnedByOwnUser, eventId: eventA, resourceType: 'person', visibility: ResourceVisibility.RESTRICTED, owningUnitId: unitB, ownerUserId: ownOnlyId },
        { id: resRestrictedAssignedToUser, eventId: eventA, resourceType: 'person', visibility: ResourceVisibility.RESTRICTED, owningUnitId: unitB, ownerUserId: organizerId },
        { id: resRestrictedAssignedToUnitA, eventId: eventA, resourceType: 'person', visibility: ResourceVisibility.RESTRICTED, owningUnitId: unitB, ownerUserId: organizerId },
        { id: resRestrictedUserGrant, eventId: eventA, resourceType: 'person', visibility: ResourceVisibility.RESTRICTED, owningUnitId: unitB, ownerUserId: organizerId },
        { id: resRestrictedUnitAGrant, eventId: eventA, resourceType: 'person', visibility: ResourceVisibility.RESTRICTED, owningUnitId: unitB, ownerUserId: organizerId },
        { id: resRestrictedNoAccess, eventId: eventA, resourceType: 'person', visibility: ResourceVisibility.RESTRICTED, owningUnitId: unitB, ownerUserId: organizerId },
        { id: resScenarioNoGrant, eventId: eventA, resourceType: 'person', visibility: ResourceVisibility.SCENARIO, owningUnitId: unitA, ownerUserId: organizerId },
        { id: resScenarioUserGrant, eventId: eventA, resourceType: 'person', visibility: ResourceVisibility.SCENARIO, owningUnitId: unitA, ownerUserId: organizerId },
        { id: resScenarioUnitAGrant, eventId: eventA, resourceType: 'person', visibility: ResourceVisibility.SCENARIO, owningUnitId: unitA, ownerUserId: organizerId },
        { id: resPrivateControl, eventId: eventA, resourceType: 'exercise_disruption', visibility: ResourceVisibility.EVENT, owningUnitId: unitA, ownerUserId: organizerId },
        { id: resTaskAssignedUser, eventId: eventA, resourceType: 'operational_task', visibility: ResourceVisibility.UNIT, owningUnitId: unitB, ownerUserId: organizerId },
        { id: resTaskAssignedUnitA, eventId: eventA, resourceType: 'operational_task', visibility: ResourceVisibility.UNIT, owningUnitId: unitB, ownerUserId: organizerId },
        { id: resTaskUnassigned, eventId: eventA, resourceType: 'operational_task', visibility: ResourceVisibility.EVENT, owningUnitId: unitB, ownerUserId: organizerId },
        { id: resForensicOwnedRequest, eventId: eventA, resourceType: 'forensic_analysis', visibility: ResourceVisibility.EVENT, owningUnitId: unitB, ownerUserId: requesterId },
        { id: resForensicOther, eventId: eventA, resourceType: 'forensic_analysis', visibility: ResourceVisibility.EVENT, owningUnitId: unitB, ownerUserId: organizerId },
        { id: resLabOwnedRequest, eventId: eventA, resourceType: 'lab_analysis', visibility: ResourceVisibility.EVENT, owningUnitId: unitB, ownerUserId: requesterId },
        { id: resLabUnclaimedUnitA, eventId: eventA, resourceType: 'lab_analysis', visibility: ResourceVisibility.UNIT, owningUnitId: unitA, ownerUserId: organizerId },
        { id: resLabRestricted, eventId: eventA, resourceType: 'lab_analysis', visibility: ResourceVisibility.RESTRICTED, owningUnitId: unitB, ownerUserId: requesterId },
        { id: resEvidenceScenario, eventId: eventA, resourceType: 'evidence', visibility: ResourceVisibility.SCENARIO, owningUnitId: unitB, ownerUserId: organizerId },
        { id: resLabWithScenarioInput, eventId: eventA, resourceType: 'lab_analysis', visibility: ResourceVisibility.EVENT, owningUnitId: unitA, ownerUserId: organizerId },
        { id: resForeignEventB, eventId: eventB, resourceType: 'person', visibility: ResourceVisibility.EVENT, owningUnitId: unitForeign, ownerUserId: organizerId },
      ]);

      await db.insert(resourceAccessControl).values([
        { resourceId: resUnitOtherWithUserGrant, principalType: 'USER', principalId: unitMemberId },
        { resourceId: resUnitOtherWithUnitAGrant, principalType: 'UNIT', principalId: unitA },
        { resourceId: resUnitOtherWithArchivedUnitGrant, principalType: 'UNIT', principalId: unitArchived },
        { resourceId: resRestrictedUserGrant, principalType: 'USER', principalId: unitMemberId },
        { resourceId: resRestrictedUserGrant, principalType: 'USER', principalId: outsiderId },
        { resourceId: resRestrictedUnitAGrant, principalType: 'UNIT', principalId: unitA },
        { resourceId: resScenarioUserGrant, principalType: 'USER', principalId: unitMemberId },
        { resourceId: resScenarioUnitAGrant, principalType: 'UNIT', principalId: unitA },
      ]);

      await db.insert(resourceAssignments).values([
        { eventId: eventA, resourceId: resUnitOtherWithUserAssignment, userId: unitMemberId },
        { eventId: eventA, resourceId: resUnitOtherWithUnitAAssignment, unitId: unitA },
        { eventId: eventA, resourceId: resRestrictedAssignedToUser, userId: assignedOnlyId },
        { eventId: eventA, resourceId: resRestrictedAssignedToUnitA, unitId: unitA },
      ]);

      await db.insert(operationalTasks).values([
        { id: resTaskAssignedUser, eventId: eventA, taskNumber: 'TSK-B1', title: 'Assigned User Task', assignedUserId: assignedOnlyId, createdByUserId: organizerId },
        { id: resTaskAssignedUnitA, eventId: eventA, taskNumber: 'TSK-B2', title: 'Assigned Unit Task', assignedUnitId: unitA, createdByUserId: organizerId },
        { id: resTaskUnassigned, eventId: eventA, taskNumber: 'TSK-B3', title: 'Unassigned Task', createdByUserId: organizerId },
      ]);

      await db.insert(forensicAnalyses).values([
        { id: resForensicOwnedRequest, eventId: eventA, analysisNumber: 'FOR-B1', analysisType: 'DISK', requestedByUserId: requesterId, requestedFromUnitId: unitA },
        { id: resForensicOther, eventId: eventA, analysisNumber: 'FOR-B2', analysisType: 'MEMORY', requestedByUserId: organizerId, requestedFromUnitId: unitB },
      ]);

      await db.insert(evidence).values([
        { id: resEvidenceScenario, evidenceNumber: 'EV-SCEN-1', title: 'Scenario Evidence', evidenceType: 'sample', currentHolderId: organizerId },
      ]);

      await db.insert(labAnalyses).values([
        { id: resLabOwnedRequest, analysisNumber: 'LAB-B1', analysisType: 'TOX', status: 'REQUESTED', requestedByUserId: requesterId, assignedUnitId: unitB },
        { id: resLabUnclaimedUnitA, analysisNumber: 'LAB-B2', analysisType: 'CHEM', status: 'REQUESTED', requestedByUserId: organizerId, assignedUnitId: unitA, assignedToUserId: null },
        { id: resLabRestricted, analysisNumber: 'LAB-B3', analysisType: 'BIO', status: 'IN_PROGRESS', requestedByUserId: requesterId, assignedUnitId: unitB },
        { id: resLabWithScenarioInput, analysisNumber: 'LAB-B4', analysisType: 'RAD', status: 'REQUESTED', requestedByUserId: organizerId, assignedUnitId: unitA },
      ]);

      await db.insert(labAnalysisEvidence).values([
        { analysisId: resLabWithScenarioInput, evidenceId: resEvidenceScenario },
      ]);

      const eventARegistryIds = [
        resEventUnitA,
        resEventUnitB,
        resUnitOwnUnitA,
        resUnitOtherUnitB,
        resUnitOtherWithUserGrant,
        resUnitOtherWithUnitAGrant,
        resUnitOtherWithArchivedUnitGrant,
        resUnitOtherWithUserAssignment,
        resUnitOtherWithUnitAAssignment,
        resRestrictedOwnedByOwnUser,
        resRestrictedAssignedToUser,
        resRestrictedAssignedToUnitA,
        resRestrictedUserGrant,
        resRestrictedUnitAGrant,
        resRestrictedNoAccess,
        resScenarioNoGrant,
        resScenarioUserGrant,
        resScenarioUnitAGrant,
        resPrivateControl,
      ];

      await t.test('100% parity between canAccessResource() and filterAccessibleResourceIds() across all principals and permissions', async () => {
        const matrix: Array<{ user: AuthenticatedUser; permission: PermissionKey; ids: string[] }> = [
          ...allUsers.map((u) => ({ user: u, permission: Permissions.REGISTRY_READ as PermissionKey, ids: eventARegistryIds })),
          ...[platformAdmin, organizer, unitMember, assignedOnlyUser, outsider].map((u) => ({
            user: u,
            permission: Permissions.TASK_READ as PermissionKey,
            ids: [resTaskAssignedUser, resTaskAssignedUnitA, resTaskUnassigned],
          })),
          ...[platformAdmin, organizer, requester, outsider].map((u) => ({
            user: u,
            permission: Permissions.FORENSICS_READ as PermissionKey,
            ids: [resForensicOwnedRequest, resForensicOther],
          })),
          ...[platformAdmin, organizer, unitMember, requester, outsider].map((u) => ({
            user: u,
            permission: Permissions.LAB_READ as PermissionKey,
            ids: [resLabOwnedRequest, resLabUnclaimedUnitA, resLabRestricted, resLabWithScenarioInput],
          })),
        ];

        for (const { user, permission, ids } of matrix) {
          const singleExpected = new Set<string>();
          for (const id of ids) {
            if (await access.canAccessResource(user, id, permission)) {
              singleExpected.add(id);
            }
          }
          const batchActual = await access.filterAccessibleResourceIds(user, eventA, ids, permission);
          assert.deepEqual(
            Array.from(batchActual).sort(),
            Array.from(singleExpected).sort(),
            `Mismatch for user=${user.displayName} permission=${permission}`
          );
        }

        // Spot-check critical security invariants directly
        const adminSet = await access.filterAccessibleResourceIds(platformAdmin, eventA, eventARegistryIds, Permissions.REGISTRY_READ);
        assert.equal(adminSet.size, eventARegistryIds.length);

        const organizerLabSet = await access.filterAccessibleResourceIds(
          organizer,
          eventA,
          [resLabOwnedRequest, resLabUnclaimedUnitA, resLabRestricted, resLabWithScenarioInput],
          Permissions.LAB_READ
        );
        // Organizer has LAB_CORRECT so RESTRICTED lab is visible, but lab linked to SCENARIO evidence is blocked!
        assert.equal(organizerLabSet.has(resLabRestricted), true);
        assert.equal(organizerLabSet.has(resLabWithScenarioInput), false);

        const unitMemberLabSet = await access.filterAccessibleResourceIds(
          unitMember,
          eventA,
          [resLabOwnedRequest, resLabUnclaimedUnitA, resLabRestricted],
          Permissions.LAB_READ
        );
        // Unclaimed REQUESTED lab in unitA is visible via ASSIGNED inbox rule
        assert.equal(unitMemberLabSet.has(resLabUnclaimedUnitA), true);
        assert.equal(unitMemberLabSet.has(resLabRestricted), false);

        const requesterLabSet = await access.filterAccessibleResourceIds(
          requester,
          eventA,
          [resLabOwnedRequest, resLabUnclaimedUnitA],
          Permissions.LAB_READ
        );
        assert.equal(requesterLabSet.has(resLabOwnedRequest), true);
        assert.equal(requesterLabSet.has(resLabUnclaimedUnitA), false);

        const requesterForensicSet = await access.filterAccessibleResourceIds(
          requester,
          eventA,
          [resForensicOwnedRequest, resForensicOther],
          Permissions.FORENSICS_READ
        );
        assert.equal(requesterForensicSet.has(resForensicOwnedRequest), true);
        assert.equal(requesterForensicSet.has(resForensicOther), false);

        // Archived unit member, disabled user, inactive member, and outsider get empty sets
        for (const deniedUser of [archivedUnitUser, disabledUser, inactiveMember, outsider]) {
          const deniedSet = await access.filterAccessibleResourceIds(
            deniedUser,
            eventA,
            eventARegistryIds,
            Permissions.REGISTRY_READ
          );
          assert.equal(deniedSet.size, 0, `Expected 0 accessible for ${deniedUser.displayName}`);
        }
      });

      await t.test('single-resource multi-permission ACL preserves independent grants and reduces SQL on real PostgreSQL', async () => {
        const taskPermissions: PermissionKey[] = [
          Permissions.TASK_READ, Permissions.TASK_ASSIGN, Permissions.TASK_ACKNOWLEDGE,
          Permissions.TASK_WORK, Permissions.TASK_COMPLETE, Permissions.TASK_CANCEL,
        ];
        const analysisPermissions: PermissionKey[] = [
          Permissions.LAB_READ, Permissions.LAB_ACCEPT, Permissions.LAB_CORRECT,
          Permissions.FORENSICS_READ, Permissions.TASK_WORK,
        ];
        const cases: Array<{
          user: AuthenticatedUser; id: string; permissions: PermissionKey[]; expected: PermissionKey[];
        }> = [
          { user: assignedOnlyUser, id: resTaskAssignedUser, permissions: taskPermissions, expected: [Permissions.TASK_READ] },
          { user: assignedOnlyUser, id: resTaskUnassigned, permissions: taskPermissions, expected: [] },
          { user: disabledUser, id: resTaskAssignedUser, permissions: taskPermissions, expected: [] },
          { user: inactiveMember, id: resTaskAssignedUser, permissions: taskPermissions, expected: [] },
          { user: outsider, id: resTaskAssignedUser, permissions: taskPermissions, expected: [] },
          { user: platformAdmin, id: resTaskAssignedUser, permissions: taskPermissions, expected: taskPermissions },
          { user: requester, id: resLabOwnedRequest, permissions: analysisPermissions, expected: [Permissions.LAB_READ] },
          { user: requester, id: resForensicOwnedRequest, permissions: analysisPermissions, expected: [Permissions.FORENSICS_READ] },
          { user: requester, id: resForensicOther, permissions: analysisPermissions, expected: [] },
          { user: unitMember, id: resLabUnclaimedUnitA, permissions: analysisPermissions, expected: [Permissions.LAB_READ] },
          { user: organizer, id: resLabWithScenarioInput, permissions: analysisPermissions, expected: [] },
          { user: unitMember, id: resPrivateControl, permissions: analysisPermissions, expected: [] },
        ];
        for (const { user, id, permissions, expected } of cases) {
          const actual = await access.canAccessResourcePermissions(user, id, [...permissions, permissions[0]!]);
          assert.deepEqual([...actual].sort(), [...expected].sort(), user.displayName + ' / ' + id);
        }

        // Measure the exact same permissions without a request cache.
        const separate = await withSqlQueryCounter(db, async () => {
          const allowed = new Set<PermissionKey>();
          for (const permission of taskPermissions) {
            if (await access.canAccessResource(assignedOnlyUser, resTaskAssignedUser, permission)) allowed.add(permission);
          }
          return allowed;
        });
        const batched = await withSqlQueryCounter(db, () =>
          access.canAccessResourcePermissions(assignedOnlyUser, resTaskAssignedUser, taskPermissions)
        );
        assert.deepEqual([...batched.result], [...separate.result]);
        assert.ok(batched.sqlCount * 2 < separate.sqlCount,
          `Expected multi-permission evaluation to halve SQL at minimum: ${batched.sqlCount} vs ${separate.sqlCount}`);

        await db.delete(rolePermissions).where(and(
          eq(rolePermissions.roleId, roleAssignedA),
          eq(rolePermissions.permissionKey, Permissions.TASK_READ)
        ));
        try {
          const nextRequest: AuthenticatedUser = { ...assignedOnlyUser };
          beginResourceAccessRequest(nextRequest);
          assert.equal((await access.canAccessResourcePermissions(nextRequest, resTaskAssignedUser, taskPermissions)).size, 0);
        } finally {
          await db.insert(rolePermissions).values({
            roleId: roleAssignedA, permissionKey: Permissions.TASK_READ, scope: PermissionScopes.ASSIGNED,
          });
        }
      });

      await t.test('cross-event isolation excludes foreign event resources even for dual-event members and platform admins', async () => {
        const mixedIds = [resEventUnitA, resForeignEventB, generateId()];
        for (const u of [platformAdmin, organizer, unitMember]) {
          const allowedInA = await access.filterAccessibleResourceIds(u, eventA, mixedIds, Permissions.REGISTRY_READ);
          assert.equal(allowedInA.has(resEventUnitA), true);
          assert.equal(allowedInA.has(resForeignEventB), false, `Foreign resource leaked into eventA for ${u.displayName}`);
          assert.equal(allowedInA.size, 1);
        }
      });

      await t.test('revocation takes effect immediately without cross-request cache; WeakMap only memoizes within a single request object', async () => {
        // Without beginResourceAccessRequest, same user object sees revocation immediately
        assert.equal((await access.filterAccessibleResourceIds(organizer, eventA, [resEventUnitA], Permissions.REGISTRY_READ)).has(resEventUnitA), true);
        await db.update(eventMemberships).set({ status: MembershipStatus.INACTIVE }).where(eq(eventMemberships.id, memOrganizerA));
        try {
          assert.equal((await access.filterAccessibleResourceIds(organizer, eventA, [resEventUnitA], Permissions.REGISTRY_READ)).has(resEventUnitA), false);
          assert.equal(await access.canAccessResource(organizer, resEventUnitA, Permissions.REGISTRY_READ), false);
        } finally {
          await db.update(eventMemberships).set({ status: MembershipStatus.ACTIVE }).where(eq(eventMemberships.id, memOrganizerA));
        }

        // Per-request WeakMap memoization on a fresh request principal reduces SQL on repeated calls
        const reqUser1: AuthenticatedUser = { ...organizer };
        beginResourceAccessRequest(reqUser1);
        const first = await withSqlQueryCounter(db, () =>
          access.filterAccessibleResourceIds(reqUser1, eventA, [resEventUnitA, resEventUnitB], Permissions.REGISTRY_READ)
        );
        const second = await withSqlQueryCounter(db, () =>
          access.filterAccessibleResourceIds(reqUser1, eventA, [resEventUnitA, resEventUnitB], Permissions.REGISTRY_READ)
        );
        assert.equal(first.result.size, 2);
        assert.equal(second.result.size, 2);
        assert.ok(second.sqlCount < first.sqlCount, `Expected WeakMap memoization to reduce SQL (${second.sqlCount} < ${first.sqlCount})`);

        // A new HTTP request creates a fresh AuthenticatedUser object and immediately sees revocation
        await db.delete(rolePermissions).where(and(eq(rolePermissions.roleId, roleOrganizerA), eq(rolePermissions.permissionKey, Permissions.REGISTRY_READ)));
        try {
          const reqUser2: AuthenticatedUser = { ...organizer };
          beginResourceAccessRequest(reqUser2);
          const afterRevoke = await access.filterAccessibleResourceIds(reqUser2, eventA, [resEventUnitA], Permissions.REGISTRY_READ);
          assert.equal(afterRevoke.size, 0);
        } finally {
          await db.insert(rolePermissions).values({
            roleId: roleOrganizerA,
            permissionKey: Permissions.REGISTRY_READ,
            scope: PermissionScopes.EVENT,
          });
        }
      });

      await t.test('batch ACL reduces SQL queries by >30x vs N+1 on 60 mixed resources', async () => {
        const bulkIds: string[] = [];
        const bulkRows: Array<typeof resources.$inferInsert> = [];
        for (let i = 0; i < 60; i++) {
          const id = generateId();
          bulkIds.push(id);
          bulkRows.push({
            id,
            eventId: eventA,
            resourceType: 'person',
            visibility:
              i % 4 === 0
                ? ResourceVisibility.EVENT
                : i % 4 === 1
                  ? ResourceVisibility.UNIT
                  : i % 4 === 2
                    ? ResourceVisibility.RESTRICTED
                    : ResourceVisibility.SCENARIO,
            owningUnitId: i % 2 === 0 ? unitA : unitB,
            ownerUserId: i % 6 === 0 ? unitMemberId : organizerId,
          });
        }
        await db.insert(resources).values(bulkRows);

        const nPlusOne = await withSqlQueryCounter(db, async () => {
          const set = new Set<string>();
          for (const id of bulkIds) {
            if (await access.canAccessResource(unitMember, id, Permissions.REGISTRY_READ)) {
              set.add(id);
            }
          }
          return set;
        });

        const batched = await withSqlQueryCounter(db, () =>
          access.filterAccessibleResourceIds(unitMember, eventA, bulkIds, Permissions.REGISTRY_READ)
        );

        assert.deepEqual(Array.from(batched.result).sort(), Array.from(nPlusOne.result).sort());
        assert.ok(nPlusOne.sqlCount > 300, `Expected N+1 to run >300 queries, got ${nPlusOne.sqlCount}`);
        assert.ok(batched.sqlCount <= 10, `Expected batched ACL to run <=10 queries, got ${batched.sqlCount}`);

        await db.delete(resources).where(inArray(resources.id, bulkIds));
      });

      await t.test('WorkspaceResolverService batches capability & exact-event authorization with strict parity', async () => {
        // 1. Unit member has UNIT-scoped AUDIT_READ & COMMAND_READ; must NOT receive admin section or command nav
        const unitWs = await withSqlQueryCounter(db, () => workspaceResolver.resolveWorkspace(unitMember, eventA));
        assert.ok(unitWs.sqlCount <= 15, `Expected resolveWorkspace <=15 SQL queries, got ${unitWs.sqlCount}`);
        assert.equal(unitWs.result.sections.some((s) => s.id === 'admin-section'), false);
        assert.equal(
          unitWs.result.sections.some((s) => s.items.some((i) => i.href === `/events/${eventA}/command`)),
          false
        );
        assert.equal(
          unitWs.result.sections.some((s) => s.items.some((i) => i.href === `/events/${eventA}/registry`)),
          true
        );

        // 2. Organizer has EVENT-scoped UNIT_MANAGE, AUDIT_READ, COMMAND_READ -> receives admin & command links
        const orgWs = await withSqlQueryCounter(db, () => workspaceResolver.resolveWorkspace(organizer, eventA));
        assert.ok(orgWs.sqlCount <= 15, `Expected resolveWorkspace <=15 SQL queries, got ${orgWs.sqlCount}`);
        const adminSection = orgWs.result.sections.find((s) => s.id === 'admin-section');
        assert.ok(adminSection, 'Organizer should see Administration section');
        assert.ok(adminSection.items.some((i) => i.id === 'nav-admin-units'));
        assert.ok(adminSection.items.some((i) => i.id === 'nav-admin-audit'));
        assert.equal(adminSection.items.some((i) => i.id === 'nav-admin-integrations'), false);

        // 3. Platform admin without event membership still resolves full supervisor workspace in minimal SQL
        const adminWs = await withSqlQueryCounter(db, () => workspaceResolver.resolveWorkspace(platformAdmin, eventA));
        assert.ok(adminWs.sqlCount <= 10, `Expected platform admin resolveWorkspace <=10 SQL queries, got ${adminWs.sqlCount}`);
        assert.ok(adminWs.result.sections.some((s) => s.id === 'admin-section'));
        assert.ok(adminWs.result.sections.some((s) => s.items.some((i) => i.id === 'nav-admin-integrations')));

        // 4. Outsider is rejected
        await assert.rejects(workspaceResolver.resolveWorkspace(outsider, eventA), ForbiddenException);
      });
    } finally {
      await db.delete(events).where(inArray(events.id, [eventA, eventB]));
      await db.delete(roles).where(eq(roles.id, rolePlatformAdmin));
      await db.delete(users).where(inArray(users.id, allUsers.map((u) => u.id)));
      await closeDatabaseConnection();
    }
  }
);
