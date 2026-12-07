import { activeUnitGrant } from '../authorization/active-unit-grants.js';
import { Injectable, Logger } from '@nestjs/common';
import { eq, and, isNull, inArray, ne } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import type { AuthenticatedUser } from '../auth/session.service.js';
import {
  roles,
  rolePermissions,
  roleAssignments,
  eventMemberships,
  membershipUnitAssignments,
  organizationalUnits,
  events,
  resources,
  labAnalysisEvidence,
  forensicAnalysisEvidence,
  forensicAnalysisDevices,
  defaultSearchProjectionRegistry,
  MembershipStatus,
} from '@cyris/db';
import { Permissions, PermissionScopes, type PermissionKey } from '@cyris/shared';

import { privateControlTypes, resourceTypesForModule } from '../disruptions/module-resources.js';
import { requestModuleImpacts } from '../disruptions/request-impacts.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Match the canonical projection's required permission; do not trust stale index metadata.
const canonicalSearchPermissions = new Map<string, PermissionKey>([
  ['event', Permissions.EVENT_READ],
  ['unit', Permissions.UNIT_READ],
  ['role', Permissions.ROLE_READ],
  ['person', Permissions.REGISTRY_READ],
  ['organisation', Permissions.REGISTRY_READ],
  ['location', Permissions.REGISTRY_READ],
  ['vehicle', Permissions.REGISTRY_READ],
  ['device', Permissions.REGISTRY_READ],
  ['weapon', Permissions.REGISTRY_READ],
  ['licence', Permissions.REGISTRY_READ],
  ['incident', Permissions.INCIDENT_READ],
  ['case', Permissions.CASE_READ],
  ['evidence', Permissions.EVIDENCE_READ],
  ['lab_analysis', Permissions.LAB_READ],
  ['document', Permissions.DOCUMENT_READ],
  ['forensic_analysis', Permissions.FORENSICS_READ],
  ['technical_indicator', Permissions.INDICATOR_READ],
  ['court_case', Permissions.COURT_READ],
  ['operational_task', Permissions.TASK_READ],
  ['medical_encounter', Permissions.MEDICAL_READ],
]);

export function canonicalSearchResourceReadPermission(resourceType: string): PermissionKey | undefined {
  const type = defaultSearchProjectionRegistry.resolveCanonicalType(resourceType);
  if (type === 'event' || type === 'unit' || type === 'role') return undefined;
  return canonicalSearchPermissions.get(type);
}

export interface AuthoritativeHitCandidate {
  canonicalId: string;
  resourceType: string;
  eventId?: string;
  indexedVisibility?: string;
  indexedRequiredPermission?: string;
  indexedUnitIds?: string[];
}

/** A caller-supplied literal may never become Typesense filter syntax. */
export function validSearchFilterLiteral(value:string|undefined):boolean {
  return value===undefined||/^[a-zA-Z0-9_-]{1,128}$/.test(value);
}

// Hide legacy laboratory documents containing working findings until safely reindexed.
export const SAFE_FORENSIC_SEARCH_FILTER='(resourceType:!=forensic_analysis || (visibility:=EVENT && tags:=forensics-safe-v1))';
export const SAFE_LAB_SEARCH_FILTER='(resourceType:!=lab_analysis || (visibility:=EVENT && tags:=lab-safe-v1))';

export interface SearchFilterContext {
  typeFilter?: string;
  eventFilter?: string;
}

@Injectable()
export class SearchAuthzService {
  private readonly logger = new Logger(SearchAuthzService.name);

  constructor(private readonly databaseService: DatabaseService) {}

  /**
   * Resolves the user's active permissions and memberships from canonical PostgreSQL state
   * and derives a secure Typesense filter_by string.
   *
   * If the user has zero discoverable access, returns null (meaning search should return 0 results immediately).
   */
  async buildTypesenseFilter(
    user: AuthenticatedUser,
    context?: SearchFilterContext
  ): Promise<string | null> {
    if (!user || user.status !== 'ACTIVE'||!validSearchFilterLiteral(context?.typeFilter)||!validSearchFilterLiteral(context?.eventFilter)) {
      return null;
    }

    const db = this.databaseService.client;

    // 1. Resolve Platform-Level Roles (direct User assignments)
    const platformAssignments = await db
      .select({
        roleId: roleAssignments.roleId,
        permissionKey: rolePermissions.permissionKey,
        scope: rolePermissions.scope,
      })
      .from(roleAssignments)
      .innerJoin(roles, eq(roleAssignments.roleId, roles.id))
      .innerJoin(rolePermissions, eq(roles.id, rolePermissions.roleId))
      .where(and(eq(roleAssignments.userId, user.id), isNull(roleAssignments.membershipId), isNull(roleAssignments.unitId), isNull(roles.eventId)));

    const isPlatformAdmin = platformAssignments.some(
      (a) =>
        a.permissionKey === Permissions.PLATFORM_MANAGE &&
        a.scope === PermissionScopes.PLATFORM
    );

    // If platform admin: can discover everything across CYRIS
    if (isPlatformAdmin) {
      const adminClauses: string[] = [SAFE_LAB_SEARCH_FILTER,SAFE_FORENSIC_SEARCH_FILTER];
      if (context?.typeFilter) {
        adminClauses.push(`resourceType:=${context.typeFilter}`);
      }
      if (context?.eventFilter) {
        adminClauses.push(`eventId:=${context.eventFilter}`);
      }
      return adminClauses.length > 0 ? adminClauses.join(' && ') : '';
    }

    // 2. Collect discoverable sub-clauses for non-admin user
    const accessClauses: string[] = [];

    // Platform-scoped permissions
    const platformPermKeys = platformAssignments
      .filter((a) => a.scope === PermissionScopes.PLATFORM)
      .map((a) => a.permissionKey);

    if (platformPermKeys.length > 0) {
      accessClauses.push(
        `(visibility:PLATFORM && requiredPermission:[${platformPermKeys.join(',')}])`
      );
    }

    // 3. Resolve Event-Scoped Memberships & Unit Assignments
    const activeMemberships = await db
      .select({
        id: eventMemberships.id,
        eventId: eventMemberships.eventId,
      })
      .from(eventMemberships)
      .where(
        and(
          eq(eventMemberships.userId, user.id),
          eq(eventMemberships.status, MembershipStatus.ACTIVE)
        )
      );

    const memberships=activeMemberships.filter(m=>!context?.eventFilter||m.eventId===context.eventFilter);
    const membershipIds=memberships.map(m=>m.id);
    const allRoles=membershipIds.length?await db.select({membershipId:roleAssignments.membershipId,eventId:roles.eventId,
      permissionKey:rolePermissions.permissionKey,scope:rolePermissions.scope,unitId:roleAssignments.unitId})
      .from(roleAssignments).innerJoin(roles,eq(roleAssignments.roleId,roles.id))
      .innerJoin(rolePermissions,eq(roles.id,rolePermissions.roleId))
      .where(and(inArray(roleAssignments.membershipId,membershipIds),isNull(roleAssignments.userId))):[];
    const rolesByMembership=new Map<string,typeof allRoles>();
    const eventByMembership=new Map(memberships.map(m=>[m.id,m.eventId]));
    for(const row of allRoles){
      if(!row.membershipId||eventByMembership.get(row.membershipId)!==row.eventId)continue;
      const rows=rolesByMembership.get(row.membershipId)??[];rows.push(row);rolesByMembership.set(row.membershipId,rows);
    }
    const unitMembershipIds=[...rolesByMembership].filter(([,rows])=>rows.some(r=>r.scope===PermissionScopes.UNIT||r.unitId)).map(([id])=>id);
    const allUnits=unitMembershipIds.length?await db.select({membershipId:membershipUnitAssignments.membershipId,unitId:membershipUnitAssignments.unitId})
      .from(membershipUnitAssignments).innerJoin(organizationalUnits,eq(organizationalUnits.id,membershipUnitAssignments.unitId))
      .innerJoin(eventMemberships,eq(eventMemberships.id,membershipUnitAssignments.membershipId))
      .where(and(inArray(membershipUnitAssignments.membershipId,unitMembershipIds),eq(organizationalUnits.eventId,eventMemberships.eventId),isNull(organizationalUnits.archivedAt))):[];
    const unitsByMembership=new Map<string,string[]>();
    for(const row of allUnits){const ids=unitsByMembership.get(row.membershipId)??[];ids.push(row.unitId);unitsByMembership.set(row.membershipId,ids);}
    const eventExclusions: string[] = [];
    for (const membership of memberships) {
      const impacts = await requestModuleImpacts(db, membership.eventId, user);
      const hiddenTypes = [...impacts].filter(([, mode]) => mode === 'UNAVAILABLE')
        .flatMap(([module]) => resourceTypesForModule(module));
      if (hiddenTypes.length) {
        eventExclusions.push(`(eventId:!=${membership.eventId} || resourceType:!=[${hiddenTypes.join(',')}])`);
      }
      const activeUnits=new Set(unitsByMembership.get(membership.id)??[]);
      const roleRows=(rolesByMembership.get(membership.id)??[]).filter(row=>activeUnitGrant(row.unitId,activeUnits));

      if (roleRows.length === 0) {
        continue;
      }

      // Event-scoped permissions (applies event-wide)
      const eventScopedPerms = roleRows
        .filter(
          (r) =>
            r.scope === PermissionScopes.EVENT
        )
        .map((r) => r.permissionKey);

      // Unit-scoped permissions
      const unitScopedPerms = roleRows.filter(
        (r) => r.scope === PermissionScopes.UNIT
      );

      // Check event-level resources (e.g. event itself, event-wide roles)
      if (eventScopedPerms.length > 0) {
        accessClauses.push(
          `(eventId:=${membership.eventId} && visibility:[PLATFORM, EVENT] && requiredPermission:[${eventScopedPerms.join(',') + ',event.read'}])`
        );
        // If user has event-scoped unit.read or case.read, they can see ALL units in the event
        accessClauses.push(
          `(eventId:=${membership.eventId} && visibility:UNIT && requiredPermission:[${eventScopedPerms.join(',')}])`
        );
      }

      // Check assigned units for unit-scoped permissions
      if (unitScopedPerms.length > 0) {
        const explicitUnitIds=unitsByMembership.get(membership.id)??[];
        // Keep each permission bound to its own unit. Combining all grants and
        // all memberships would leak one team's rights into another team.
        for (const grant of unitScopedPerms) {
          const accessibleUnitIds = grant.unitId ? [grant.unitId] : explicitUnitIds;
          if (!accessibleUnitIds.length) continue;
          accessClauses.push(
            `(eventId:=${membership.eventId} && visibility:UNIT && requiredPermission:[${grant.permissionKey}] && unitIds:[${accessibleUnitIds.join(',')}])`
          );
        }
      }
    }

    if (accessClauses.length === 0) {
      // User has zero discoverable permissions or active memberships
      return null;
    }

    let filter = [SAFE_LAB_SEARCH_FILTER,SAFE_FORENSIC_SEARCH_FILTER,`(${accessClauses.join(' || ')})`, `resourceType:!=[${privateControlTypes.join(',')}]`, ...eventExclusions].join(' && ');

    if (context?.typeFilter) {
      filter = `${filter} && resourceType:=${context.typeFilter}`;
    }
    if (context?.eventFilter) {
      filter = `${filter} && eventId:=${context.eventFilter}`;
    }

    return filter;
  }

  /**
   * Authoritative PostgreSQL read-time verification for a page of Typesense hits.
   * Ensures transiently stale or resurrected documents (RESTRICTED, SCENARIO, deleted,
   * cross-event drifted, or lab/forensic analyses linked to non-EVENT inputs) are never
   * returned to search callers while asynchronous outbox reconciliation converges.
   */
  async filterAuthorizedHits<T extends AuthoritativeHitCandidate>(hits: readonly T[]): Promise<T[]> {
    if (hits.length === 0) {
      return [];
    }

    const db = this.databaseService.client;
    const eventIds = new Set<string>();
    const unitIds = new Set<string>();
    const roleIds = new Set<string>();
    const resourceIds = new Set<string>();
    const labIds = new Set<string>();
    const forensicIds = new Set<string>();

    for (const hit of hits) {
      if (!UUID_RE.test(hit.canonicalId)) {
        continue;
      }
      const canonicalType = defaultSearchProjectionRegistry.resolveCanonicalType(hit.resourceType);
      if (canonicalType === 'event') {
        eventIds.add(hit.canonicalId);
      } else if (canonicalType === 'unit') {
        unitIds.add(hit.canonicalId);
      } else if (canonicalType === 'role') {
        roleIds.add(hit.canonicalId);
      } else {
        resourceIds.add(hit.canonicalId);
        if (canonicalType === 'lab_analysis') {
          labIds.add(hit.canonicalId);
        } else if (canonicalType === 'forensic_analysis') {
          forensicIds.add(hit.canonicalId);
        }
      }
    }

    const [
      eventRows,
      unitRows,
      roleRows,
      resourceRows,
      restrictedLabRows,
      restrictedForensicEvidenceRows,
      restrictedForensicDeviceRows,
    ] = await Promise.all([
      eventIds.size > 0
        ? db.select({ id: events.id }).from(events).where(inArray(events.id, [...eventIds]))
        : Promise.resolve([]),
      unitIds.size > 0
        ? db
            .select({ id: organizationalUnits.id, eventId: organizationalUnits.eventId })
            .from(organizationalUnits)
            .where(inArray(organizationalUnits.id, [...unitIds]))
        : Promise.resolve([]),
      roleIds.size > 0
        ? db
            .select({ id: roles.id, eventId: roles.eventId })
            .from(roles)
            .where(inArray(roles.id, [...roleIds]))
        : Promise.resolve([]),
      resourceIds.size > 0
        ? db
            .select({
              id: resources.id,
              eventId: resources.eventId,
              resourceType: resources.resourceType,
              visibility: resources.visibility,
            })
            .from(resources)
            .where(inArray(resources.id, [...resourceIds]))
        : Promise.resolve([]),
      labIds.size > 0
        ? db
            .select({ analysisId: labAnalysisEvidence.analysisId })
            .from(labAnalysisEvidence)
            .innerJoin(resources, eq(resources.id, labAnalysisEvidence.evidenceId))
            .where(and(inArray(labAnalysisEvidence.analysisId, [...labIds]), ne(resources.visibility, 'EVENT')))
        : Promise.resolve([]),
      forensicIds.size > 0
        ? db
            .select({ analysisId: forensicAnalysisEvidence.analysisId })
            .from(forensicAnalysisEvidence)
            .innerJoin(resources, eq(resources.id, forensicAnalysisEvidence.evidenceId))
            .where(
              and(
                inArray(forensicAnalysisEvidence.analysisId, [...forensicIds]),
                ne(resources.visibility, 'EVENT')
              )
            )
        : Promise.resolve([]),
      forensicIds.size > 0
        ? db
            .select({ analysisId: forensicAnalysisDevices.analysisId })
            .from(forensicAnalysisDevices)
            .innerJoin(resources, eq(resources.id, forensicAnalysisDevices.deviceId))
            .where(
              and(
                inArray(forensicAnalysisDevices.analysisId, [...forensicIds]),
                ne(resources.visibility, 'EVENT')
              )
            )
        : Promise.resolve([]),
    ]);

    const existingEvents = new Set(eventRows.map((r) => r.id));
    const unitEventById = new Map(unitRows.map((r) => [r.id, r.eventId]));
    const roleEventById = new Map(roleRows.map((r) => [r.id, r.eventId]));
    const resourceById = new Map(resourceRows.map((r) => [r.id, r]));
    const restrictedLabs = new Set(restrictedLabRows.map((r) => r.analysisId));
    const restrictedForensics = new Set([
      ...restrictedForensicEvidenceRows.map((r) => r.analysisId),
      ...restrictedForensicDeviceRows.map((r) => r.analysisId),
    ]);

    const currentScope = hits.filter((hit) => {
      if (!UUID_RE.test(hit.canonicalId)) {
        return false;
      }
      const canonicalType = defaultSearchProjectionRegistry.resolveCanonicalType(hit.resourceType);
      const requiredPermission = canonicalSearchPermissions.get(canonicalType);
      if (!requiredPermission || hit.indexedRequiredPermission !== requiredPermission) return false;

      if (canonicalType === 'event') {
        return existingEvents.has(hit.canonicalId) && hit.eventId === hit.canonicalId
          && hit.indexedVisibility === 'EVENT';
      }
      if (canonicalType === 'unit') {
        const unitEventId = unitEventById.get(hit.canonicalId);
        return Boolean(unitEventId) && unitEventId === hit.eventId
          && hit.indexedVisibility === 'UNIT'
          && Array.isArray(hit.indexedUnitIds)
          && hit.indexedUnitIds.length === 1 && hit.indexedUnitIds[0] === hit.canonicalId;
      }
      if (canonicalType === 'role') {
        if (!roleEventById.has(hit.canonicalId)) return false;
        const roleEventId = roleEventById.get(hit.canonicalId);
        return (roleEventId ?? undefined) === hit.eventId
          && hit.indexedVisibility === (roleEventId ? 'EVENT' : 'PLATFORM');
      }

      const resource = resourceById.get(hit.canonicalId);
      if (!resource) {
        return false;
      }
      if (resource.eventId !== hit.eventId) {
        return false;
      }
      if (defaultSearchProjectionRegistry.resolveCanonicalType(resource.resourceType) !== canonicalType) {
        return false;
      }
      if (resource.visibility !== hit.indexedVisibility) return false;
      if (canonicalType === 'lab_analysis') {
        return resource.visibility === 'EVENT' && !restrictedLabs.has(hit.canonicalId);
      }
      if (canonicalType === 'forensic_analysis') {
        return resource.visibility === 'EVENT' && !restrictedForensics.has(hit.canonicalId);
      }
      return resource.visibility === 'EVENT' || resource.visibility === 'UNIT';
    });

    // A UNIT record may have moved between teams without a visibility change.
    // Use the canonical projection for these bounded page hits, not just owningUnitId:
    // some domains derive discoverable units from their own assignment columns.
    const verified = await Promise.all(currentScope.map(async hit => {
      const type = defaultSearchProjectionRegistry.resolveCanonicalType(hit.resourceType);
      if (type === 'event' || type === 'unit' || type === 'role' || hit.indexedVisibility !== 'UNIT') return true;
      const projected = await defaultSearchProjectionRegistry.buildDocument(db, type, hit.canonicalId);
      if (!projected || projected.visibility !== 'UNIT' || projected.eventId !== hit.eventId || !Array.isArray(hit.indexedUnitIds)) return false;
      const actual = [...new Set(projected.unitIds)].sort();
      const indexed = [...new Set(hit.indexedUnitIds)].sort();
      return actual.length === indexed.length && actual.every((id, i) => id === indexed[i]);
    }));
    return currentScope.filter((_, i) => verified[i]);
  }
}
