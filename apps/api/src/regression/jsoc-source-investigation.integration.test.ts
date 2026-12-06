import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { eq, inArray } from 'drizzle-orm';
import { ForbiddenException } from '@nestjs/common';
import {
  closeDatabaseConnection, eventMemberships, events, getDbClient, jsocSyntheticLogs,
  membershipUnitAssignments, organizationalUnits, roleAssignments, rolePermissions, roles, unitCapabilities, users,
} from '@cyris/db';
import { GenerateJsocLogsSchema, JsocLogQuerySchema } from '@cyris/contracts';
import { generateId, Permissions } from '@cyris/shared';
import { AuditService } from '../modules/audit/audit.service.js';
import { AuthorizationService } from '../modules/authorization/authorization.service.js';
import type { AuthenticatedUser } from '../modules/auth/session.service.js';
import type { DatabaseService } from '../modules/database/database.service.js';
import { JsocService } from '../modules/jsoc/jsoc.service.js';
import { requireVerifiedIsolatedDatabase } from './isolated-postgres-harness.js';

const databaseUrl = requireVerifiedIsolatedDatabase();
const exactSource = 'tabletop-dns-007';
const query = JsocLogQuerySchema.parse;

test('JSOC pivots accept only a source record UUID and bounded category, severity and page filters', () => {
  const valid = { sourceRecordId: generateId(), category: 'DNS', severity: 'LOW' };
  assert.equal(query(valid).limit, 25);
  for (const invalid of [{ sourceRecordId: exactSource }, { category: 'UNRECOGNIZED' }, { severity: 'UNRECOGNIZED' }, { page: 0 }, { limit: 101 }]) {
    assert.equal(JsocLogQuerySchema.safeParse({ ...valid, ...invalid }).success, false);
  }
});

test('JSOC same-source results stay within the authorized event and preserve filtered pagination', {
  skip: databaseUrl ? false : 'Requires an explicitly isolated local CYRIS_TEST_DATABASE_URL',
}, async () => {
  const db = getDbClient({ url: databaseUrl!, max: 6 });
  const database = { client: db } as DatabaseService;
  const service = new JsocService(database, new AuthorizationService(database), new AuditService(database));
  const eventA = generateId(), eventB = generateId();
  const subject = (name: string): AuthenticatedUser => ({
    id: generateId(), status: 'ACTIVE', email: name.toLowerCase().replaceAll(' ', '-') + '-' + generateId() + '@example.invalid', displayName: name,
  });
  const manager = subject('JSOC EXCON');
  const technical = subject('JSOC reader');
  const forensicsOnly = subject('Ordinary reader');
  const technicalOnly = subject('Technical unit member');
  const fixtureUsers = [manager, technical, forensicsOnly, technicalOnly];
  async function addMember(user: AuthenticatedUser, eventId: string, unitId?: string, permissionKey?: string) {
    const membershipId = generateId();
    await db.insert(eventMemberships).values({ id: membershipId, eventId, userId: user.id });
    if (unitId) await db.insert(membershipUnitAssignments).values({ membershipId, unitId });
    if (permissionKey) {
      const roleId = generateId();
      await db.insert(roles).values({ id: roleId, eventId, name: roleId, slug: roleId });
      await db.insert(rolePermissions).values({ roleId, permissionKey, scope: 'EVENT' });
      await db.insert(roleAssignments).values({ roleId, membershipId });
    }
  }

  try {
    await db.insert(events).values([
      { id: eventA, slug: eventA, name: 'Tabletop event A', status: 'ACTIVE' },
      { id: eventB, slug: eventB, name: 'Tabletop event B', status: 'ACTIVE' },
    ]);
    await db.insert(users).values(fixtureUsers);
    const unitA = generateId(), unitB = generateId();
    await db.insert(organizationalUnits).values([
      { id: unitA, eventId: eventA, name: 'Technical unit A', slug: unitA },
      { id: unitB, eventId: eventB, name: 'Technical unit B', slug: unitB },
    ]);
    await db.insert(unitCapabilities).values([{ unitId: unitA, capabilityKey: 'technical_operations' },
      { unitId: unitB, capabilityKey: 'technical_operations' }]);
    await addMember(manager, eventA, undefined, Permissions.SCENARIO_MANAGE);
    await addMember(technical, eventA, unitA, Permissions.FORENSICS_READ);
    await addMember(technical, eventB, unitB, Permissions.FORENSICS_READ);
    await addMember(forensicsOnly, eventA, undefined, Permissions.FORENSICS_READ);
    await addMember(technicalOnly, eventA, unitA);

    const observedAt = new Date('2026-01-01T10:00:00.000Z');
    const row = (message: string, fields: Partial<typeof jsocSyntheticLogs.$inferInsert> = {}) => ({
      id: generateId(), eventId: eventA, observedAt, category: 'DNS', severity: 'LOW', source: exactSource,
      sourceAddress: '192.0.2.15', destinationAddress: '198.51.100.8', scenario: 'Tabletop fixture', message, ...fields,
    });
    const anchor = row('Tabletop routine DNS observation 1');
    const second = row('Tabletop routine DNS observation 2');
    const third = row('Tabletop routine DNS observation 3');
    const otherType = row('Tabletop routine application check', { category: 'APPLICATION', severity: 'INFO' });
    const prefix = row('Tabletop unrelated source', { source: exactSource + '-backup' });
    const uppercase = row('Tabletop distinct source label', { source: exactSource.toUpperCase() });
    const foreign = row('Tabletop observation in event B', { eventId: eventB });
    await db.insert(jsocSyntheticLogs).values([anchor, second, third, otherType, prefix, uppercase, foreign]);

    const itemIds = [anchor, second, third].map(item => item.id).sort().reverse();
    const filtered = { sourceRecordId: anchor.id, category: 'DNS', severity: 'LOW', search: 'routine DNS', limit: 2 };
    const pageOne = await service.list(eventA, technical, query(filtered));
    const pageTwo = await service.list(eventA, technical, query({ ...filtered, page: 2 }));
    assert.equal(pageOne.total, 3);
    assert.equal(pageTwo.total, 3);
    assert.deepEqual(pageOne.items.map(item => item.id), itemIds.slice(0, 2));
    assert.deepEqual(pageTwo.items.map(item => item.id), itemIds.slice(2));
    assert.ok([...pageOne.items, ...pageTwo.items].every(item => item.eventId === eventA && item.source === exactSource));
    assert.equal(pageOne.simulation, true);
    assert.equal(pageOne.canGenerate, false);
    assert.equal((await service.list(eventA, manager, query({ sourceRecordId: anchor.id }))).canGenerate, true);
    assert.equal((await service.list(eventA, technical, query({ sourceRecordId: anchor.id }))).total, 4);
    assert.deepEqual((await service.list(eventA, technical, query({ sourceRecordId: anchor.id, category: 'APPLICATION' })))
      .items.map(item => item.id), [otherType.id]);
    assert.equal((await service.list(eventB, technical, query({ sourceRecordId: foreign.id }))).total, 1);
    const empty = await service.list(eventA, technical, query({ sourceRecordId: generateId() }));
    assert.deepEqual(await service.list(eventA, technical, query({ sourceRecordId: foreign.id })), empty);
    assert.deepEqual(empty.items, []);
    assert.equal(empty.total, 0);

    await assert.rejects(service.list(eventA, forensicsOnly, query(filtered)), ForbiddenException);
    await assert.rejects(service.list(eventA, technicalOnly, query(filtered)), ForbiddenException);
    await assert.rejects(service.list(eventB, manager, query({})), ForbiddenException);
    await assert.rejects(service.generate(eventA, technical, GenerateJsocLogsSchema.parse({
      count: 10, seed: 1, scenario: 'Tabletop sample', category: 'DNS',
    })), ForbiddenException);
    await db.update(eventMemberships).set({ status: 'INACTIVE' }).where(eq(eventMemberships.userId, technical.id));
    await assert.rejects(service.list(eventA, technical, query(filtered)), ForbiddenException);
  } finally {
    await db.delete(events).where(inArray(events.id, [eventA, eventB]));
    await db.delete(users).where(inArray(users.id, fixtureUsers.map(user => user.id)));
    await closeDatabaseConnection();
  }
});
