import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import {
  eventMemberships,
  events,
  membershipUnitAssignments,
  organizationalUnits,
  previewTeamAccounts,
  roleAssignments,
  rolePermissions,
  roles,
  userIdentities,
  users,
} from '@cyris/db';
import { Permissions, PermissionScopes, generateId } from '@cyris/shared';
import type {
  AdminAccountCredentialResponse,
  AdminAccountDetail,
  AdminAccountListQuery,
  AdminAccountListResponse,
  AdminAccountMembershipRole,
  AdminAccountMembershipUnit,
  AdminAccountSummary,
  AssignAdminAccountMembership,
  CreateAdminLocalAccount,
  UpdateAdminAccount,
} from '@cyris/contracts';
import { AuditService } from '../audit/audit.service.js';
import { DatabaseService } from '../database/database.service.js';
import { validateEventRolePermissions } from '../events/event-role-permissions.js';
import { LocalIdentityProvider } from './providers/local-identity.provider.js';
import { SessionService } from './session.service.js';

type AccountSource = 'LOCAL' | 'LDAP' | 'OIDC';

interface AccountRow {
  id: string;
  email: string;
  displayName: string;
  status: string;
  testExpiresAt: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date;
  sources: unknown;
  isPlatformAdmin: boolean;
  membershipCount: number;
}

const isPlatformAdminSql = sql<boolean>`exists (
  select 1 from role_assignments a
  join roles r on r.id = a.role_id
  join role_permissions p on p.role_id = r.id
  where a.user_id = users.id
    and a.membership_id is null
    and a.unit_id is null
    and r.event_id is null
    and p.permission_key = ${Permissions.PLATFORM_MANAGE}
    and p.scope = ${PermissionScopes.PLATFORM}
)`;

const sourcesSql = sql<string[]>`coalesce(
  (select array_agg(distinct i.provider_type order by i.provider_type)
   from user_identities i
   where i.user_id = users.id),
  ARRAY[]::varchar[]
)`;

const membershipCountSql = sql<number>`(
  select count(*)::int
  from event_memberships m
  where m.user_id = users.id
    and m.status = 'ACTIVE'
)`;

const accountSelectFields = {
  id: users.id,
  email: users.email,
  displayName: users.displayName,
  status: users.status,
  testExpiresAt: users.testExpiresAt,
  lastLoginAt: users.lastLoginAt,
  createdAt: users.createdAt,
  sources: sourcesSql,
  isPlatformAdmin: isPlatformAdminSql,
  membershipCount: membershipCountSql,
};

function parseSources(raw: unknown): AccountSource[] {
  const valid = new Set<AccountSource>(['LOCAL', 'LDAP', 'OIDC']);
  if (Array.isArray(raw)) {
    return raw.filter((v): v is AccountSource => typeof v === 'string' && valid.has(v as AccountSource));
  }
  if (typeof raw === 'string' && raw.startsWith('{') && raw.endsWith('}')) {
    return raw
      .slice(1, -1)
      .split(',')
      .map((s) => s.replace(/^"|"$/g, '').trim())
      .filter((v): v is AccountSource => valid.has(v as AccountSource));
  }
  return [];
}

function toSummary(row: AccountRow, now = Date.now()): AdminAccountSummary {
  const status = row.status === 'ACTIVE' ? 'ACTIVE' : 'DISABLED';
  const expired = row.testExpiresAt !== null && row.testExpiresAt.getTime() <= now;
  const effectiveStatus = status !== 'ACTIVE' ? 'DISABLED' : expired ? 'EXPIRED' : 'ACTIVE';
  return {
    id: row.id,
    email: row.email,
    displayName: row.displayName,
    status,
    effectiveStatus,
    validity: row.testExpiresAt === null ? 'PERMANENT' : 'TEMPORARY',
    expiresAt: row.testExpiresAt ? row.testExpiresAt.toISOString() : null,
    sources: parseSources(row.sources),
    isPlatformAdmin: Boolean(row.isPlatformAdmin),
    membershipCount: Number(row.membershipCount ?? 0),
    lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class AdminAccountsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly local: LocalIdentityProvider,
    private readonly sessions: SessionService
  ) {}

  private async loadSummary(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    executor: any,
    userId: string
  ): Promise<AdminAccountSummary | null> {
    const [row] = await executor
      .select(accountSelectFields)
      .from(users)
      .leftJoin(previewTeamAccounts, eq(previewTeamAccounts.userId, users.id))
      .where(and(eq(users.id, userId), isNull(previewTeamAccounts.userId)))
      .limit(1);
    return row ? toSummary(row) : null;
  }

  async list(query: AdminAccountListQuery): Promise<AdminAccountListResponse> {
    const now = new Date();
    const conditions: SQL[] = [isNull(previewTeamAccounts.userId)];

    const trimmed = query.q.trim();
    if (trimmed) {
      conditions.push(
        sql`(strpos(lower(${users.displayName}), lower(${trimmed})) > 0 or strpos(lower(${users.email}), lower(${trimmed})) > 0)`
      );
    }

    if (query.status === 'ACTIVE') {
      conditions.push(eq(users.status, 'ACTIVE'));
      conditions.push(or(isNull(users.testExpiresAt), gt(users.testExpiresAt, now))!);
    } else if (query.status === 'DISABLED') {
      conditions.push(ne(users.status, 'ACTIVE'));
    } else if (query.status === 'EXPIRED') {
      conditions.push(eq(users.status, 'ACTIVE'));
      conditions.push(isNotNull(users.testExpiresAt));
      conditions.push(sql`${users.testExpiresAt} <= ${now}`);
    }

    if (query.validity === 'PERMANENT') {
      conditions.push(isNull(users.testExpiresAt));
    } else if (query.validity === 'TEMPORARY') {
      conditions.push(isNotNull(users.testExpiresAt));
    }

    if (query.source !== 'ALL') {
      conditions.push(
        sql`exists (select 1 from user_identities i where i.user_id = ${users.id} and i.provider_type = ${query.source})`
      );
    }

    const whereClause = and(...conditions);

    const [{ total }] = await this.db.client
      .select({ total: sql<number>`count(*)::int` })
      .from(users)
      .leftJoin(previewTeamAccounts, eq(previewTeamAccounts.userId, users.id))
      .where(whereClause);

    const totalCount = Number(total ?? 0);
    const totalPages = Math.max(1, Math.ceil(totalCount / query.pageSize));
    const effectivePage = Math.min(query.page, totalPages);
    const offset = (effectivePage - 1) * query.pageSize;

    const rows = await this.db.client
      .select(accountSelectFields)
      .from(users)
      .leftJoin(previewTeamAccounts, eq(previewTeamAccounts.userId, users.id))
      .where(whereClause)
      .orderBy(desc(users.createdAt), asc(users.email))
      .limit(query.pageSize)
      .offset(offset);

    return {
      items: rows.map((row) => toSummary(row, now.getTime())),
      total: totalCount,
      page: effectivePage,
      pageSize: query.pageSize,
    };
  }

  async getDetail(userId: string): Promise<AdminAccountDetail> {
    const summary = await this.loadSummary(this.db.client, userId);
    if (!summary) {
      throw new NotFoundException('Account not found');
    }

    const membershipRows = await this.db.client
      .select({
        membershipId: eventMemberships.id,
        eventId: eventMemberships.eventId,
        eventName: events.name,
        eventStatus: events.status,
        status: eventMemberships.status,
        createdAt: eventMemberships.createdAt,
      })
      .from(eventMemberships)
      .innerJoin(events, eq(eventMemberships.eventId, events.id))
      .where(eq(eventMemberships.userId, userId))
      .orderBy(desc(eventMemberships.createdAt), asc(events.name));

    const membershipIds = membershipRows.map((row) => row.membershipId);
    const unitsByMembership = new Map<string, AdminAccountMembershipUnit[]>();
    const rolesByMembership = new Map<string, AdminAccountMembershipRole[]>();

    if (membershipIds.length > 0) {
      const [unitRows, roleRows] = await Promise.all([
        this.db.client
          .select({
            membershipId: membershipUnitAssignments.membershipId,
            id: organizationalUnits.id,
            name: organizationalUnits.name,
          })
          .from(membershipUnitAssignments)
          .innerJoin(organizationalUnits, eq(membershipUnitAssignments.unitId, organizationalUnits.id))
          .where(inArray(membershipUnitAssignments.membershipId, membershipIds))
          .orderBy(asc(organizationalUnits.name)),
        this.db.client
          .select({
            membershipId: roleAssignments.membershipId,
            id: roles.id,
            name: roles.name,
            slug: roles.slug,
            unitId: roleAssignments.unitId,
            unitName: organizationalUnits.name,
          })
          .from(roleAssignments)
          .innerJoin(roles, eq(roleAssignments.roleId, roles.id))
          .leftJoin(organizationalUnits, eq(roleAssignments.unitId, organizationalUnits.id))
          .where(inArray(roleAssignments.membershipId, membershipIds))
          .orderBy(asc(roles.name)),
      ]);

      for (const row of unitRows) {
        const list = unitsByMembership.get(row.membershipId) ?? [];
        list.push({ id: row.id, name: row.name });
        unitsByMembership.set(row.membershipId, list);
      }

      for (const row of roleRows) {
        if (!row.membershipId) continue;
        const list = rolesByMembership.get(row.membershipId) ?? [];
        list.push({
          id: row.id,
          name: row.name,
          slug: row.slug,
          unitId: row.unitId ?? null,
          unitName: row.unitName ?? null,
        });
        rolesByMembership.set(row.membershipId, list);
      }
    }

    return {
      ...summary,
      memberships: membershipRows.map((row) => ({
        membershipId: row.membershipId,
        eventId: row.eventId,
        eventName: row.eventName,
        eventStatus: row.eventStatus,
        status: row.status,
        joinedAt: row.createdAt.toISOString(),
        units: unitsByMembership.get(row.membershipId) ?? [],
        roles: rolesByMembership.get(row.membershipId) ?? [],
      })),
    };
  }

  async createLocal(
    input: CreateAdminLocalAccount,
    actorUserId: string
  ): Promise<AdminAccountCredentialResponse> {
    const email = input.email.trim().toLowerCase();
    const id = generateId();
    const password = randomBytes(24).toString('base64url');
    const passwordHash = await this.local.hashPassword(password);
    const testExpiresAt =
      input.validityMode === 'PERMANENT'
        ? null
        : new Date(Date.now() + input.validHours! * 3600000);

    const account = await this.db.client.transaction(async (tx) => {
      const [existingUser] = await tx
        .select({ id: users.id })
        .from(users)
        .where(sql`lower(${users.email}) = ${email}`)
        .limit(1);
      if (existingUser) {
        throw new ConflictException('An account with this email already exists');
      }

      const [existingIdentity] = await tx
        .select({ id: userIdentities.id })
        .from(userIdentities)
        .where(
          and(
            eq(userIdentities.providerType, 'LOCAL'),
            eq(userIdentities.providerSubject, email)
          )
        )
        .limit(1);
      if (existingIdentity) {
        throw new ConflictException('A local identity with this email already exists');
      }

      await tx.insert(users).values({
        id,
        email,
        displayName: input.displayName.trim(),
        status: 'ACTIVE',
        testExpiresAt,
      });

      await tx.insert(userIdentities).values({
        userId: id,
        providerType: 'LOCAL',
        providerSubject: email,
        passwordHash,
      });

      if (input.eventId && input.roleId && input.unitId) {
        await this.enrollInExerciseTx(tx, {
          userId: id,
          eventId: input.eventId,
          roleId: input.roleId,
          unitId: input.unitId,
        });
      }

      await this.audit.record({
        txClient: tx,
        eventId: input.eventId ?? null,
        actorUserId,
        action: 'auth.local_account.created',
        category: 'auth',
        resourceType: 'user',
        resourceId: id,
        metadata: {
          email,
          validityMode: input.validityMode,
          expiresAt: testExpiresAt ? testExpiresAt.toISOString() : null,
          ...(input.eventId ? { eventId: input.eventId, roleId: input.roleId, unitId: input.unitId } : {}),
        },
      });

      const created = await this.loadSummary(tx, id);
      if (!created) throw new Error('Created account could not be loaded');
      return created;
    });

    return { account, password };
  }

  private async lockNonPreviewAccount(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tx: any,
    userId: string
  ) {
    const [current] = await tx
      .select({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        status: users.status,
        testExpiresAt: users.testExpiresAt,
        isPlatformAdmin: isPlatformAdminSql,
      })
      .from(users)
      .where(eq(users.id, userId))
      .for('update')
      .limit(1);

    if (!current) {
      throw new NotFoundException('Account not found');
    }

    const [preview] = await tx
      .select({ userId: previewTeamAccounts.userId })
      .from(previewTeamAccounts)
      .where(eq(previewTeamAccounts.userId, userId))
      .limit(1);

    if (preview) {
      throw new NotFoundException('Account not found');
    }

    return current;
  }

  async updateAccount(
    userId: string,
    input: UpdateAdminAccount,
    actorUserId: string
  ): Promise<AdminAccountSummary> {
    let shouldRevokeSessions = false;

    const updated = await this.db.client.transaction(async (tx) => {
      const touchesPlatformAdminInvariant =
        input.status === 'DISABLED' || input.validityMode === 'TEMPORARY';
      if (touchesPlatformAdminInvariant) {
        // Match PlatformAdminsService lock order to prevent deadlocks and race conditions.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext('cyris.platform-admins'))`);
        const now = new Date();
        const [actor] = await tx
          .select({ id: users.id })
          .from(users)
          .leftJoin(previewTeamAccounts, eq(previewTeamAccounts.userId, users.id))
          .where(
            and(
              eq(users.id, actorUserId),
              eq(users.status, 'ACTIVE'),
              or(isNull(users.testExpiresAt), gt(users.testExpiresAt, now)),
              isNull(previewTeamAccounts.userId),
              isPlatformAdminSql
            )
          )
          .limit(1);
        if (!actor) {
          throw new ForbiddenException();
        }
      }

      const current = await this.lockNonPreviewAccount(tx, userId);

      if (input.status === 'DISABLED' && actorUserId === userId) {
        throw new ConflictException('Cannot disable your own administrator account');
      }

      if (touchesPlatformAdminInvariant && current.isPlatformAdmin) {
        const otherPermanentAdmins = await tx
          .select({ id: users.id })
          .from(users)
          .leftJoin(previewTeamAccounts, eq(previewTeamAccounts.userId, users.id))
          .where(
            and(
              ne(users.id, userId),
              eq(users.status, 'ACTIVE'),
              isNull(users.testExpiresAt),
              isNull(previewTeamAccounts.userId),
              isPlatformAdminSql
            )
          )
          .limit(1);
        if (otherPermanentAdmins.length === 0) {
          if (input.status === 'DISABLED') {
            throw new ConflictException('Cannot disable the last active platform administrator');
          }
          if (input.validityMode === 'TEMPORARY') {
            throw new ConflictException(
              'Cannot make the last active permanent platform administrator temporary'
            );
          }
        }
      }

      if (input.validityMode !== undefined) {
        const [localIdentity] = await tx
          .select({ id: userIdentities.id })
          .from(userIdentities)
          .where(and(eq(userIdentities.userId, userId), eq(userIdentities.providerType, 'LOCAL')))
          .limit(1);
        if (!localIdentity) {
          throw new ConflictException('Validity controls apply only to accounts with local credentials');
        }
      }

      const patch: Record<string, unknown> = { updatedAt: new Date() };
      const changes: Record<string, unknown> = {};

      if (input.displayName !== undefined && input.displayName.trim() !== current.displayName) {
        patch.displayName = input.displayName.trim();
        changes.displayName = { from: current.displayName, to: patch.displayName };
      }

      if (input.status !== undefined && input.status !== current.status) {
        patch.status = input.status;
        changes.status = { from: current.status, to: input.status };
        if (input.status === 'DISABLED') shouldRevokeSessions = true;
      }

      if (input.validityMode !== undefined) {
        const nextExpiry =
          input.validityMode === 'PERMANENT'
            ? null
            : new Date(Date.now() + input.validHours! * 3600000);
        patch.testExpiresAt = nextExpiry;
        changes.validity = {
          fromMode: current.testExpiresAt === null ? 'PERMANENT' : 'TEMPORARY',
          fromExpiresAt: current.testExpiresAt?.toISOString() ?? null,
          toMode: input.validityMode,
          toExpiresAt: nextExpiry?.toISOString() ?? null,
        };
      }

      if (Object.keys(changes).length > 0) {
        await tx.update(users).set(patch).where(eq(users.id, userId));
        const action =
          changes.status && input.status === 'DISABLED'
            ? 'auth.account.disabled'
            : changes.status && input.status === 'ACTIVE'
              ? 'auth.account.activated'
              : changes.validity
                ? 'auth.account.validity_changed'
                : 'auth.account.updated';
        await this.audit.record({
          txClient: tx,
          actorUserId,
          action,
          category: 'auth',
          resourceType: 'user',
          resourceId: userId,
          changes,
        });
      }

      const summary = await this.loadSummary(tx, userId);
      if (!summary) throw new NotFoundException('Account not found');
      return summary;
    });

    if (shouldRevokeSessions) {
      try {
        await this.sessions.revokeAllUserSessions(userId);
      } catch {
        // DB status remains authoritative even when Redis is unavailable.
      }
    }

    return updated;
  }

  async resetPassword(
    userId: string,
    actorUserId: string
  ): Promise<AdminAccountCredentialResponse> {
    const password = randomBytes(24).toString('base64url');
    const passwordHash = await this.local.hashPassword(password);

    const account = await this.db.client.transaction(async (tx) => {
      await this.lockNonPreviewAccount(tx, userId);

      const [identity] = await tx
        .select({ id: userIdentities.id })
        .from(userIdentities)
        .where(and(eq(userIdentities.userId, userId), eq(userIdentities.providerType, 'LOCAL')))
        .for('update')
        .limit(1);

      if (!identity) {
        throw new ConflictException('Password reset is available only for local accounts');
      }

      await tx
        .update(userIdentities)
        .set({ passwordHash, updatedAt: new Date() })
        .where(eq(userIdentities.id, identity.id));

      await tx.update(users).set({ updatedAt: new Date() }).where(eq(users.id, userId));

      await this.audit.record({
        txClient: tx,
        actorUserId,
        action: 'auth.local_account.password_reset',
        category: 'auth',
        resourceType: 'user',
        resourceId: userId,
      });

      const summary = await this.loadSummary(tx, userId);
      if (!summary) throw new NotFoundException('Account not found');
      return summary;
    });

    try {
      await this.sessions.revokeAllUserSessions(userId);
    } catch {
      // Do not fail password reset if Redis session store is temporarily unreachable.
    }

    return { account, password };
  }

  async revokeSessions(userId: string, actorUserId: string): Promise<{ ok: true }> {
    const summary = await this.loadSummary(this.db.client, userId);
    if (!summary) {
      throw new NotFoundException('Account not found');
    }

    await this.sessions.revokeAllUserSessions(userId);

    await this.audit.record({
      actorUserId,
      action: 'auth.account.sessions_revoked',
      category: 'auth',
      resourceType: 'user',
      resourceId: userId,
    });

    return { ok: true };
  }

  async assignMembership(
    userId: string,
    input: AssignAdminAccountMembership,
    actorUserId: string
  ): Promise<AdminAccountSummary> {
    return this.db.client.transaction(async (tx) => {
      await this.lockNonPreviewAccount(tx, userId);

      await this.enrollInExerciseTx(tx, {
        userId,
        eventId: input.eventId,
        roleId: input.roleId,
        unitId: input.unitId,
      });

      await this.audit.record({
        txClient: tx,
        eventId: input.eventId,
        actorUserId,
        action: 'auth.account.membership_assigned',
        category: 'authorization',
        resourceType: 'user',
        resourceId: userId,
        metadata: {
          eventId: input.eventId,
          roleId: input.roleId,
          unitId: input.unitId,
        },
      });

      const summary = await this.loadSummary(tx, userId);
      if (!summary) throw new NotFoundException('Account not found');
      return summary;
    });
  }

  private async enrollInExerciseTx(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tx: any,
    params: { userId: string; eventId: string; roleId: string; unitId: string }
  ): Promise<void> {
    const [event] = await tx
      .select({ id: events.id, status: events.status })
      .from(events)
      .where(eq(events.id, params.eventId))
      .for('update')
      .limit(1);
    if (!event) throw new NotFoundException('Exercise not found');
    if (['CLOSED', 'ARCHIVED'].includes(event.status)) {
      throw new ConflictException('Exercise is read-only');
    }

    const [role] = await tx
      .select({ id: roles.id })
      .from(roles)
      .where(and(eq(roles.id, params.roleId), eq(roles.eventId, params.eventId)))
      .for('update')
      .limit(1);
    const [unit] = await tx
      .select({ id: organizationalUnits.id })
      .from(organizationalUnits)
      .where(
        and(
          eq(organizationalUnits.id, params.unitId),
          eq(organizationalUnits.eventId, params.eventId),
          isNull(organizationalUnits.archivedAt)
        )
      )
      .limit(1);

    if (!role || !unit) {
      throw new BadRequestException('Select a role and active unit from this exercise');
    }

    const grants = await tx.select().from(rolePermissions).where(eq(rolePermissions.roleId, role.id));
    if (!grants.length) {
      throw new BadRequestException('Select a role with event permissions');
    }
    validateEventRolePermissions(grants);

    const [existingMembership] = await tx
      .select({ id: eventMemberships.id, status: eventMemberships.status })
      .from(eventMemberships)
      .where(and(eq(eventMemberships.eventId, params.eventId), eq(eventMemberships.userId, params.userId)))
      .for('update')
      .limit(1);

    const membershipId = existingMembership?.id ?? generateId();
    if (!existingMembership) {
      await tx.insert(eventMemberships).values({
        id: membershipId,
        eventId: params.eventId,
        userId: params.userId,
        status: 'ACTIVE',
      });
    } else if (existingMembership.status !== 'ACTIVE') {
      await tx
        .update(eventMemberships)
        .set({ status: 'ACTIVE', updatedAt: new Date() })
        .where(eq(eventMemberships.id, membershipId));
    }

    const [existingUnit] = await tx
      .select({ id: membershipUnitAssignments.id })
      .from(membershipUnitAssignments)
      .where(
        and(
          eq(membershipUnitAssignments.membershipId, membershipId),
          eq(membershipUnitAssignments.unitId, unit.id)
        )
      )
      .limit(1);
    if (!existingUnit) {
      await tx.insert(membershipUnitAssignments).values({ membershipId, unitId: unit.id });
    }

    const [existingRole] = await tx
      .select({ id: roleAssignments.id })
      .from(roleAssignments)
      .where(
        and(
          eq(roleAssignments.membershipId, membershipId),
          eq(roleAssignments.roleId, role.id),
          eq(roleAssignments.unitId, unit.id)
        )
      )
      .limit(1);
    if (existingRole) {
      throw new ConflictException('Account already holds this role in the selected unit');
    }

    await tx.insert(roleAssignments).values({
      membershipId,
      roleId: role.id,
      unitId: unit.id,
    });
  }
}
