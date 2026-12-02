import { activeUnitGrant } from '../authorization/active-unit-grants.js';
import { Injectable, ForbiddenException, NotFoundException, Logger } from '@nestjs/common';
import { eq, and, isNull, ne, inArray } from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/pg-core';
import { DatabaseService } from '../database/database.service.js';
import { AuthorizationService } from '../authorization/authorization.service.js';
import type { AuthenticatedUser } from '../auth/session.service.js';
import {
  resources,
  resourceAccessControl,
  courtDisclosures,
  resourceAssignments,
  eventMemberships,
  membershipUnitAssignments,
  organizationalUnits,
  roleAssignments,
  roles,
  rolePermissions,
  operationalTasks,
  labAnalyses,
  labAnalysisEvidence,
  forensicAnalyses,
  MembershipStatus,
  ResourceVisibility,
} from '@cyris/db';
import {
  Permissions,
  PermissionScopes,
  type PermissionKey,
} from '@cyris/shared';
import { assignmentMatchesPrincipal } from './resource-assignment-predicate.js';

import { privateControlTypes, serviceModuleForResourceType } from '../disruptions/module-resources.js';
import { requestModuleImpacts } from '../disruptions/request-impacts.js';

interface PlatformAccessState {
  isPlatformAdmin: boolean;
  platformPermissionKeys: ReadonlySet<string>;
}

interface EventRoleGrantRow {
  roleId: string;
  assignmentUnitId: string | null;
  permissionKey: string;
  scope: string;
}

interface UserEventAccessContext {
  platform: PlatformAccessState;
  membershipId: string | null;
  userUnitIds: string[];
  activeUnits: ReadonlySet<string>;
  eventRoleRows: EventRoleGrantRow[];
}

interface ResourceMetaRow {
  id: string;
  resourceType: string;
  eventId: string;
  visibility: string;
  owningUnitId: string | null;
  ownerUserId: string | null;
}

const IN_QUERY_CHUNK_SIZE = 500;

function chunkIds(ids: readonly string[], size = IN_QUERY_CHUNK_SIZE): string[][] {
  if (ids.length <= size) return ids.length ? [[...ids]] : [];
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += size) {
    chunks.push(ids.slice(i, i + size));
  }
  return chunks;
}

// Per-HTTP-request memoization bound strictly to the single-request AuthenticatedUser object.
// AuthGuard creates a fresh principal per HTTP request and calls beginResourceAccessRequest(req.user).
// Domain services called outside HTTP (background jobs, scripts, or tests reusing a user object
// across DB mutations) always read live state so role/membership revocation takes effect immediately.
const requestPlatformCache = new WeakMap<AuthenticatedUser, Promise<PlatformAccessState>>();
const requestEventContextCache = new WeakMap<
  AuthenticatedUser,
  Map<string, Promise<UserEventAccessContext>>
>();

export function beginResourceAccessRequest(user: AuthenticatedUser): void {
  if (!requestEventContextCache.has(user)) {
    requestEventContextCache.set(user, new Map());
  }
}

@Injectable()
export class ResourceAccessService {
  private readonly logger = new Logger(ResourceAccessService.name);

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authzService: AuthorizationService
  ) {}

  async getModuleImpacts(eventId: string, user: AuthenticatedUser) {
    const impacts = await requestModuleImpacts(this.databaseService.client, eventId, user);
    if (impacts.size) {
      const platform = await this.loadPlatformAccess(this.databaseService.client, user, true);
      if (platform.isPlatformAdmin) {
        return new Map() as Awaited<ReturnType<typeof requestModuleImpacts>>;
      }
    }
    return impacts;
  }

  /**
   * Central canonical boundary for resource access and authorization.
   * Resolves event membership, organizational unit, ownership, assignment,
   * RESTRICTED / SCENARIO status, and permission scope matching.
   */
  async canAccessResource(
    user: AuthenticatedUser,
    resourceId: string,
    permission: PermissionKey,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    txClient?: any
  ): Promise<boolean> {
    const granted = await this.canAccessResourcePermissions(user, resourceId, [permission], txClient);
    return granted.has(permission);
  }

  /**
   * Multi-permission evaluation on a single resourceId sharing the exact canonical
   * metadata, module-impact, membership, assignment, visibility, and explicit-ACL checks.
   * Eliminates redundant parallel DB queries when inspecting several actions on one record
   * (e.g. TasksService.availableActions) with zero cross-request caching and identical ACL semantics.
   */
  async canAccessResourcePermissions(
    user: AuthenticatedUser,
    resourceId: string,
    permissions: readonly PermissionKey[],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    txClient?: any
  ): Promise<Set<PermissionKey>> {
    const granted = new Set<PermissionKey>();
    if (!user || user.status !== 'ACTIVE' || permissions.length === 0) {
      return granted;
    }

    const uniquePerms = Array.from(new Set(permissions));
    const db = txClient || this.databaseService.client;
    const useRequestCache = !txClient;

    // 1. Platform Admin universal power
    const platform = await this.loadPlatformAccess(db, user, useRequestCache);
    if (platform.isPlatformAdmin) {
      for (const perm of uniquePerms) granted.add(perm);
      return granted;
    }

    // 2. Fetch resource metadata once
    const [resource] = await db
      .select({
        id: resources.id,
        resourceType: resources.resourceType,
        eventId: resources.eventId,
        visibility: resources.visibility,
        owningUnitId: resources.owningUnitId,
        ownerUserId: resources.ownerUserId,
      })
      .from(resources)
      .where(eq(resources.id, resourceId))
      .limit(1);

    if (!resource) {
      return granted;
    }

    if (privateControlTypes.includes(resource.resourceType)) return granted;
    const module = serviceModuleForResourceType(resource.resourceType);
    if (module && (await requestModuleImpacts(db, resource.eventId, user)).get(module) === 'UNAVAILABLE') {
      return granted;
    }

    // 3–5. Resolve active Event Membership, Unit Memberships, and Event Role Permissions once
    const ctx = await this.loadUserEventContext(db, user, resource.eventId, useRequestCache, platform);
    if (!ctx.membershipId) {
      return granted;
    }

    const isAssigned = await this.isResourceAssignedToUser(
      db,
      resource.id,
      resource.eventId,
      resource.resourceType,
      user.id,
      ctx.userUnitIds
    );
    // Exercise organizers have an explicit laboratory correction capability;
    // this does not grant any other domain permission or scenario access.
    const canCorrectLaboratory =
      resource.resourceType === 'lab_analysis' &&
      this.authorizeInEventContext(ctx, user.id, Permissions.LAB_CORRECT, {});

    // 6. Evaluate Visibility Models: SCENARIO, RESTRICTED, and UNIT once
    if (this.requiresExplicitAccessGrant(ctx, user.id, resource, isAssigned, canCorrectLaboratory)) {
      const userHasExplicitGrant = await this.hasExplicitAccessGrant(
        db,
        resource.eventId,
        resource.id,
        user.id,
        ctx.activeUnits
      );
      if (!userHasExplicitGrant) {
        return granted;
      }
    }

    // Legacy EVENT-visible reports linked to nonpublic inputs must not bypass unit boundaries.
    if (resource.resourceType === 'lab_analysis') {
      const inputs = await db
        .select({ visibility: resources.visibility, eventId: resources.eventId })
        .from(labAnalysisEvidence)
        .innerJoin(resources, eq(resources.id, labAnalysisEvidence.evidenceId))
        .where(eq(labAnalysisEvidence.analysisId, resource.id));
      if (!this.labInputsPermitted(inputs, resource, user.id, isAssigned, canCorrectLaboratory, ctx.activeUnits)) {
        return granted;
      }
    }

    // Requester follow-up exceptions (loaded at most once per call)
    let labRequesterAllowed = false;
    if (
      resource.resourceType === 'lab_analysis' &&
      uniquePerms.includes(Permissions.LAB_READ) &&
      resource.ownerUserId === user.id
    ) {
      const [request] = await db
        .select({ requester: labAnalyses.requestedByUserId, unit: labAnalyses.assignedUnitId })
        .from(labAnalyses)
        .where(eq(labAnalyses.id, resource.id))
        .limit(1);
      if (
        request?.requester === user.id &&
        this.authorizeInEventContext(ctx, user.id, Permissions.LAB_REQUEST, {
          unitId: request.unit ?? undefined,
          resourceOwnerId: user.id,
        })
      ) {
        labRequesterAllowed = true;
      }
    }

    let forensicRequesterAllowed = false;
    if (
      resource.resourceType === 'forensic_analysis' &&
      uniquePerms.includes(Permissions.FORENSICS_READ) &&
      resource.ownerUserId === user.id
    ) {
      const [request] = await db
        .select({
          requester: forensicAnalyses.requestedByUserId,
          unit: forensicAnalyses.requestedFromUnitId,
        })
        .from(forensicAnalyses)
        .where(and(eq(forensicAnalyses.id, resource.id), eq(forensicAnalyses.eventId, resource.eventId)))
        .limit(1);
      if (
        request?.requester === user.id &&
        this.authorizeInEventContext(ctx, user.id, Permissions.FORENSICS_REQUEST, {
          unitId: request.unit ?? undefined,
          resourceOwnerId: user.id,
        })
      ) {
        forensicRequesterAllowed = true;
      }
    }

    // An unclaimed REQUESTED laboratory record is a team inbox item, not an
    // assignment to every analyst. Permit only read/accept under ASSIGNED,
    // after normal visibility checks. Legacy rows without assignments work too.
    let claimUnit: string | null = null;
    if (
      resource.resourceType === 'lab_analysis' &&
      (uniquePerms.includes(Permissions.LAB_READ) || uniquePerms.includes(Permissions.LAB_ACCEPT)) &&
      (resource.visibility === ResourceVisibility.EVENT || resource.visibility === ResourceVisibility.UNIT) &&
      resource.owningUnitId &&
      ctx.activeUnits.has(resource.owningUnitId)
    ) {
      const [pending] = await db
        .select({ unit: labAnalyses.assignedUnitId })
        .from(labAnalyses)
        .where(
          and(
            eq(labAnalyses.id, resource.id),
            eq(labAnalyses.status, 'REQUESTED'),
            isNull(labAnalyses.assignedToUserId),
            eq(labAnalyses.assignedUnitId, resource.owningUnitId)
          )
        )
        .limit(1);
      claimUnit = pending?.unit ?? null;
    }

    for (const permission of uniquePerms) {
      if (permission === Permissions.LAB_READ && labRequesterAllowed) {
        granted.add(permission);
        continue;
      }
      if (permission === Permissions.FORENSICS_READ && forensicRequesterAllowed) {
        granted.add(permission);
        continue;
      }
      const effectiveClaimUnit =
        permission === Permissions.LAB_READ || permission === Permissions.LAB_ACCEPT ? claimUnit : null;
      if (this.hasEventRolePermission(ctx, user.id, permission, resource, isAssigned, effectiveClaimUnit)) {
        granted.add(permission);
      }
    }

    return granted;
  }

  /**
   * Batch equivalent of canAccessResource() scoped to a single exercise (eventId).
   * Eliminates N+1 queries by loading user context, resource metadata, assignments,
   * explicit ACL grants, and domain-specific inputs in O(1) batched queries.
   * Resources belonging to other events are excluded.
   */
  async filterAccessibleResourceIds(
    user: AuthenticatedUser,
    eventId: string,
    resourceIds: string[],
    permissionKey: PermissionKey,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    txClient?: any
  ): Promise<Set<string>> {
    const allowed = new Set<string>();
    if (!user || user.status !== 'ACTIVE' || resourceIds.length === 0) {
      return allowed;
    }

    const uniqueIds = Array.from(new Set(resourceIds));
    const db = txClient || this.databaseService.client;
    const useRequestCache = !txClient;

    // Round 1: load platform/event access context, resource metadata, and module impacts in parallel
    const [ctx, resourceRows, moduleImpacts] = await Promise.all([
      this.loadUserEventContext(db, user, eventId, useRequestCache),
      this.fetchResourcesBatch(db, eventId, uniqueIds),
      requestModuleImpacts(db, eventId, user),
    ]);

    if (resourceRows.length === 0) {
      return allowed;
    }

    // Platform Admin universal power (bounded to resources that exist in this eventId)
    if (ctx.platform.isPlatformAdmin) {
      for (const r of resourceRows) {
        allowed.add(r.id);
      }
      return allowed;
    }

    if (!ctx.membershipId) {
      return allowed;
    }

    // Filter out private control types and UNAVAILABLE disrupted modules
    const candidates: ResourceMetaRow[] = [];
    for (const r of resourceRows) {
      if (privateControlTypes.includes(r.resourceType)) continue;
      const module = serviceModuleForResourceType(r.resourceType);
      if (module && moduleImpacts.get(module) === 'UNAVAILABLE') continue;
      candidates.push(r);
    }

    if (candidates.length === 0) {
      return allowed;
    }

    const candidateIds = candidates.map((r) => r.id);
    const taskCandidateIds = candidates
      .filter((r) => r.resourceType === 'operational_task' || r.resourceType === 'task')
      .map((r) => r.id);
    const labIds = candidates
      .filter((r) => r.resourceType === 'lab_analysis')
      .map((r) => r.id);

    // Round 2: batch load resourceAssignments, task assignments (if any), and lab input visibilities (if any)
    const [assignmentRows, taskRows, labInputRows] = await Promise.all([
      this.fetchResourceAssignmentsBatch(db, eventId, candidateIds),
      taskCandidateIds.length > 0 ? this.fetchTaskAssignmentsBatch(db, taskCandidateIds) : Promise.resolve([]),
      labIds.length > 0 ? this.fetchLabInputVisibilitiesBatch(db, labIds) : Promise.resolve([]),
    ]);

    const assignedIds = new Set<string>();
    for (const row of assignmentRows) {
      if (assignmentMatchesPrincipal(row, user.id, ctx.userUnitIds)) {
        assignedIds.add(row.resourceId);
      }
    }
    for (const row of taskRows) {
      if (assignmentMatchesPrincipal({ userId: row.assignedUserId, unitId: row.assignedUnitId }, user.id, ctx.userUnitIds)) {
        assignedIds.add(row.id);
      }
    }

    const labInputsByAnalysis = new Map<string, Array<{ visibility: string; eventId: string }>>();
    for (const row of labInputRows) {
      let list = labInputsByAnalysis.get(row.analysisId);
      if (!list) {
        list = [];
        labInputsByAnalysis.set(row.analysisId, list);
      }
      list.push({ visibility: row.visibility, eventId: row.eventId });
    }

    const canCorrectLabInEvent =
      labIds.length > 0 && this.authorizeInEventContext(ctx, user.id, Permissions.LAB_CORRECT, {});

    // Determine which candidates require explicit ACL grants, lab metadata, or forensic metadata
    const needsExplicitGrantIds: string[] = [];
    const labMetaIds = new Set<string>();
    const ownedForensicIds: string[] = [];

    for (const r of candidates) {
      const isAssigned = assignedIds.has(r.id);
      const canCorrectLab = r.resourceType === 'lab_analysis' && canCorrectLabInEvent;

      if (this.requiresExplicitAccessGrant(ctx, user.id, r, isAssigned, canCorrectLab)) {
        needsExplicitGrantIds.push(r.id);
      }

      if (r.resourceType === 'lab_analysis') {
        if (permissionKey === Permissions.LAB_READ && r.ownerUserId === user.id) {
          labMetaIds.add(r.id);
        }
        if (
          (permissionKey === Permissions.LAB_READ || permissionKey === Permissions.LAB_ACCEPT) &&
          (r.visibility === ResourceVisibility.EVENT || r.visibility === ResourceVisibility.UNIT) &&
          r.owningUnitId &&
          ctx.activeUnits.has(r.owningUnitId)
        ) {
          labMetaIds.add(r.id);
        }
      }

      if (
        r.resourceType === 'forensic_analysis' &&
        permissionKey === Permissions.FORENSICS_READ &&
        r.ownerUserId === user.id
      ) {
        ownedForensicIds.push(r.id);
      }
    }

    // Round 3: batch load explicit ACL grants and any required lab/forensic request metadata
    const [explicitGrantRows, labMetaRows, forensicMetaRows] = await Promise.all([
      needsExplicitGrantIds.length > 0
        ? this.fetchExplicitGrantsBatch(db, eventId, needsExplicitGrantIds)
        : Promise.resolve([]),
      labMetaIds.size > 0
        ? this.fetchLabMetaBatch(db, Array.from(labMetaIds))
        : Promise.resolve([]),
      ownedForensicIds.length > 0
        ? this.fetchForensicMetaBatch(db, eventId, ownedForensicIds)
        : Promise.resolve([]),
    ]);

    const needsExplicitGrantSet = new Set(needsExplicitGrantIds);
    const explicitlyGrantedIds = new Set<string>();
    for (const g of explicitGrantRows) {
      if (
        (g.principalType === 'USER' && g.principalId === user.id) ||
        (g.principalType === 'UNIT' && ctx.activeUnits.has(g.principalId))
      ) {
        explicitlyGrantedIds.add(g.resourceId);
      }
    }

    const labMetaById = new Map(labMetaRows.map((row) => [row.id, row]));
    const forensicMetaById = new Map(forensicMetaRows.map((row) => [row.id, row]));

    // Final evaluation per candidate (100% semantically identical to canAccessResource)
    for (const r of candidates) {
      const isAssigned = assignedIds.has(r.id);
      const canCorrectLab = r.resourceType === 'lab_analysis' && canCorrectLabInEvent;

      if (needsExplicitGrantSet.has(r.id) && !explicitlyGrantedIds.has(r.id)) {
        continue;
      }

      if (r.resourceType === 'lab_analysis') {
        const inputs = labInputsByAnalysis.get(r.id) ?? [];
        if (!this.labInputsPermitted(inputs, r, user.id, isAssigned, canCorrectLab, ctx.activeUnits)) {
          continue;
        }
      }

      if (
        r.resourceType === 'lab_analysis' &&
        permissionKey === Permissions.LAB_READ &&
        r.ownerUserId === user.id
      ) {
        const req = labMetaById.get(r.id);
        if (
          req?.requestedByUserId === user.id &&
          this.authorizeInEventContext(ctx, user.id, Permissions.LAB_REQUEST, {
            unitId: req.assignedUnitId ?? undefined,
            resourceOwnerId: user.id,
          })
        ) {
          allowed.add(r.id);
          continue;
        }
      }

      if (
        r.resourceType === 'forensic_analysis' &&
        permissionKey === Permissions.FORENSICS_READ &&
        r.ownerUserId === user.id
      ) {
        const req = forensicMetaById.get(r.id);
        if (
          req?.requestedByUserId === user.id &&
          this.authorizeInEventContext(ctx, user.id, Permissions.FORENSICS_REQUEST, {
            unitId: req.requestedFromUnitId ?? undefined,
            resourceOwnerId: user.id,
          })
        ) {
          allowed.add(r.id);
          continue;
        }
      }

      let claimUnit: string | null = null;
      if (
        r.resourceType === 'lab_analysis' &&
        (permissionKey === Permissions.LAB_READ || permissionKey === Permissions.LAB_ACCEPT) &&
        (r.visibility === ResourceVisibility.EVENT || r.visibility === ResourceVisibility.UNIT) &&
        r.owningUnitId &&
        ctx.activeUnits.has(r.owningUnitId)
      ) {
        const labRow = labMetaById.get(r.id);
        if (
          labRow &&
          labRow.status === 'REQUESTED' &&
          labRow.assignedToUserId === null &&
          labRow.assignedUnitId === r.owningUnitId
        ) {
          claimUnit = labRow.assignedUnitId;
        }
      }

      if (this.hasEventRolePermission(ctx, user.id, permissionKey, r, isAssigned, claimUnit)) {
        allowed.add(r.id);
      }
    }

    return allowed;
  }

  /**
   * Asserts that user has access or throws NotFoundException (if resource does not exist)
   * or ForbiddenException (if access is denied).
   */
  async assertCanAccessResource(
    user: AuthenticatedUser,
    resourceId: string,
    permission: PermissionKey,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    txClient?: any
  ): Promise<void> {
    const db = txClient || this.databaseService.client;
    const [res] = await db
      .select({ id: resources.id })
      .from(resources)
      .where(eq(resources.id, resourceId))
      .limit(1);

    if (!res) {
      throw new NotFoundException(`Resource '${resourceId}' not found`);
    }

    const isAllowed = await this.canAccessResource(user, resourceId, permission, txClient);
    if (!isAllowed) {
      this.logger.warn(
        `Access denied: User '${user.id}' lacks permission '${permission}' for resource '${resourceId}'`
      );
      throw new ForbiddenException(`Forbidden: Missing permission '${permission}' for requested resource.`);
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async loadPlatformAccess(db: any, user: AuthenticatedUser, useRequestCache: boolean): Promise<PlatformAccessState> {
    if (!user || user.status !== 'ACTIVE') {
      return { isPlatformAdmin: false, platformPermissionKeys: new Set() };
    }
    if (useRequestCache && requestEventContextCache.has(user)) {
      const existing = requestPlatformCache.get(user);
      if (existing) return existing;
      const pending = this.fetchPlatformAccess(db, user.id).catch((err) => {
        requestPlatformCache.delete(user);
        throw err;
      });
      requestPlatformCache.set(user, pending);
      return pending;
    }
    return this.fetchPlatformAccess(db, user.id);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async fetchPlatformAccess(db: any, userId: string): Promise<PlatformAccessState> {
    const rows: Array<{ permissionKey: string }> = await db
      .select({ permissionKey: rolePermissions.permissionKey })
      .from(roleAssignments)
      .innerJoin(roles, eq(roleAssignments.roleId, roles.id))
      .innerJoin(rolePermissions, eq(roles.id, rolePermissions.roleId))
      .where(
        and(
          eq(roleAssignments.userId, userId),
          isNull(roleAssignments.membershipId),
          isNull(roleAssignments.unitId),
          isNull(roles.eventId),
          eq(rolePermissions.scope, PermissionScopes.PLATFORM)
        )
      );
    const platformPermissionKeys = new Set(rows.map((r) => r.permissionKey));
    return {
      isPlatformAdmin: platformPermissionKeys.has(Permissions.PLATFORM_MANAGE),
      platformPermissionKeys,
    };
  }

  private async loadUserEventContext(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    db: any,
    user: AuthenticatedUser,
    eventId: string,
    useRequestCache: boolean,
    preloadedPlatform?: PlatformAccessState
  ): Promise<UserEventAccessContext> {
    const eventMap = useRequestCache ? requestEventContextCache.get(user) : undefined;
    if (eventMap) {
      const existing = eventMap.get(eventId);
      if (existing) return existing;
      const pending = this.fetchUserEventContext(db, user, eventId, true, preloadedPlatform).catch((err) => {
        eventMap.delete(eventId);
        throw err;
      });
      eventMap.set(eventId, pending);
      return pending;
    }
    return this.fetchUserEventContext(db, user, eventId, false, preloadedPlatform);
  }

  private async fetchUserEventContext(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    db: any,
    user: AuthenticatedUser,
    eventId: string,
    useRequestCache: boolean,
    preloadedPlatform?: PlatformAccessState
  ): Promise<UserEventAccessContext> {
    const [platform, membershipRows] = await Promise.all([
      preloadedPlatform
        ? Promise.resolve(preloadedPlatform)
        : this.loadPlatformAccess(db, user, useRequestCache),
      db
        .select({
          id: eventMemberships.id,
          status: eventMemberships.status,
        })
        .from(eventMemberships)
        .where(and(eq(eventMemberships.eventId, eventId), eq(eventMemberships.userId, user.id)))
        .limit(1),
    ]);

    const membership = membershipRows[0] as { id: string; status: string } | undefined;
    if (platform.isPlatformAdmin || !membership || membership.status !== MembershipStatus.ACTIVE) {
      return {
        platform,
        membershipId: membership?.status === MembershipStatus.ACTIVE ? membership.id : null,
        userUnitIds: [],
        activeUnits: new Set(),
        eventRoleRows: [],
      };
    }

    const [unitAssignments, eventRoleRows]: [Array<{ unitId: string }>, EventRoleGrantRow[]] = await Promise.all([
      db
        .select({ unitId: membershipUnitAssignments.unitId })
        .from(membershipUnitAssignments)
        .innerJoin(organizationalUnits, eq(organizationalUnits.id, membershipUnitAssignments.unitId))
        .where(
          and(
            eq(membershipUnitAssignments.membershipId, membership.id),
            eq(organizationalUnits.eventId, eventId),
            isNull(organizationalUnits.archivedAt)
          )
        ),
      db
        .select({
          roleId: roleAssignments.roleId,
          assignmentUnitId: roleAssignments.unitId,
          permissionKey: rolePermissions.permissionKey,
          scope: rolePermissions.scope,
        })
        .from(roleAssignments)
        .innerJoin(roles, eq(roleAssignments.roleId, roles.id))
        .innerJoin(rolePermissions, eq(roles.id, rolePermissions.roleId))
        .where(
          and(
            eq(roleAssignments.membershipId, membership.id),
            eq(roles.eventId, eventId),
            isNull(roleAssignments.userId),
            ne(rolePermissions.scope, PermissionScopes.PLATFORM)
          )
        ),
    ]);

    const userUnitIds = unitAssignments.map((u) => u.unitId);
    return {
      platform,
      membershipId: membership.id,
      userUnitIds,
      activeUnits: new Set(userUnitIds),
      eventRoleRows,
    };
  }

  private authorizeInEventContext(
    ctx: UserEventAccessContext,
    userId: string,
    permission: PermissionKey,
    context: {
      unitId?: string;
      resourceOwnerId?: string;
      resourceAssigneeId?: string;
    }
  ): boolean {
    if (ctx.platform.isPlatformAdmin || ctx.platform.platformPermissionKeys.has(permission)) {
      return true;
    }
    if (!ctx.membershipId) {
      return false;
    }
    for (const ra of ctx.eventRoleRows) {
      if (!activeUnitGrant(ra.assignmentUnitId, ctx.activeUnits)) continue;
      if (
        ra.permissionKey !== permission ||
        ra.permissionKey === Permissions.PLATFORM_MANAGE ||
        ra.scope === PermissionScopes.PLATFORM
      ) {
        continue;
      }
      if (ra.scope === PermissionScopes.EVENT) {
        return true;
      }
      if (ra.scope === PermissionScopes.UNIT && context.unitId) {
        if (ra.assignmentUnitId) {
          if (ra.assignmentUnitId === context.unitId) return true;
          continue;
        }
        if (ctx.activeUnits.has(context.unitId)) return true;
      }
      if (ra.scope === PermissionScopes.OWN && context.resourceOwnerId === userId) {
        return true;
      }
      if (ra.scope === PermissionScopes.ASSIGNED && context.resourceAssigneeId === userId) {
        return true;
      }
    }
    return false;
  }

  private requiresExplicitAccessGrant(
    ctx: UserEventAccessContext,
    userId: string,
    resource: ResourceMetaRow,
    isAssigned: boolean,
    canCorrectLaboratory: boolean
  ): boolean {
    if (resource.visibility === ResourceVisibility.SCENARIO) {
      const scenarioContext = {
        unitId: resource.owningUnitId ?? undefined,
        resourceOwnerId: resource.ownerUserId ?? undefined,
        resourceAssigneeId: isAssigned ? userId : undefined,
      };
      const hasScenarioAuth =
        this.authorizeInEventContext(ctx, userId, Permissions.SCENARIO_SECRET_READ, scenarioContext) ||
        this.authorizeInEventContext(ctx, userId, Permissions.SCENARIO_READ, scenarioContext);
      return !hasScenarioAuth;
    }

    if (resource.visibility === ResourceVisibility.RESTRICTED) {
      const isOwner = resource.ownerUserId === userId;
      return !isOwner && !isAssigned && !canCorrectLaboratory;
    }

    if (resource.visibility === ResourceVisibility.UNIT) {
      const isMemberOfOwningUnit = resource.owningUnitId ? ctx.activeUnits.has(resource.owningUnitId) : false;
      const isOwner = resource.ownerUserId === userId;
      return !isMemberOfOwningUnit && !isOwner && !isAssigned && !canCorrectLaboratory;
    }

    return false;
  }

  private labInputsPermitted(
    inputs: Array<{ visibility: string; eventId: string }>,
    resource: ResourceMetaRow,
    userId: string,
    isAssigned: boolean,
    canCorrectLaboratory: boolean,
    activeUnits: ReadonlySet<string>
  ): boolean {
    if (inputs.some((input) => input.eventId !== resource.eventId || input.visibility === 'SCENARIO')) {
      return false;
    }
    if (
      inputs.some((input) => input.visibility !== 'EVENT') &&
      resource.ownerUserId !== userId &&
      !isAssigned &&
      !canCorrectLaboratory &&
      !(resource.owningUnitId && activeUnits.has(resource.owningUnitId))
    ) {
      return false;
    }
    return true;
  }

  private hasEventRolePermission(
    ctx: UserEventAccessContext,
    userId: string,
    permission: PermissionKey,
    resource: ResourceMetaRow,
    isAssigned: boolean,
    claimUnit: string | null
  ): boolean {
    for (const ra of ctx.eventRoleRows) {
      if (!activeUnitGrant(ra.assignmentUnitId, ctx.activeUnits)) continue;
      if (ra.permissionKey !== permission) {
        continue;
      }

      // Scope: EVENT applies across the entire event
      if (ra.scope === PermissionScopes.EVENT) {
        return true;
      }

      // Scope: UNIT applies if user belongs to the owning unit
      if (ra.scope === PermissionScopes.UNIT) {
        if (
          resource.owningUnitId &&
          (ra.assignmentUnitId
            ? ra.assignmentUnitId === resource.owningUnitId
            : ctx.activeUnits.has(resource.owningUnitId))
        ) {
          return true;
        }
      }

      // Scope: OWN applies if user is the resource owner
      if (ra.scope === PermissionScopes.OWN && resource.ownerUserId === userId) {
        return true;
      }

      // Scope: ASSIGNED applies if resource is explicitly assigned to user or user's unit
      if (ra.scope === PermissionScopes.ASSIGNED) {
        if (claimUnit && (!ra.assignmentUnitId || ra.assignmentUnitId === claimUnit)) return true;
        if (isAssigned) {
          return true;
        }
      }
    }

    return false;
  }

  private async hasExplicitAccessGrant(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    db: any,
    eventId: string,
    resourceId: string,
    userId: string,
    activeUnits: ReadonlySet<string>
  ): Promise<boolean> {
    const explicitGrants = (await unionAll(
      db
        .select({
          principalType: resourceAccessControl.principalType,
          principalId: resourceAccessControl.principalId,
        })
        .from(resourceAccessControl)
        .where(eq(resourceAccessControl.resourceId, resourceId)),
      db
        .select({
          principalType: courtDisclosures.principalType,
          principalId: courtDisclosures.principalId,
        })
        .from(courtDisclosures)
        .where(
          and(
            eq(courtDisclosures.eventId, eventId),
            eq(courtDisclosures.targetResourceId, resourceId),
            isNull(courtDisclosures.revokedAt), eq(courtDisclosures.historyOnly, false)
          )
        )
    )) as Array<{ principalType: string; principalId: string }>;

    return explicitGrants.some(
      (g) =>
        (g.principalType === 'USER' && g.principalId === userId) ||
        (g.principalType === 'UNIT' && activeUnits.has(g.principalId))
    );
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async fetchResourcesBatch(db: any, eventId: string, ids: string[]): Promise<ResourceMetaRow[]> {
    const results: ResourceMetaRow[] = [];
    for (const chunk of chunkIds(ids)) {
      const rows: ResourceMetaRow[] = await db
        .select({
          id: resources.id,
          resourceType: resources.resourceType,
          eventId: resources.eventId,
          visibility: resources.visibility,
          owningUnitId: resources.owningUnitId,
          ownerUserId: resources.ownerUserId,
        })
        .from(resources)
        .where(and(inArray(resources.id, chunk), eq(resources.eventId, eventId)));
      results.push(...rows);
    }
    return results;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async fetchResourceAssignmentsBatch(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    db: any,
    eventId: string,
    ids: string[]
  ): Promise<Array<{ resourceId: string; userId: string | null; unitId: string | null }>> {
    const results: Array<{ resourceId: string; userId: string | null; unitId: string | null }> = [];
    for (const chunk of chunkIds(ids)) {
      const rows = await db
        .select({
          resourceId: resourceAssignments.resourceId,
          userId: resourceAssignments.userId,
          unitId: resourceAssignments.unitId,
        })
        .from(resourceAssignments)
        .where(and(inArray(resourceAssignments.resourceId, chunk), eq(resourceAssignments.eventId, eventId)));
      results.push(...rows);
    }
    return results;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async fetchTaskAssignmentsBatch(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    db: any,
    ids: string[]
  ): Promise<Array<{ id: string; assignedUserId: string | null; assignedUnitId: string | null }>> {
    const results: Array<{ id: string; assignedUserId: string | null; assignedUnitId: string | null }> = [];
    for (const chunk of chunkIds(ids)) {
      const rows = await db
        .select({
          id: operationalTasks.id,
          assignedUserId: operationalTasks.assignedUserId,
          assignedUnitId: operationalTasks.assignedUnitId,
        })
        .from(operationalTasks)
        .where(inArray(operationalTasks.id, chunk));
      results.push(...rows);
    }
    return results;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async fetchLabInputVisibilitiesBatch(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    db: any,
    labIds: string[]
  ): Promise<Array<{ analysisId: string; visibility: string; eventId: string }>> {
    const results: Array<{ analysisId: string; visibility: string; eventId: string }> = [];
    for (const chunk of chunkIds(labIds)) {
      const rows = await db
        .select({
          analysisId: labAnalysisEvidence.analysisId,
          visibility: resources.visibility,
          eventId: resources.eventId,
        })
        .from(labAnalysisEvidence)
        .innerJoin(resources, eq(resources.id, labAnalysisEvidence.evidenceId))
        .where(inArray(labAnalysisEvidence.analysisId, chunk));
      results.push(...rows);
    }
    return results;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async fetchExplicitGrantsBatch(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    db: any,
    eventId: string,
    ids: string[]
  ): Promise<Array<{ resourceId: string; principalType: string; principalId: string }>> {
    const results: Array<{ resourceId: string; principalType: string; principalId: string }> = [];
    for (const chunk of chunkIds(ids)) {
      const rows = (await unionAll(
        db
          .select({
            resourceId: resourceAccessControl.resourceId,
            principalType: resourceAccessControl.principalType,
            principalId: resourceAccessControl.principalId,
          })
          .from(resourceAccessControl)
          .where(inArray(resourceAccessControl.resourceId, chunk)),
        db
          .select({
            resourceId: courtDisclosures.targetResourceId,
            principalType: courtDisclosures.principalType,
            principalId: courtDisclosures.principalId,
          })
          .from(courtDisclosures)
          .where(
            and(
              eq(courtDisclosures.eventId, eventId),
              inArray(courtDisclosures.targetResourceId, chunk),
              isNull(courtDisclosures.revokedAt), eq(courtDisclosures.historyOnly, false)
            )
          )
      )) as Array<{ resourceId: string; principalType: string; principalId: string }>;
      results.push(...rows);
    }
    return results;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async fetchLabMetaBatch(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    db: any,
    ids: string[]
  ): Promise<
    Array<{
      id: string;
      requestedByUserId: string | null;
      assignedUnitId: string | null;
      status: string;
      assignedToUserId: string | null;
    }>
  > {
    const results: Array<{
      id: string;
      requestedByUserId: string | null;
      assignedUnitId: string | null;
      status: string;
      assignedToUserId: string | null;
    }> = [];
    for (const chunk of chunkIds(ids)) {
      const rows = await db
        .select({
          id: labAnalyses.id,
          requestedByUserId: labAnalyses.requestedByUserId,
          assignedUnitId: labAnalyses.assignedUnitId,
          status: labAnalyses.status,
          assignedToUserId: labAnalyses.assignedToUserId,
        })
        .from(labAnalyses)
        .where(inArray(labAnalyses.id, chunk));
      results.push(...rows);
    }
    return results;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async fetchForensicMetaBatch(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    db: any,
    eventId: string,
    ids: string[]
  ): Promise<Array<{ id: string; requestedByUserId: string | null; requestedFromUnitId: string | null }>> {
    const results: Array<{ id: string; requestedByUserId: string | null; requestedFromUnitId: string | null }> = [];
    for (const chunk of chunkIds(ids)) {
      const rows = await db
        .select({
          id: forensicAnalyses.id,
          requestedByUserId: forensicAnalyses.requestedByUserId,
          requestedFromUnitId: forensicAnalyses.requestedFromUnitId,
        })
        .from(forensicAnalyses)
        .where(and(inArray(forensicAnalyses.id, chunk), eq(forensicAnalyses.eventId, eventId)));
      results.push(...rows);
    }
    return results;
  }

  /**
   * Checks whether a resource has an active assignment matching the user or any of the user's units.
   */
  private async isResourceAssignedToUser(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    db: any,
    resourceId: string,
    eventId: string,
    resourceType: string,
    userId: string,
    unitIds: string[]
  ): Promise<boolean> {
    const assignments = await db
      .select({
        userId: resourceAssignments.userId,
        unitId: resourceAssignments.unitId,
      })
      .from(resourceAssignments)
      .where(and(eq(resourceAssignments.resourceId, resourceId), eq(resourceAssignments.eventId, eventId)));

    if (
      assignments.some((assignment: { userId: string | null; unitId: string | null }) =>
        assignmentMatchesPrincipal(assignment, userId, unitIds)
      )
    ) {
      return true;
    }

    if (resourceType !== 'operational_task' && resourceType !== 'task') {
      return false;
    }

    const [task] = await db
      .select({
        id: operationalTasks.id,
        assignedUserId: operationalTasks.assignedUserId,
        assignedUnitId: operationalTasks.assignedUnitId,
      })
      .from(operationalTasks)
      .where(eq(operationalTasks.id, resourceId))
      .limit(1);

    return Boolean(
      task &&
        assignmentMatchesPrincipal({ userId: task.assignedUserId, unitId: task.assignedUnitId }, userId, unitIds)
    );
  }
}
