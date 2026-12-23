import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  UseGuards,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  Header,
} from '@nestjs/common';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import {
  users,
  userIdentities,
  eventMemberships,
  organizationalUnits,
  membershipUnitAssignments,
  unitCapabilities,
  roles,
  rolePermissions,
  roleAssignments,
  resources,
  resourceAssignments,
  MembershipStatus,
} from '@cyris/db';
import { Permissions, PermissionScopes, type PermissionKey } from '@cyris/shared';
import {
  AccessCheckRequestSchema,
  PERMISSION_SPEC_MAP,
  AGENDA_TO_CAPABILITY_KEYS,
  type AccessCheckResponse,
  type AccessGrantSource,
  type EffectiveUserAccessResponse,
} from '@cyris/contracts';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../auth/session.service.js';
import { DatabaseService } from '../database/database.service.js';
import { AuthorizationService } from './authorization.service.js';
import { activeUnitGrant } from './active-unit-grants.js';

const RESOURCE_READ_PERMISSION: Record<string, PermissionKey> = {
  TASK: Permissions.TASK_READ,
  CASE: Permissions.CASE_READ,
  INCIDENT: Permissions.INCIDENT_READ,
  EVIDENCE: Permissions.EVIDENCE_READ,
  FORENSIC_ANALYSIS: Permissions.FORENSICS_READ,
  LAB_ANALYSIS: Permissions.LAB_READ,
  MEDICAL_ENCOUNTER: Permissions.MEDICAL_READ,
  COURT_CASE: Permissions.COURT_READ,
};

const RESOURCE_DB_TYPE: Record<string, string> = {
  TASK: 'operational_task',
  CASE: 'case',
  INCIDENT: 'incident',
  EVIDENCE: 'evidence',
  FORENSIC_ANALYSIS: 'forensic_analysis',
  LAB_ANALYSIS: 'lab_analysis',
  MEDICAL_ENCOUNTER: 'medical_encounter',
  COURT_CASE: 'court_case',
};

@Controller('events/:eventId/authorization')
@UseGuards(AuthGuard)
export class AuthorizationController {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly authz: AuthorizationService
  ) {}

  private get db() {
    return this.dbService.client;
  }

  private async assertCanInspectAccess(user: AuthenticatedUser, eventId: string): Promise<void> {
    const [canRole, canMem] = await Promise.all([
      this.authz.authorize({ user, permission: Permissions.ROLE_READ, context: { eventId } }),
      this.authz.authorize({ user, permission: Permissions.MEMBERSHIP_READ, context: { eventId } }),
    ]);
    if (!canRole && !canMem) {
      throw new ForbiddenException('Missing role or membership read permission for access inspection.');
    }
  }

  @Post('check')
  @Header('Cache-Control', 'private, no-store')
  async checkAccess(
    @Param('eventId') eventId: string,
    @Body() body: unknown,
    @CurrentUser() actor: AuthenticatedUser
  ): Promise<AccessCheckResponse> {
    await this.assertCanInspectAccess(actor, eventId);
    const parse = AccessCheckRequestSchema.safeParse(body);
    if (!parse.success) {
      throw new BadRequestException(parse.error.errors[0]?.message ?? 'Invalid access check payload');
    }
    const { userId, permissionKey, unitId, resourceType, resourceId } = parse.data;

    const [targetUser] = await this.db
      .select({ id: users.id, status: users.status })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!targetUser) {
      throw new NotFoundException('User not found');
    }

    const isCallerPlatformAdmin = await this.authz.authorize({
      user: actor,
      permission: Permissions.PLATFORM_MANAGE,
    });

    const [membership] = await this.db
      .select({ id: eventMemberships.id, status: eventMemberships.status })
      .from(eventMemberships)
      .where(and(eq(eventMemberships.eventId, eventId), eq(eventMemberships.userId, userId)))
      .limit(1);

    if (!isCallerPlatformAdmin && !membership) {
      return {
        decision: 'DENIED',
        reasonCode: 'DENIED_NO_MEMBERSHIP',
        membershipStatus: null,
        userStatus: targetUser.status,
        sources: [],
      };
    }

    // Gather platform and event grant sources for this exact permissionKey
    const [platformRows, eventUnitRows, eventGrantRows] = await Promise.all([
      this.db
        .select({
          roleId: roles.id,
          roleName: roles.name,
          roleSlug: roles.slug,
          permissionKey: rolePermissions.permissionKey,
          scope: rolePermissions.scope,
        })
        .from(roleAssignments)
        .innerJoin(roles, eq(roles.id, roleAssignments.roleId))
        .innerJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
        .where(
          and(
            eq(roleAssignments.userId, userId),
            isNull(roleAssignments.membershipId),
            isNull(roleAssignments.unitId),
            isNull(roles.eventId),
            eq(rolePermissions.scope, PermissionScopes.PLATFORM)
          )
        ),
      membership
        ? this.db
            .select({
              id: organizationalUnits.id,
              name: organizationalUnits.name,
              archivedAt: organizationalUnits.archivedAt,
            })
            .from(membershipUnitAssignments)
            .innerJoin(organizationalUnits, eq(organizationalUnits.id, membershipUnitAssignments.unitId))
            .where(
              and(
                eq(membershipUnitAssignments.membershipId, membership.id),
                eq(organizationalUnits.eventId, eventId)
              )
            )
        : Promise.resolve([]),
      membership
        ? this.db
            .select({
              roleId: roles.id,
              roleName: roles.name,
              roleSlug: roles.slug,
              assignmentUnitId: roleAssignments.unitId,
              permissionKey: rolePermissions.permissionKey,
              scope: rolePermissions.scope,
              unitName: organizationalUnits.name,
              unitArchivedAt: organizationalUnits.archivedAt,
            })
            .from(roleAssignments)
            .innerJoin(roles, eq(roles.id, roleAssignments.roleId))
            .innerJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
            .leftJoin(organizationalUnits, eq(organizationalUnits.id, roleAssignments.unitId))
            .where(
              and(
                eq(roleAssignments.membershipId, membership.id),
                eq(roles.eventId, eventId),
                isNull(roleAssignments.userId),
                eq(rolePermissions.permissionKey, permissionKey)
              )
            )
        : Promise.resolve([]),
    ]);

    const activeUnitIds = new Set(eventUnitRows.filter((u) => !u.archivedAt).map((u) => u.id));
    const sources: AccessGrantSource[] = [];

    for (const p of platformRows) {
      if (p.permissionKey === Permissions.PLATFORM_MANAGE || p.permissionKey === permissionKey) {
        sources.push({
          kind: p.permissionKey === Permissions.PLATFORM_MANAGE ? 'PLATFORM_ADMIN' : 'PLATFORM_ROLE',
          roleId: p.roleId,
          roleName: p.roleName,
          roleSlug: p.roleSlug,
          scope: 'PLATFORM',
          unitId: null,
          unitName: null,
          effective: targetUser.status === 'ACTIVE',
        });
      }
    }

    for (const g of eventGrantRows) {
      const unitActive = !g.assignmentUnitId || (!g.unitArchivedAt && activeUnitIds.has(g.assignmentUnitId));
      const effective =
        targetUser.status === 'ACTIVE' &&
        membership?.status === MembershipStatus.ACTIVE &&
        activeUnitGrant(g.assignmentUnitId, activeUnitIds) &&
        g.scope !== 'PLATFORM' &&
        g.permissionKey !== Permissions.PLATFORM_MANAGE;

      sources.push({
        kind: 'EVENT_ROLE',
        roleId: g.roleId,
        roleName: g.roleName,
        roleSlug: g.roleSlug,
        scope: g.scope as AccessGrantSource['scope'],
        unitId: g.assignmentUnitId,
        unitName: g.unitName ?? null,
        unitActive,
        effective,
      });
    }

    if (targetUser.status !== 'ACTIVE') {
      return {
        decision: 'DENIED',
        reasonCode: 'DENIED_USER_INACTIVE',
        membershipStatus: membership?.status ?? null,
        userStatus: targetUser.status,
        sources,
      };
    }

    // Platform admin / direct platform permission
    if (sources.some((s) => s.kind === 'PLATFORM_ADMIN' && s.effective)) {
      return {
        decision: 'ALLOWED',
        reasonCode: 'ALLOWED_PLATFORM_ADMIN',
        membershipStatus: membership?.status ?? null,
        userStatus: targetUser.status,
        sources,
      };
    }
    if (sources.some((s) => s.kind === 'PLATFORM_ROLE' && s.effective)) {
      return {
        decision: 'ALLOWED',
        reasonCode: 'ALLOWED_PLATFORM_PERMISSION',
        membershipStatus: membership?.status ?? null,
        userStatus: targetUser.status,
        sources,
      };
    }

    if (!membership || membership.status !== MembershipStatus.ACTIVE) {
      return {
        decision: 'DENIED',
        reasonCode: 'DENIED_NO_MEMBERSHIP',
        membershipStatus: membership?.status ?? null,
        userStatus: targetUser.status,
        sources,
      };
    }

    const effectiveEventSources = sources.filter((s) => s.kind === 'EVENT_ROLE' && s.effective);
    if (effectiveEventSources.length === 0) {
      const hasInactiveUnitSource = sources.some((s) => s.kind === 'EVENT_ROLE' && !s.unitActive);
      return {
        decision: 'DENIED',
        reasonCode: hasInactiveUnitSource ? 'DENIED_UNIT_ARCHIVED_OR_UNASSIGNED' : 'DENIED_NO_MATCHING_GRANT',
        membershipStatus: membership.status,
        userStatus: targetUser.status,
        sources,
      };
    }

    // Safe record context lookup (verifies caller can view target record before revealing target user's decision)
    let resolvedUnitId = unitId;
    let resourceOwnerId: string | undefined;
    let resourceAssigneeId: string | undefined;

    if (resourceType && resourceId) {
      const dbType = RESOURCE_DB_TYPE[resourceType];
      const readPerm = RESOURCE_READ_PERMISSION[resourceType];
      if (!dbType || !readPerm) {
        return {
          decision: 'DENIED',
          reasonCode: 'DENIED_RECORD_UNAVAILABLE',
          membershipStatus: membership.status,
          userStatus: targetUser.status,
          sources,
        };
      }

      const [res] = await this.db
        .select()
        .from(resources)
        .where(and(eq(resources.id, resourceId), eq(resources.eventId, eventId), eq(resources.resourceType, dbType)))
        .limit(1);

      if (!res) {
        return {
          decision: 'DENIED',
          reasonCode: 'DENIED_RECORD_UNAVAILABLE',
          membershipStatus: membership.status,
          userStatus: targetUser.status,
          sources,
        };
      }

      const assignments = await this.db
        .select({ userId: resourceAssignments.userId, unitId: resourceAssignments.unitId })
        .from(resourceAssignments)
        .where(eq(resourceAssignments.resourceId, res.id));

      const targetAssigned = assignments.some((a) => a.userId === userId);
      const actorAssigned = assignments.some((a) => a.userId === actor.id);

      const actorCanSee = await this.authz.authorize({
        user: actor,
        permission: readPerm,
        context: {
          eventId,
          unitId: res.owningUnitId ?? undefined,
          resourceOwnerId: res.ownerUserId ?? undefined,
          resourceAssigneeId: actorAssigned ? actor.id : undefined,
        },
      });
      if (!actorCanSee) {
        return {
          decision: 'DENIED',
          reasonCode: 'DENIED_RECORD_UNAVAILABLE',
          membershipStatus: membership.status,
          userStatus: targetUser.status,
          sources,
        };
      }

      resolvedUnitId = res.owningUnitId ?? resolvedUnitId;
      resourceOwnerId = res.ownerUserId ?? undefined;
      resourceAssigneeId = targetAssigned ? userId : undefined;
    }

    // Event-wide grant allows immediately
    if (effectiveEventSources.some((s) => s.scope === 'EVENT')) {
      return {
        decision: 'ALLOWED',
        reasonCode: 'ALLOWED_EVENT_GRANT',
        membershipStatus: membership.status,
        userStatus: targetUser.status,
        sources,
      };
    }

    // Unit-scoped evaluation
    if (resolvedUnitId) {
      const unitMatches = effectiveEventSources.some(
        (s) => s.scope === 'UNIT' && (s.unitId ? s.unitId === resolvedUnitId : activeUnitIds.has(resolvedUnitId!))
      );
      if (unitMatches) {
        return {
          decision: 'ALLOWED',
          reasonCode: 'ALLOWED_UNIT_GRANT',
          membershipStatus: membership.status,
          userStatus: targetUser.status,
          sources,
        };
      }
    }

    // Contextual OWN / ASSIGNED checks
    if (resourceType && resourceId) {
      if (resourceOwnerId === userId && effectiveEventSources.some((s) => s.scope === 'OWN')) {
        return {
          decision: 'ALLOWED',
          reasonCode: 'ALLOWED_RESOURCE_OWNER',
          membershipStatus: membership.status,
          userStatus: targetUser.status,
          sources,
        };
      }
      if (resourceAssigneeId === userId && effectiveEventSources.some((s) => s.scope === 'ASSIGNED')) {
        return {
          decision: 'ALLOWED',
          reasonCode: 'ALLOWED_RESOURCE_ASSIGNEE',
          membershipStatus: membership.status,
          userStatus: targetUser.status,
          sources,
        };
      }
      return {
        decision: 'DENIED',
        reasonCode: 'DENIED_SCOPE_MISMATCH',
        membershipStatus: membership.status,
        userStatus: targetUser.status,
        sources,
      };
    }

    // No record selected yet, and user only holds OWN/ASSIGNED (or UNIT without unitId)
    return {
      decision: 'NEEDS_RECORD',
      reasonCode: 'NEEDS_RECORD_FOR_CONTEXTUAL_SCOPE',
      membershipStatus: membership.status,
      userStatus: targetUser.status,
      sources,
    };
  }

  @Get('effective/:userId')
  @Header('Cache-Control', 'private, no-store')
  async getEffectiveUserAccess(
    @Param('eventId') eventId: string,
    @Param('userId') userId: string,
    @CurrentUser() actor: AuthenticatedUser
  ): Promise<EffectiveUserAccessResponse> {
    await this.assertCanInspectAccess(actor, eventId);

    const [userRow] = await this.db
      .select({
        id: users.id,
        displayName: users.displayName,
        email: users.email,
        status: users.status,
        testExpiresAt: users.testExpiresAt,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!userRow) {
      throw new NotFoundException('User not found');
    }

    const [identities, platformAdminRows, membershipRows] = await Promise.all([
      this.db
        .select({ providerType: userIdentities.providerType })
        .from(userIdentities)
        .where(eq(userIdentities.userId, userId)),
      this.db
        .select({ permissionKey: rolePermissions.permissionKey })
        .from(roleAssignments)
        .innerJoin(roles, eq(roles.id, roleAssignments.roleId))
        .innerJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
        .where(
          and(
            eq(roleAssignments.userId, userId),
            isNull(roleAssignments.membershipId),
            isNull(roleAssignments.unitId),
            isNull(roles.eventId),
            eq(rolePermissions.scope, PermissionScopes.PLATFORM)
          )
        ),
      this.db
        .select({ id: eventMemberships.id, status: eventMemberships.status })
        .from(eventMemberships)
        .where(and(eq(eventMemberships.eventId, eventId), eq(eventMemberships.userId, userId)))
        .limit(1),
    ]);

    const isCallerPlatformAdmin = await this.authz.authorize({
      user: actor,
      permission: Permissions.PLATFORM_MANAGE,
    });

    const membership = membershipRows[0] ?? null;

    if (!isCallerPlatformAdmin && !membership) {
      throw new NotFoundException('User is not a member of this event');
    }

    const authProviders = isCallerPlatformAdmin
      ? Array.from(new Set(identities.map((i) => i.providerType)))
      : [];
    const isPlatformAdmin =
      isCallerPlatformAdmin &&
      userRow.status === 'ACTIVE' &&
      platformAdminRows.some((p) => p.permissionKey === Permissions.PLATFORM_MANAGE);

    let unitList: EffectiveUserAccessResponse['units'] = [];
    let assignmentList: EffectiveUserAccessResponse['assignments'] = [];
    const activeCaps = new Set<string>();
    const warnings: EffectiveUserAccessResponse['warnings'] = [];

    if (membership) {
      const unitRows = await this.db
        .select({
          id: organizationalUnits.id,
          name: organizationalUnits.name,
          slug: organizationalUnits.slug,
          archivedAt: organizationalUnits.archivedAt,
        })
        .from(membershipUnitAssignments)
        .innerJoin(organizationalUnits, eq(organizationalUnits.id, membershipUnitAssignments.unitId))
        .where(and(eq(membershipUnitAssignments.membershipId, membership.id), eq(organizationalUnits.eventId, eventId)))
        .orderBy(organizationalUnits.name);

      const unitIds = unitRows.map((u) => u.id);
      const capRows = unitIds.length
        ? await this.db
            .select({ unitId: unitCapabilities.unitId, capabilityKey: unitCapabilities.capabilityKey })
            .from(unitCapabilities)
            .where(inArray(unitCapabilities.unitId, unitIds))
        : [];
      const capsByUnit = new Map<string, string[]>();
      for (const c of capRows) {
        const list = capsByUnit.get(c.unitId) ?? [];
        list.push(c.capabilityKey);
        capsByUnit.set(c.unitId, list);
      }

      unitList = unitRows.map((u) => {
        const caps = capsByUnit.get(u.id) ?? [];
        const active = !u.archivedAt;
        if (active) {
          for (const cap of caps) activeCaps.add(cap);
        }
        return { id: u.id, name: u.name, slug: u.slug, active, capabilities: caps };
      });

      const activeUnitIds = new Set(unitList.filter((u) => u.active).map((u) => u.id));

      const rawAssignments = await this.db
        .select({
          assignmentId: roleAssignments.id,
          roleId: roles.id,
          roleName: roles.name,
          roleSlug: roles.slug,
          unitId: roleAssignments.unitId,
          unitName: organizationalUnits.name,
          unitArchivedAt: organizationalUnits.archivedAt,
        })
        .from(roleAssignments)
        .innerJoin(roles, eq(roles.id, roleAssignments.roleId))
        .leftJoin(organizationalUnits, eq(organizationalUnits.id, roleAssignments.unitId))
        .where(and(eq(roleAssignments.membershipId, membership.id), eq(roles.eventId, eventId), isNull(roleAssignments.userId)))
        .orderBy(roles.name);

      const roleIds = Array.from(new Set(rawAssignments.map((a) => a.roleId)));
      const permRows = roleIds.length
        ? await this.db
            .select({
              roleId: rolePermissions.roleId,
              permissionKey: rolePermissions.permissionKey,
              scope: rolePermissions.scope,
            })
            .from(rolePermissions)
            .where(inArray(rolePermissions.roleId, roleIds))
        : [];
      const permsByRole = new Map<string, Array<{ permissionKey: string; scope: 'PLATFORM' | 'EVENT' | 'UNIT' | 'OWN' | 'ASSIGNED' }>>();
      for (const p of permRows) {
        const list = permsByRole.get(p.roleId) ?? [];
        list.push({
          permissionKey: p.permissionKey,
          scope: p.scope as 'PLATFORM' | 'EVENT' | 'UNIT' | 'OWN' | 'ASSIGNED',
        });
        permsByRole.set(p.roleId, list);
      }

      assignmentList = rawAssignments.map((a) => {
        const unitActive = !a.unitId || (!a.unitArchivedAt && activeUnitIds.has(a.unitId));
        if (a.unitId && !unitActive) {
          warnings.push({
            code: 'ARCHIVED_UNIT_GRANT',
            unitName: a.unitName ?? undefined,
          });
        }
        return {
          assignmentId: a.assignmentId,
          roleId: a.roleId,
          roleName: a.roleName,
          roleSlug: a.roleSlug,
          unitId: a.unitId,
          unitName: a.unitName ?? null,
          unitActive,
          permissions: permsByRole.get(a.roleId) ?? [],
        };
      });
    }

    // Aggregate effective permissions across active assignments
    const aggMap = new Map<
      string,
      { scopes: Set<'PLATFORM' | 'EVENT' | 'UNIT' | 'OWN' | 'ASSIGNED'>; roleNames: Set<string> }
    >();
    const userIsActive = userRow.status === 'ACTIVE' && membership?.status === MembershipStatus.ACTIVE;

    if (userIsActive) {
      for (const a of assignmentList) {
        if (!a.unitActive) continue;
        for (const p of a.permissions) {
          if (p.scope === 'PLATFORM' || p.permissionKey === Permissions.PLATFORM_MANAGE) continue;
          const entry = aggMap.get(p.permissionKey) ?? { scopes: new Set(), roleNames: new Set() };
          entry.scopes.add(p.scope);
          entry.roleNames.add(a.roleName);
          aggMap.set(p.permissionKey, entry);
        }
      }
    }

    const effectivePermissions: EffectiveUserAccessResponse['effectivePermissions'] = Array.from(aggMap.entries())
      .map(([permissionKey, v]) => ({
        permissionKey,
        scopes: Array.from(v.scopes),
        sourceRoleNames: Array.from(v.roleNames),
      }))
      .sort((a, b) => a.permissionKey.localeCompare(b.permissionKey));

    // Visibility vs permission mismatch warnings
    if (!isPlatformAdmin && userIsActive) {
      const heldPermKeys = new Set(effectivePermissions.map((ep) => ep.permissionKey));
      for (const [agendaKey, reqCaps] of Object.entries(AGENDA_TO_CAPABILITY_KEYS)) {
        const hasVisibleCap = reqCaps.some((cap) => activeCaps.has(cap));
        const hasAnyPermForAgenda = Array.from(heldPermKeys).some(
          (pk) => PERMISSION_SPEC_MAP.get(pk)?.agendaKey === agendaKey
        );
        if (hasVisibleCap && !hasAnyPermForAgenda) {
          warnings.push({ code: 'VISIBLE_AGENDA_WITHOUT_PERMISSION', agendaKey });
        } else if (!hasVisibleCap && hasAnyPermForAgenda) {
          const samplePerm = Array.from(heldPermKeys).find(
            (pk) => PERMISSION_SPEC_MAP.get(pk)?.agendaKey === agendaKey
          );
          warnings.push({
            code: 'PERMISSION_WITHOUT_VISIBLE_AGENDA',
            agendaKey,
            permissionKey: samplePerm,
          });
        }
      }
    }

    return {
      userId: userRow.id,
      displayName: userRow.displayName,
      email: userRow.email,
      userStatus: userRow.status,
      testExpiresAt: isCallerPlatformAdmin && userRow.testExpiresAt ? userRow.testExpiresAt.toISOString() : null,
      authProviders,
      isPlatformAdmin,
      membership,
      units: unitList,
      assignments: assignmentList,
      effectivePermissions,
      warnings,
    };
  }
}
