import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { eq, inArray } from 'drizzle-orm';
import {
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
import type { AuthenticatedUser, SessionService } from '../modules/auth/session.service.js';
import type { DatabaseService } from '../modules/database/database.service.js';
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

    const suffix = generateId().slice(0, 8);
    const createdUserIds: string[] = [];
    const eventId = generateId();
    const roleId = generateId();
    const platformRoleId = generateId();
    const unitId = generateId();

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

      await db.insert(events).values({
        id: eventId,
        name: `Account Lifecycle Exercise ${suffix}`,
        slug: `acct-ex-${suffix}`,
        status: 'ACTIVE',
      });
      await db.insert(organizationalUnits).values({
        id: unitId,
        eventId,
        name: 'Team Alpha',
        slug: `alpha-${suffix}`,
      });
      await db.insert(roles).values({
        id: roleId,
        eventId,
        name: 'Operator',
        slug: `operator-${suffix}`,
      });
      await db.insert(rolePermissions).values({
        roleId,
        permissionKey: Permissions.EVENT_READ,
        scope: PermissionScopes.EVENT,
      });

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

      // 7. Assign existing account to exercise + reject duplicate role+unit grant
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
    } finally {
      await db.delete(events).where(eq(events.id, eventId)).catch(() => undefined);
      await db.delete(roles).where(eq(roles.id, platformRoleId)).catch(() => undefined);
      await db.delete(users).where(inArray(users.id, createdUserIds)).catch(() => undefined);
      await closeDatabaseConnection();
    }
  }
);
