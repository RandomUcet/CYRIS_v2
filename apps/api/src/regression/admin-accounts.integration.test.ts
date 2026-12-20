import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { eq, inArray, sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { Redis } from 'ioredis';
import {
  auditEvents,
  closeDatabaseConnection,
  eventMemberships,
  events,
  getDbClient,
  organizationalUnits,
  previewTeamAccounts,
  roleAssignments,
  rolePermissions,
  roles,
  userIdentities,
  users,
} from '@cyris/db';
import { generateId, Permissions, PermissionScopes } from '@cyris/shared';
import {
  AdminAccountListQuerySchema,
  AssignAdminAccountMembershipSchema,
  CreateAdminLocalAccountSchema,
  UpdateAdminAccountSchema,
} from '@cyris/contracts';
import { AuditService } from '../modules/audit/audit.service.js';
import { AuthorizationService } from '../modules/authorization/authorization.service.js';
import { AdminAccountsController } from '../modules/auth/admin-accounts.controller.js';
import { AdminAccountsService } from '../modules/auth/admin-accounts.service.js';
import { LocalIdentityProvider } from '../modules/auth/providers/local-identity.provider.js';
import { SessionService, type AuthenticatedUser } from '../modules/auth/session.service.js';
import type { DatabaseService } from '../modules/database/database.service.js';
import type { QueueService } from '../modules/queue/queue.service.js';
import { requireVerifiedIsolatedDatabase } from './isolated-postgres-harness.js';

const databaseUrl = requireVerifiedIsolatedDatabase();

test(
  'admin accounts lifecycle supports permanent & temporary local users, session revocation, filters, and strict authz',
  { skip: databaseUrl ? false : 'Requires explicitly isolated local PostgreSQL' },
  async () => {
    const db = getDbClient({ url: databaseUrl!, max: 10 });
    const database = { client: db } as DatabaseService;
    const auth = new AuthorizationService(database);
    const audit = new AuditService(database);
    const localProvider = new LocalIdentityProvider(database);
    const revokedUsers: string[] = [];
    const fakeSessions = {
      revokeAllUserSessions: async (userId: string) => {
        revokedUsers.push(userId);
      },
    } as unknown as SessionService;

    const service = new AdminAccountsService(database, audit, localProvider, fakeSessions);
    const controller = new AdminAccountsController(service, auth);

    const suffix = randomBytes(6).toString('hex');
    const createdUserIds: string[] = [];
    const eventId = generateId();
    const roleId = generateId();
    const platformRoleId = generateId();
    const unitId = generateId();
    const event2Id = generateId();
    const role2Id = generateId();
    const unit2Id = generateId();

    const adminUser: AuthenticatedUser = {
      id: generateId(),
      email: `admin-${suffix}@example.invalid`,
      displayName: `Platform Admin ${suffix}`,
      status: 'ACTIVE',
    };
    const regularUser: AuthenticatedUser = {
      id: generateId(),
      email: `viewer-${suffix}@example.invalid`,
      displayName: `Event Viewer ${suffix}`,
      status: 'ACTIVE',
    };
    const ldapOnlyUser: AuthenticatedUser = {
      id: generateId(),
      email: `ldap-${suffix}@example.invalid`,
      displayName: `LDAP User ${suffix}`,
      status: 'ACTIVE',
    };
    const previewUser: AuthenticatedUser = {
      id: generateId(),
      email: `preview-${suffix}@example.invalid`,
      displayName: `Preview Account ${suffix}`,
      status: 'ACTIVE',
    };
    createdUserIds.push(adminUser.id, regularUser.id, ldapOnlyUser.id, previewUser.id);

    try {
      await db.insert(users).values([adminUser, regularUser, ldapOnlyUser, previewUser]);
      await db.insert(previewTeamAccounts).values({
        userId: previewUser.id,
        enabled: true,
      });
      await db.insert(userIdentities).values({
        userId: ldapOnlyUser.id,
        providerType: 'LDAP',
        providerSubject: `uid=${suffix},dc=cylab,dc=local`,
      });

      await db.insert(events).values([
        {
          id: eventId,
          name: `Account Lifecycle Exercise ${suffix}`,
          slug: `acct-ex-${suffix}`,
          status: 'ACTIVE',
        },
        {
          id: event2Id,
          name: `Second Exercise ${suffix}`,
          slug: `acct-ex2-${suffix}`,
          status: 'ACTIVE',
        },
      ]);
      await db.insert(organizationalUnits).values([
        {
          id: unitId,
          eventId,
          name: 'Team Alpha',
          slug: `alpha-${suffix}`,
        },
        {
          id: unit2Id,
          eventId: event2Id,
          name: 'Team Bravo',
          slug: `bravo-${suffix}`,
        },
      ]);
      await db.insert(roles).values([
        {
          id: roleId,
          eventId,
          name: 'Operator',
          slug: `operator-${suffix}`,
        },
        {
          id: role2Id,
          eventId: event2Id,
          name: 'Analyst',
          slug: `analyst-${suffix}`,
        },
      ]);
      await db.insert(rolePermissions).values([
        {
          roleId,
          permissionKey: Permissions.EVENT_READ,
          scope: PermissionScopes.EVENT,
        },
        {
          roleId: role2Id,
          permissionKey: Permissions.EVENT_READ,
          scope: PermissionScopes.EVENT,
        },
      ]);

      await db.insert(roles).values({
        id: platformRoleId,
        eventId: null,
        name: `Platform Admin Role ${suffix}`,
        slug: `platform-admin-${suffix}`,
      });
      await db.insert(rolePermissions).values({
        roleId: platformRoleId,
        permissionKey: Permissions.PLATFORM_MANAGE,
        scope: PermissionScopes.PLATFORM,
      });
      await db.insert(roleAssignments).values({
        roleId: platformRoleId,
        userId: adminUser.id,
      });

      // 1. Authorization: non-platform-admin receives ForbiddenException on every endpoint
      await assert.rejects(
        () => controller.list({}, regularUser),
        ForbiddenException
      );
      await assert.rejects(
        () =>
          controller.create(
            {
              email: `denied-${suffix}@example.invalid`,
              displayName: 'Denied User',
              validityMode: 'PERMANENT',
            },
            regularUser
          ),
        ForbiddenException
      );

      // 2. Contract validation rejects invalid permanent/temporary combinations & mass-assignment
      // Omitting validityMode defaults safely to TEMPORARY (never silently PERMANENT).
      const defaultedTemp = CreateAdminLocalAccountSchema.safeParse({
        email: `default-temp-${suffix}@example.invalid`,
        displayName: 'Default Temp',
        validHours: 72,
      });
      assert.equal(defaultedTemp.success, true);
      if (defaultedTemp.success) {
        assert.equal(defaultedTemp.data.validityMode, 'TEMPORARY');
        assert.equal(defaultedTemp.data.validHours, 72);
      }
      assert.equal(
        CreateAdminLocalAccountSchema.safeParse({
          email: `default-missing-hours-${suffix}@example.invalid`,
          displayName: 'Default Missing Hours',
        }).success,
        false
      );
      assert.equal(
        CreateAdminLocalAccountSchema.safeParse({
          email: `bad-${suffix}@example.invalid`,
          displayName: 'Bad Permanent',
          validityMode: 'PERMANENT',
          validHours: 24,
        }).success,
        false
      );
      assert.equal(
        CreateAdminLocalAccountSchema.safeParse({
          email: `bad2-${suffix}@example.invalid`,
          displayName: 'Bad Temp',
          validityMode: 'TEMPORARY',
        }).success,
        false
      );
      assert.equal(
        CreateAdminLocalAccountSchema.safeParse({
          email: `bad3-${suffix}@example.invalid`,
          displayName: 'Bad Password',
          validityMode: 'PERMANENT',
          password: 'injected-password',
        }).success,
        false
      );

      // 3. Create PERMANENT local beta account with initial exercise enrollment
      const permCreated = await controller.create(
        {
          email: `BETA-PERM-${suffix}@example.invalid`,
          displayName: `Beta Permanent ${suffix}`,
          validityMode: 'PERMANENT',
          eventId,
          roleId,
          unitId,
        },
        adminUser
      );
      createdUserIds.push(permCreated.account.id);
      assert.equal(permCreated.account.email, `beta-perm-${suffix}@example.invalid`);
      assert.equal(permCreated.account.validity, 'PERMANENT');
      assert.equal(permCreated.account.expiresAt, null);
      assert.equal(permCreated.account.effectiveStatus, 'ACTIVE');
      assert.deepEqual(permCreated.account.sources, ['LOCAL']);
      assert.equal(permCreated.account.membershipCount, 1);

      // Verify actual authentication succeeds via LocalIdentityProvider
      const permLogin = await localProvider.authenticate({
        identifier: permCreated.account.email,
        secret: permCreated.password,
      });
      assert.equal(permLogin?.userId, permCreated.account.id);

      // Duplicate email rejected with 409
      await assert.rejects(
        () =>
          controller.create(
            {
              email: permCreated.account.email,
              displayName: 'Duplicate Email',
              validityMode: 'PERMANENT',
            },
            adminUser
          ),
        ConflictException
      );

      // 4. Create TEMPORARY local tester account & verify renaming leaves it TEMPORARY
      const tempCreated = await controller.create(
        {
          email: `beta-temp-${suffix}@example.invalid`,
          displayName: `Beta Temp ${suffix}`,
          validityMode: 'TEMPORARY',
          validHours: 48,
        },
        adminUser
      );
      createdUserIds.push(tempCreated.account.id);
      assert.equal(tempCreated.account.validity, 'TEMPORARY');
      assert.ok(tempCreated.account.expiresAt !== null);

      const renamedTemp = await controller.update(
        tempCreated.account.id,
        UpdateAdminAccountSchema.parse({ displayName: `Beta Temp Renamed ${suffix}` }),
        adminUser
      );
      assert.equal(renamedTemp.validity, 'TEMPORARY');
      assert.equal(renamedTemp.expiresAt, tempCreated.account.expiresAt);

      // Explicitly convert temporary -> permanent
      const promotedPerm = await controller.update(
        tempCreated.account.id,
        { validityMode: 'PERMANENT' },
        adminUser
      );
      assert.equal(promotedPerm.validity, 'PERMANENT');
      assert.equal(promotedPerm.expiresAt, null);

      // Convert permanent -> temporary
      const demotedTemp = await controller.update(
        tempCreated.account.id,
        { validityMode: 'TEMPORARY', validHours: 12 },
        adminUser
      );
      assert.equal(demotedTemp.validity, 'TEMPORARY');
      assert.ok(demotedTemp.expiresAt !== null);

      // 5. Disable account -> revokes sessions & blocks local authentication; reactivate -> restores login
      revokedUsers.length = 0;
      const disabled = await controller.update(
        permCreated.account.id,
        { status: 'DISABLED' },
        adminUser
      );
      assert.equal(disabled.status, 'DISABLED');
      assert.equal(disabled.effectiveStatus, 'DISABLED');
      assert.ok(revokedUsers.includes(permCreated.account.id));
      assert.equal(
        await localProvider.authenticate({
          identifier: permCreated.account.email,
          secret: permCreated.password,
        }),
        null
      );

      const reactivated = await controller.update(
        permCreated.account.id,
        { status: 'ACTIVE' },
        adminUser
      );
      assert.equal(reactivated.effectiveStatus, 'ACTIVE');

      // Self-disable blocked with 409
      await assert.rejects(
        () => controller.update(adminUser.id, { status: 'DISABLED' }, adminUser),
        ConflictException
      );

      // 6. Reset password -> rotates credentials & invalidates old password + revokes sessions
      revokedUsers.length = 0;
      const resetResult = await controller.resetPassword(permCreated.account.id, adminUser);
      assert.ok(revokedUsers.includes(permCreated.account.id));
      assert.notEqual(resetResult.password, permCreated.password);
      assert.equal(
        await localProvider.authenticate({
          identifier: permCreated.account.email,
          secret: permCreated.password,
        }),
        null
      );
      const newLogin = await localProvider.authenticate({
        identifier: permCreated.account.email,
        secret: resetResult.password,
      });
      assert.equal(newLogin?.userId, permCreated.account.id);

      // Password reset and validity change rejected on LDAP-only account
      await assert.rejects(
        () => controller.resetPassword(ldapOnlyUser.id, adminUser),
        ConflictException
      );
      await assert.rejects(
        () => controller.update(ldapOnlyUser.id, { validityMode: 'PERMANENT' }, adminUser),
        ConflictException
      );

      // 7. Assign existing account to two separate exercises + reject duplicate role+unit grant + verify detail isolation
      const assigned = await controller.assignMembership(
        tempCreated.account.id,
        AssignAdminAccountMembershipSchema.parse({ eventId, roleId, unitId }),
        adminUser
      );
      assert.equal(assigned.membershipCount, 1);
      await assert.rejects(
        () => controller.assignMembership(tempCreated.account.id, { eventId, roleId, unitId }, adminUser),
        ConflictException
      );

      const assignedSecond = await controller.assignMembership(
        tempCreated.account.id,
        AssignAdminAccountMembershipSchema.parse({ eventId: event2Id, roleId: role2Id, unitId: unit2Id }),
        adminUser
      );
      assert.equal(assignedSecond.membershipCount, 2);

      const detail = await controller.detail(tempCreated.account.id, adminUser);
      assert.equal(detail.id, tempCreated.account.id);
      assert.equal(detail.memberships.length, 2);
      const m1 = detail.memberships.find((m) => m.eventId === eventId);
      const m2 = detail.memberships.find((m) => m.eventId === event2Id);
      assert.ok(m1 && m2);
      assert.equal(m1.eventName, `Account Lifecycle Exercise ${suffix}`);
      assert.deepEqual(m1.units.map((u) => u.name), ['Team Alpha']);
      assert.equal(m1.roles[0]?.name, 'Operator');
      assert.equal(m1.roles[0]?.unitName, 'Team Alpha');
      assert.equal(m2.eventName, `Second Exercise ${suffix}`);
      assert.deepEqual(m2.units.map((u) => u.name), ['Team Bravo']);
      assert.equal(m2.roles[0]?.name, 'Analyst');
      assert.equal(m2.roles[0]?.unitName, 'Team Bravo');

      await assert.rejects(() => controller.detail(tempCreated.account.id, regularUser), ForbiddenException);
      await assert.rejects(() => controller.detail(previewUser.id, adminUser), NotFoundException);
      await assert.rejects(() => controller.detail(generateId(), adminUser), NotFoundException);

      // 8. List filtering & exclusion of preview accounts + no artificial cap
      const filteredLocal = await controller.list(
        AdminAccountListQuerySchema.parse({
          q: suffix,
          source: 'LOCAL',
          validity: 'PERMANENT',
          status: 'ACTIVE',
          page: 1,
          pageSize: 25,
        }),
        adminUser
      );
      assert.ok(filteredLocal.items.some((a) => a.id === permCreated.account.id));
      assert.ok(!filteredLocal.items.some((a) => a.id === tempCreated.account.id));
      assert.ok(!filteredLocal.items.some((a) => a.id === previewUser.id));

      const filteredLdap = await controller.list({ q: suffix, source: 'LDAP' }, adminUser);
      assert.equal(filteredLdap.items.length, 1);
      assert.equal(filteredLdap.items[0]?.id, ldapOnlyUser.id);
      assert.ok(
        await controller
          .list({ q: `preview-${suffix}` }, adminUser)
          .then((res) => res.items.length === 0)
      );

      // Bad query param check
      assert.equal(AdminAccountListQuerySchema.safeParse({ page: 0 }).success, false);
      assert.equal(UpdateAdminAccountSchema.safeParse({}).success, false);
      await assert.rejects(() => controller.revokeSessions(previewUser.id, adminUser), NotFoundException);

      // 9. Pagination clamp after disabling the last active account on page 2
      const extraTemp = await controller.create(
        {
          email: `beta-page-${suffix}@example.invalid`,
          displayName: `Beta Page ${suffix}`,
          validHours: 24,
        },
        adminUser
      );
      createdUserIds.push(extraTemp.account.id);
      assert.equal(extraTemp.account.validity, 'TEMPORARY');

      const pageTwoBefore = await controller.list(
        AdminAccountListQuerySchema.parse({
          q: `beta-`,
          status: 'ACTIVE',
          page: 2,
          pageSize: 2,
        }),
        adminUser
      );
      const scopedActiveBefore = await controller.list(
        AdminAccountListQuerySchema.parse({
          q: suffix,
          status: 'ACTIVE',
          source: 'LOCAL',
          page: 2,
          pageSize: 2,
        }),
        adminUser
      );
      assert.ok(pageTwoBefore.total >= 3);
      assert.equal(scopedActiveBefore.page, 2);
      assert.equal(scopedActiveBefore.total, 3);
      assert.equal(scopedActiveBefore.items.length, 1);

      await controller.update(scopedActiveBefore.items[0]!.id, { status: 'DISABLED' }, adminUser);

      const clampedAfter = await controller.list(
        AdminAccountListQuerySchema.parse({
          q: suffix,
          status: 'ACTIVE',
          source: 'LOCAL',
          page: 2,
          pageSize: 2,
        }),
        adminUser
      );
      assert.equal(clampedAfter.total, 2);
      assert.equal(clampedAfter.page, 1);
      assert.equal(clampedAfter.items.length, 2);

      // 10. Last active permanent platform admin protection (self & via temporary second admin)
      // Note: sole-permanent-admin guard is verified in a dedicated disposable database
      // test below so shared test database rows are never mutated.
    } finally {
      await db.delete(events).where(inArray(events.id, [eventId, event2Id])).catch(() => undefined);
      await db.delete(roles).where(eq(roles.id, platformRoleId)).catch(() => undefined);
      await db.delete(users).where(inArray(users.id, createdUserIds)).catch(() => undefined);
      await closeDatabaseConnection();
    }
  }
);

test(
  'last permanent platform admin guard enforces sole-admin block and allows transition when a second permanent admin exists',
  { skip: databaseUrl ? false : 'Requires explicitly isolated local PostgreSQL' },
  async () => {
    const suffix = randomBytes(6).toString('hex');
    const isolatedDbName = `cyris_last_admin_${suffix}`;
    const isolatedUrlObj = new URL(databaseUrl!);
    isolatedUrlObj.pathname = `/${isolatedDbName}`;
    const isolatedUrl = isolatedUrlObj.toString();
    const migrationsFolder = resolve(
      dirname(fileURLToPath(import.meta.url)),
      '../../../../packages/db/migrations'
    );

    let createdDb = false;
    try {
      const adminDb = getDbClient({ url: databaseUrl!, max: 2 });
      await adminDb.execute(sql.raw(`CREATE DATABASE "${isolatedDbName}"`));
      createdDb = true;
      await closeDatabaseConnection();

      const isoDb = getDbClient({ url: isolatedUrl, max: 6 });
      await migrate(isoDb, { migrationsFolder });

      const database = { client: isoDb } as DatabaseService;
      const auth = new AuthorizationService(database);
      const audit = new AuditService(database);
      const localProvider = new LocalIdentityProvider(database);
      const fakeSessions = {
        revokeAllUserSessions: async () => undefined,
      } as unknown as SessionService;
      const service = new AdminAccountsService(database, audit, localProvider, fakeSessions);
      const controller = new AdminAccountsController(service, auth);

      const platformRoleId = generateId();
      const adminUser: AuthenticatedUser = {
        id: generateId(),
        email: `sole-admin-${suffix}@example.invalid`,
        displayName: `Sole Admin ${suffix}`,
        status: 'ACTIVE',
      };
      const regularUser: AuthenticatedUser = {
        id: generateId(),
        email: `regular-${suffix}@example.invalid`,
        displayName: `Regular User ${suffix}`,
        status: 'ACTIVE',
      };

      await isoDb.insert(users).values([adminUser, regularUser]);
      await isoDb.insert(userIdentities).values({
        userId: adminUser.id,
        providerType: 'LOCAL',
        providerSubject: adminUser.email,
        passwordHash: await localProvider.hashPassword(`synthetic-local-guard-${suffix}`),
      });
      await isoDb.insert(roles).values({
        id: platformRoleId,
        eventId: null,
        name: `Platform Admin Role ${suffix}`,
        slug: `platform-admin-${suffix}`,
      });
      await isoDb.insert(rolePermissions).values({
        roleId: platformRoleId,
        permissionKey: Permissions.PLATFORM_MANAGE,
        scope: PermissionScopes.PLATFORM,
      });
      await isoDb.insert(roleAssignments).values({
        roleId: platformRoleId,
        userId: adminUser.id,
      });

      const tempAdmin = await controller.create(
        {
          email: `temp-admin-${suffix}@example.invalid`,
          displayName: `Temp Admin ${suffix}`,
          validityMode: 'TEMPORARY',
          validHours: 24,
        },
        adminUser
      );
      await isoDb.insert(roleAssignments).values({
        roleId: platformRoleId,
        userId: tempAdmin.account.id,
      });
      const tempAdminActor: AuthenticatedUser = {
        id: tempAdmin.account.id,
        email: tempAdmin.account.email,
        displayName: tempAdmin.account.displayName,
        status: 'ACTIVE',
      };

      // Sole active permanent platform admin cannot be downgraded or disabled (even with a temporary admin present)
      await assert.rejects(
        () => controller.update(adminUser.id, { validityMode: 'TEMPORARY', validHours: 24 }, adminUser),
        ConflictException
      );
      await assert.rejects(
        () => controller.update(adminUser.id, { validityMode: 'TEMPORARY', validHours: 24 }, tempAdminActor),
        ConflictException
      );
      await assert.rejects(
        () => controller.update(adminUser.id, { status: 'DISABLED' }, tempAdminActor),
        ConflictException
      );
      // Temp admin can adjust its own lifetime while the permanent admin remains active
      const adjustedTempAdmin = await controller.update(
        tempAdmin.account.id,
        { validityMode: 'TEMPORARY', validHours: 12 },
        tempAdminActor
      );
      assert.equal(adjustedTempAdmin.validity, 'TEMPORARY');
      // Non-admin actor is always rejected
      await assert.rejects(
        () => controller.update(adminUser.id, { status: 'DISABLED' }, regularUser),
        ForbiddenException
      );

      // Adding a second active permanent platform admin unlocks converting the first admin to TEMPORARY
      const secondPerm = await controller.create(
        {
          email: `perm-admin-2-${suffix}@example.invalid`,
          displayName: `Second Perm Admin ${suffix}`,
          validityMode: 'PERMANENT',
        },
        adminUser
      );
      await isoDb.insert(roleAssignments).values({
        roleId: platformRoleId,
        userId: secondPerm.account.id,
      });
      const secondPermActor: AuthenticatedUser = {
        id: secondPerm.account.id,
        email: secondPerm.account.email,
        displayName: secondPerm.account.displayName,
        status: 'ACTIVE',
      };

      const demotedFirst = await controller.update(
        adminUser.id,
        { validityMode: 'TEMPORARY', validHours: 48 },
        secondPermActor
      );
      assert.equal(demotedFirst.validity, 'TEMPORARY');

      // Now secondPerm is the sole active permanent admin -> cannot be disabled or made temporary
      await assert.rejects(
        () => controller.update(secondPerm.account.id, { status: 'DISABLED' }, adminUser),
        ConflictException
      );
      await assert.rejects(
        () => controller.update(secondPerm.account.id, { validityMode: 'TEMPORARY', validHours: 24 }, secondPermActor),
        ConflictException
      );

      // Restoring adminUser to PERMANENT allows disabling secondPerm
      const restoredFirst = await controller.update(
        adminUser.id,
        { validityMode: 'PERMANENT' },
        secondPermActor
      );
      assert.equal(restoredFirst.validity, 'PERMANENT');
      const disabledSecond = await controller.update(
        secondPerm.account.id,
        { status: 'DISABLED' },
        adminUser
      );
      assert.equal(disabledSecond.status, 'DISABLED');
      assert.equal(disabledSecond.effectiveStatus, 'DISABLED');
    } finally {
      await closeDatabaseConnection().catch(() => undefined);
      if (createdDb) {
        const cleanupDb = getDbClient({ url: databaseUrl!, max: 2 });
        await cleanupDb.execute(sql.raw(`DROP DATABASE IF EXISTS "${isolatedDbName}" WITH (FORCE)`)).catch(() => undefined);
        await closeDatabaseConnection().catch(() => undefined);
      }
    }
  }
);

const redisUrl = process.env.CYRIS_TEST_REDIS_URL;

test(
  'admin accounts session revocation, disable, and password reset invalidate live Redis sessions with audit trail',
  {
    skip:
      databaseUrl && redisUrl
        ? false
        : 'Requires isolated local PostgreSQL and CYRIS_TEST_REDIS_URL',
  },
  async () => {
    const db = getDbClient({ url: databaseUrl!, max: 6 });
    const redis = new Redis(redisUrl!, { maxRetriesPerRequest: 1 });
    const database = { client: db } as DatabaseService;
    const queueService = { client: redis, interactiveClient: redis } as unknown as QueueService;
    const sessions = new SessionService(queueService, database);
    const audit = new AuditService(database);
    const localProvider = new LocalIdentityProvider(database);
    const service = new AdminAccountsService(database, audit, localProvider, sessions);

    const suffix = randomBytes(6).toString('hex');
    const adminId = generateId();
    const platformRoleId = generateId();
    const createdUserIds: string[] = [adminId];

    try {
      await db.insert(users).values({
        id: adminId,
        email: `redis-admin-${suffix}@example.invalid`,
        displayName: `Redis Admin ${suffix}`,
        status: 'ACTIVE',
      });
      await db.insert(roles).values({
        id: platformRoleId,
        eventId: null,
        name: `Redis Admin Role ${suffix}`,
        slug: `redis-admin-${suffix}`,
      });
      await db.insert(rolePermissions).values({
        roleId: platformRoleId,
        permissionKey: Permissions.PLATFORM_MANAGE,
        scope: PermissionScopes.PLATFORM,
      });
      await db.insert(roleAssignments).values({
        roleId: platformRoleId,
        userId: adminId,
      });

      const redisEventId = generateId();
      const redisUnitId = generateId();
      const redisRoleId = generateId();
      await db.insert(events).values({
        id: redisEventId,
        name: `Redis Lifecycle Exercise ${suffix}`,
        slug: `redis-ex-${suffix}`,
        status: 'ACTIVE',
      });
      await db.insert(organizationalUnits).values({
        id: redisUnitId,
        eventId: redisEventId,
        name: 'Team Redis',
        slug: `team-redis-${suffix}`,
      });
      await db.insert(roles).values({
        id: redisRoleId,
        eventId: redisEventId,
        name: 'Responder',
        slug: `responder-${suffix}`,
      });
      await db.insert(rolePermissions).values({
        roleId: redisRoleId,
        permissionKey: Permissions.EVENT_READ,
        scope: PermissionScopes.EVENT,
      });

      const created = await service.createLocal(
        CreateAdminLocalAccountSchema.parse({
          email: `redis-user-${suffix}@example.invalid`,
          displayName: `Redis User ${suffix}`,
          validHours: 72,
          eventId: redisEventId,
          unitId: redisUnitId,
          roleId: redisRoleId,
        }),
        adminId
      );
      createdUserIds.push(created.account.id);
      assert.equal(created.account.validity, 'TEMPORARY');
      assert.equal(created.account.membershipCount, 1);

      const initialAuth = await localProvider.authenticate({
        identifier: created.account.email,
        secret: created.password,
      });
      assert.equal(initialAuth?.userId, created.account.id);

      // Explicit revoke-sessions invalidates live Redis session
      const session1 = await sessions.createSession(created.account.id);
      assert.ok(await sessions.validateSession(session1));
      await service.revokeSessions(created.account.id, adminId);
      assert.equal(await sessions.validateSession(session1), null);

      // Disable invalidates live Redis session and blocks local authentication
      const session2 = await sessions.createSession(created.account.id);
      assert.ok(await sessions.validateSession(session2));
      await service.updateAccount(created.account.id, { status: 'DISABLED' }, adminId);
      assert.equal(await sessions.validateSession(session2), null);
      assert.equal(
        await localProvider.authenticate({
          identifier: created.account.email,
          secret: created.password,
        }),
        null
      );

      // Reactivate restores access; reset password invalidates session, rejects old secret, accepts new secret
      await service.updateAccount(created.account.id, { status: 'ACTIVE' }, adminId);
      const session3 = await sessions.createSession(created.account.id);
      assert.ok(await sessions.validateSession(session3));
      const reset = await service.resetPassword(created.account.id, adminId);
      assert.equal(await sessions.validateSession(session3), null);
      assert.equal(
        await localProvider.authenticate({
          identifier: created.account.email,
          secret: created.password,
        }),
        null
      );
      const newAuth = await localProvider.authenticate({
        identifier: created.account.email,
        secret: reset.password,
      });
      assert.equal(newAuth?.userId, created.account.id);

      const userAudits = await db
        .select({ action: auditEvents.action })
        .from(auditEvents)
        .where(eq(auditEvents.resourceId, created.account.id));
      const actions = new Set(userAudits.map((row) => row.action));
      assert.ok(actions.has('auth.local_account.created'));
      assert.ok(actions.has('auth.account.sessions_revoked'));
      assert.ok(actions.has('auth.account.disabled'));
      assert.ok(actions.has('auth.account.activated'));
      assert.ok(actions.has('auth.local_account.password_reset'));

      await db.delete(events).where(eq(events.id, redisEventId)).catch(() => undefined);
    } finally {
      await db.delete(roles).where(eq(roles.id, platformRoleId)).catch(() => undefined);
      await db.delete(users).where(inArray(users.id, createdUserIds)).catch(() => undefined);
      await redis.quit().catch(() => undefined);
      await closeDatabaseConnection();
    }
  }
);
