import { activeUnitGrant } from './active-unit-grants.js';
import { Injectable, ForbiddenException, Logger } from '@nestjs/common';
import { eq, and, isNull } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import type { AuthenticatedUser } from '../auth/session.service.js';
import {
  roles,
  rolePermissions,
  roleAssignments,
  eventMemberships,
  membershipUnitAssignments,
  organizationalUnits,
  MembershipStatus,
  users,
} from '@cyris/db';
import {
  Permissions,
  PermissionScopes,
  type PermissionKey,
} from '@cyris/shared';

export interface AuthorizeParams {
  user: AuthenticatedUser;
  permission: PermissionKey;
  context?: {
    eventId?: string;
    unitId?: string;
    resourceOwnerId?: string;
    resourceAssigneeId?: string;
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  txClient?: any;
}

export interface AuthorizationRequestScope {
  actorUserId?: string;
  targetUserId?: string;
  eventId?: string;
}

interface PlatformAuthzSnapshot {
  isPlatformAdmin: boolean;
  permissionKeys: ReadonlySet<string>;
}

interface EventRoleGrant {
  roleId: string;
  assignmentUnitId: string | null;
  permissionKey: string;
  scope: string;
}

interface EventAuthzSnapshot {
  membershipId: string | null;
  activeUnits: ReadonlySet<string>;
  grants: readonly EventRoleGrant[];
}

interface RequestAuthzState {
  userId: string;
  principalKey: string;
  platform?: Promise<PlatformAuthzSnapshot>;
  events: Map<string, Promise<EventAuthzSnapshot>>;
}

// Strict single-HTTP-request memoization bound to the fresh AuthenticatedUser object
// created by AuthGuard (after ViewAsService.apply). There is NO global, TTL, or
// cross-request ACL cache: non-HTTP callers, tests reusing a user object without
// beginAuthorizationRequest(), and callers passing txClient always read live DB state.
const requestAuthzStates = new WeakMap<AuthenticatedUser, RequestAuthzState>();

function buildPrincipalKey(user: AuthenticatedUser, scope?: AuthorizationRequestScope): string {
  return `${user.id}|${scope?.actorUserId ?? ''}|${scope?.targetUserId ?? ''}|${scope?.eventId ?? ''}`;
}

export function beginAuthorizationRequest(
  user: AuthenticatedUser,
  scope?: AuthorizationRequestScope
): void {
  const principalKey = buildPrincipalKey(user, scope);
  const existing = requestAuthzStates.get(user);
  if (existing && existing.userId === user.id && existing.principalKey === principalKey) {
    return;
  }
  requestAuthzStates.set(user, {
    userId: user.id,
    principalKey,
    events: new Map(),
  });
}

@Injectable()
export class AuthorizationService {
  private readonly logger = new Logger(AuthorizationService.name);

  constructor(private readonly databaseService: DatabaseService) {}

  /**
   * Central server-side policy evaluation boundary.
   * Denies by default. Resolves platform assignments, event memberships,
   * role assignments, and permission scope matching.
   */
  async authorize(params: AuthorizeParams): Promise<boolean> {
    const { user, permission, context, txClient } = params;
    if (!user || user.status !== 'ACTIVE') {
      return false;
    }

    const db = txClient || this.databaseService.client;
    const state = this.getRequestState(user, txClient);

    if (!context?.eventId) {
      const platform = await this.loadPlatformSnapshot(db, user, state);
      return platform.isPlatformAdmin || platform.permissionKeys.has(permission);
    }

    const [platform, eventSnapshot] = await Promise.all([
      this.loadPlatformSnapshot(db, user, state),
      this.loadEventSnapshot(db, user, context.eventId, state),
    ]);

    if (platform.isPlatformAdmin || platform.permissionKeys.has(permission)) {
      return true;
    }

    return this.evaluateEventGrant(eventSnapshot, user.id, permission, context);
  }

  /**
   * Module availability, not authorization to read or mutate a resource.
   * An ASSIGNED grant makes a member eligible to receive work and see service
   * status before an assignment exists. Resource access still uses authorize /
   * ResourceAccessService with the actual owner and assignment.
   */
  async hasEventCapability(params: {
    user: AuthenticatedUser;
    permission: PermissionKey;
    eventId: string;
    unitId?: string;
    resourceScopes: readonly ('OWN' | 'ASSIGNED')[];
    requireUnitMembership?: boolean;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    txClient?: any;
  }): Promise<boolean> {
    const { permission, ...context } = params;
    return (await this.eventCapabilities({ ...context, permissions: [permission] })).has(permission);
  }

  /**
   * Batch capability checks for a single effective identity and exercise.
   * No cross-request cache: revocation, unit membership and DB user status are checked anew
   * on every request. Within one authenticated HTTP request, reuses the request-scoped snapshot.
   * These are availability grants, not permission to access individual records.
   */
  async eventCapabilities(params: {
    user: AuthenticatedUser;
    permissions: readonly PermissionKey[];
    eventId: string;
    unitId?: string;
    resourceScopes: readonly ('OWN' | 'ASSIGNED')[];
    requireUnitMembership?: boolean;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    txClient?: any;
  }): Promise<ReadonlySet<PermissionKey>> {
    const { user, eventId, unitId, resourceScopes, txClient } = params;
    const requested = [...new Set(params.permissions)];
    const allowed = new Set<PermissionKey>();
    if (!user || user.status !== 'ACTIVE' || !requested.length) return allowed;

    const db = txClient || this.databaseService.client;
    const state = this.getRequestState(user, txClient);

    const [platform, eventSnapshot] = await Promise.all([
      this.loadPlatformSnapshot(db, user, state),
      this.loadEventSnapshot(db, user, eventId, state),
    ]);

    if (!eventSnapshot.membershipId) return allowed;
    const unitIds = eventSnapshot.activeUnits;
    if (params.requireUnitMembership && (!unitId || !unitIds.has(unitId))) return allowed;
    if (platform.isPlatformAdmin) return new Set(requested);

    for (const permission of requested) {
      if (platform.permissionKeys.has(permission)) {
        allowed.add(permission);
      }
    }

    const requestedKeys = new Set<string>(requested);
    for (const grant of eventSnapshot.grants) {
      if (!requestedKeys.has(grant.permissionKey) || !activeUnitGrant(grant.assignmentUnitId, unitIds)) {
        continue;
      }
      if (grant.permissionKey === Permissions.PLATFORM_MANAGE || grant.scope === PermissionScopes.PLATFORM) {
        continue;
      }
      if (unitId && grant.assignmentUnitId && grant.assignmentUnitId !== unitId) {
        continue;
      }
      const matches =
        grant.scope === PermissionScopes.EVENT ||
        (grant.scope === PermissionScopes.UNIT
          ? unitId
            ? grant.assignmentUnitId === unitId || (!grant.assignmentUnitId && unitIds.has(unitId))
            : grant.assignmentUnitId
              ? unitIds.has(grant.assignmentUnitId)
              : unitIds.size > 0
          : resourceScopes.some((scope) => grant.scope === scope));
      if (matches) {
        allowed.add(grant.permissionKey as PermissionKey);
      }
    }

    return allowed;
  }

  /**
   * Returns active non-archived organizational unit IDs for an active member in an event,
   * reusing the request-scoped authorization snapshot when active.
   */
  async getActiveEventUnitIds(
    user: AuthenticatedUser,
    eventId: string,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    txClient?: any
  ): Promise<ReadonlySet<string>> {
    if (!user || user.status !== 'ACTIVE') {
      return new Set();
    }
    const db = txClient || this.databaseService.client;
    const state = this.getRequestState(user, txClient);
    const snapshot = await this.loadEventSnapshot(db, user, eventId, state);
    return snapshot.activeUnits;
  }

  /**
   * Asserts permission or throws ForbiddenException.
   */
  async assertAuthorized(params: AuthorizeParams): Promise<void> {
    const isAllowed = await this.authorize(params);
    if (!isAllowed) {
      this.logger.warn(
        `Access denied for user '${params.user.id}' on permission '${params.permission}' in context ${JSON.stringify(
          params.context
        )}`
      );
      throw new ForbiddenException(
        `Forbidden: Missing permission '${params.permission}' for the requested resource.`
      );
    }
  }

  private getRequestState(user: AuthenticatedUser, txClient?: unknown): RequestAuthzState | undefined {
    if (txClient) return undefined;
    const state = requestAuthzStates.get(user);
    if (!state || state.userId !== user.id) return undefined;
    return state;
  }

  private loadPlatformSnapshot(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    db: any,
    user: AuthenticatedUser,
    state?: RequestAuthzState
  ): Promise<PlatformAuthzSnapshot> {
    if (!state) {
      return this.fetchPlatformSnapshot(db, user.id);
    }
    if (state.platform) {
      return state.platform;
    }
    const pending = this.fetchPlatformSnapshot(db, user.id).catch((err) => {
      if (state.platform === pending) {
        state.platform = undefined;
      }
      throw err;
    });
    state.platform = pending;
    return pending;
  }

  private async fetchPlatformSnapshot(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    db: any,
    userId: string
  ): Promise<PlatformAuthzSnapshot> {
    const rows: Array<{ permissionKey: string }> = await db
      .select({
        permissionKey: rolePermissions.permissionKey,
      })
      .from(roleAssignments)
      .innerJoin(users, eq(users.id, roleAssignments.userId))
      .innerJoin(roles, eq(roleAssignments.roleId, roles.id))
      .innerJoin(rolePermissions, eq(roles.id, rolePermissions.roleId))
      .where(
        and(
          eq(roleAssignments.userId, userId),
          eq(users.status, 'ACTIVE'),
          isNull(roleAssignments.membershipId),
          isNull(roleAssignments.unitId),
          isNull(roles.eventId),
          eq(rolePermissions.scope, PermissionScopes.PLATFORM)
        )
      );

    const permissionKeys = new Set(rows.map((r) => r.permissionKey));
    return {
      isPlatformAdmin: permissionKeys.has(Permissions.PLATFORM_MANAGE),
      permissionKeys,
    };
  }

  private loadEventSnapshot(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    db: any,
    user: AuthenticatedUser,
    eventId: string,
    state?: RequestAuthzState
  ): Promise<EventAuthzSnapshot> {
    if (!state) {
      return this.fetchEventSnapshot(db, user.id, eventId);
    }
    const cacheKey = `${state.principalKey}:${eventId}`;
    const existing = state.events.get(cacheKey);
    if (existing) {
      return existing;
    }
    const pending = this.fetchEventSnapshot(db, user.id, eventId).catch((err) => {
      if (state.events.get(cacheKey) === pending) {
        state.events.delete(cacheKey);
      }
      throw err;
    });
    state.events.set(cacheKey, pending);
    return pending;
  }

  private async fetchEventSnapshot(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    db: any,
    userId: string,
    eventId: string
  ): Promise<EventAuthzSnapshot> {
    const [membership] = (await db
      .select({
        id: eventMemberships.id,
        status: eventMemberships.status,
        userStatus: users.status,
      })
      .from(eventMemberships)
      .innerJoin(users, eq(users.id, eventMemberships.userId))
      .where(and(eq(eventMemberships.eventId, eventId), eq(eventMemberships.userId, userId)))
      .limit(1)) as Array<{ id: string; status: string; userStatus: string }>;

    if (!membership || membership.status !== MembershipStatus.ACTIVE || membership.userStatus !== 'ACTIVE') {
      return {
        membershipId: null,
        activeUnits: new Set(),
        grants: [],
      };
    }

    const [unitRows, grants]: [Array<{ id: string }>, EventRoleGrant[]] = await Promise.all([
      db
        .select({ id: membershipUnitAssignments.unitId })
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
            isNull(roleAssignments.userId)
          )
        ),
    ]);

    return {
      membershipId: membership.id,
      activeUnits: new Set(unitRows.map((row) => row.id)),
      grants,
    };
  }

  private evaluateEventGrant(
    snapshot: EventAuthzSnapshot,
    userId: string,
    permission: PermissionKey,
    context: NonNullable<AuthorizeParams['context']>
  ): boolean {
    if (!snapshot.membershipId) {
      return false;
    }

    for (const ra of snapshot.grants) {
      if (!activeUnitGrant(ra.assignmentUnitId, snapshot.activeUnits)) continue;
      if (
        ra.permissionKey !== permission ||
        ra.permissionKey === Permissions.PLATFORM_MANAGE ||
        ra.scope === PermissionScopes.PLATFORM
      ) {
        continue;
      }

      // Platform permissions can only be granted through a platform role.
      if (ra.scope === PermissionScopes.EVENT) {
        return true;
      }

      // Scope: UNIT applies if unit context matches assigned unit
      if (ra.scope === PermissionScopes.UNIT && context.unitId) {
        if (ra.assignmentUnitId) {
          if (ra.assignmentUnitId === context.unitId) return true;
          continue;
        }

        if (snapshot.activeUnits.has(context.unitId)) return true;
      }

      // Scope: OWN (Resource owner check)
      if (ra.scope === PermissionScopes.OWN && context.resourceOwnerId === userId) {
        return true;
      }

      // Scope: ASSIGNED (Resource assignee check)
      if (ra.scope === PermissionScopes.ASSIGNED && context.resourceAssigneeId === userId) {
        return true;
      }
    }

    return false;
  }
}
