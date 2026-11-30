import 'reflect-metadata';
import assert from 'node:assert/strict';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
  getDbClient,
  closeDatabaseConnection,
  events,
  users,
  eventMemberships,
  roles,
  roleAssignments,
  rolePermissions,
  resources,
  resourceAccessControl,
  persons,
  organisations,
  locations,
  vehicles,
  devices,
  weapons,
  licences,
} from '@cyris/db';
import { generateId, Permissions } from '@cyris/shared';
import { DEFAULT_REGISTRY_PAGE_LIMIT, MAX_REGISTRY_PAGE_LIMIT } from '@cyris/contracts';
import { DatabaseService } from '../database/database.service.js';
import { AuthorizationService } from '../authorization/authorization.service.js';
import {
  ResourceAccessService,
  beginResourceAccessRequest,
} from '../resources/resource-access.service.js';
import { RegistryService } from './registry.service.js';
import { RegistryController } from './registry.controller.js';
import { LicencesService, LicencesController } from './licences.js';
import type { AuthenticatedUser } from '../auth/session.service.js';
import {
  requireVerifiedIsolatedDatabase,
  skipWithoutVerifiedDatabase,
} from '../../regression/isolated-postgres-harness.js';

function createMockReply() {
  const headers = new Map<string, string>();
  return {
    headers,
    header(name: string, value: string) {
      headers.set(name, value);
      return this;
    },
  };
}

skipWithoutVerifiedDatabase(
  'bounded registry pagination: 1500 persons, deterministic paging, zero leak, 403/400 enforcement, legacy clients, and all 7 types',
  async () => {
    const db = getDbClient({ url: requireVerifiedIsolatedDatabase()! });
    const rollback = new Error('ROLLBACK_BOUNDED_REGISTRY_PAGINATION');

    try {
      await db.transaction(async (tx) => {
        const database = { client: tx } as unknown as DatabaseService;
        const auth = new AuthorizationService(database);
        const access = new ResourceAccessService(database, auth);
        const registryService = new RegistryService(
          database,
          {} as never,
          access,
          {} as never,
          {} as never,
          {} as never,
          {} as never,
          {} as never,
          auth
        );
        const registryController = new RegistryController(
          registryService,
          auth,
          database,
          access
        );
        const licencesService = new LicencesService(
          database,
          auth,
          access,
          {} as never,
          {} as never,
          {} as never,
          {} as never
        );
        const licencesController = new LicencesController(licencesService);

        const eventA = generateId();
        const eventB = generateId();
        await tx.insert(events).values([
          { id: eventA, name: 'Pagination Event A', slug: `pg-a-${eventA.slice(0, 8)}` },
          { id: eventB, name: 'Pagination Event B', slug: `pg-b-${eventB.slice(0, 8)}` },
        ]);

        // Principals:
        // 1. readerA: active member of eventA with EVENT-scoped REGISTRY_READ
        // 2. ownOnlyA: active member of eventA with OWN-scoped REGISTRY_READ only
        // 3. noPermA: active member of eventA WITHOUT REGISTRY_READ
        // 4. foreignB: active member of eventB WITH EVENT-scoped REGISTRY_READ in eventB (not eventA)
        // 5. inactiveA: SUSPENDED user with membership in eventA
        const readerA: AuthenticatedUser = {
          id: generateId(),
          displayName: 'Event A Reader',
          email: `reader-a-${generateId()}@example.test`,
          status: 'ACTIVE',
        };
        const ownOnlyA: AuthenticatedUser = {
          id: generateId(),
          displayName: 'Event A Own Reader',
          email: `own-a-${generateId()}@example.test`,
          status: 'ACTIVE',
        };
        const noPermA: AuthenticatedUser = {
          id: generateId(),
          displayName: 'Event A No Registry Perm',
          email: `noperm-a-${generateId()}@example.test`,
          status: 'ACTIVE',
        };
        const foreignB: AuthenticatedUser = {
          id: generateId(),
          displayName: 'Foreign Event B Reader',
          email: `foreign-b-${generateId()}@example.test`,
          status: 'ACTIVE',
        };
        const inactiveA: AuthenticatedUser = {
          id: generateId(),
          displayName: 'Inactive Reader',
          email: `inactive-a-${generateId()}@example.test`,
          status: 'SUSPENDED',
        };

        await tx.insert(users).values([readerA, ownOnlyA, noPermA, foreignB, inactiveA]);

        const memReaderA = generateId();
        const memOwnA = generateId();
        const memNoPermA = generateId();
        const memForeignB = generateId();
        const memInactiveA = generateId();
        await tx.insert(eventMemberships).values([
          { id: memReaderA, eventId: eventA, userId: readerA.id, status: 'ACTIVE' },
          { id: memOwnA, eventId: eventA, userId: ownOnlyA.id, status: 'ACTIVE' },
          { id: memNoPermA, eventId: eventA, userId: noPermA.id, status: 'ACTIVE' },
          { id: memForeignB, eventId: eventB, userId: foreignB.id, status: 'ACTIVE' },
          { id: memInactiveA, eventId: eventA, userId: inactiveA.id, status: 'ACTIVE' },
        ]);

        const roleReaderA = generateId();
        const roleOwnA = generateId();
        const roleNoPermA = generateId();
        const roleReaderB = generateId();
        await tx.insert(roles).values([
          { id: roleReaderA, eventId: eventA, name: 'Registry Reader A', slug: `rr-a-${roleReaderA.slice(0, 8)}` },
          { id: roleOwnA, eventId: eventA, name: 'Registry Own A', slug: `ro-a-${roleOwnA.slice(0, 8)}` },
          { id: roleNoPermA, eventId: eventA, name: 'Event Viewer Only', slug: `ev-a-${roleNoPermA.slice(0, 8)}` },
          { id: roleReaderB, eventId: eventB, name: 'Registry Reader B', slug: `rr-b-${roleReaderB.slice(0, 8)}` },
        ]);

        await tx.insert(rolePermissions).values([
          { roleId: roleReaderA, permissionKey: Permissions.REGISTRY_READ, scope: 'EVENT' },
          { roleId: roleReaderA, permissionKey: Permissions.EVENT_READ, scope: 'EVENT' },
          { roleId: roleOwnA, permissionKey: Permissions.REGISTRY_READ, scope: 'OWN' },
          { roleId: roleNoPermA, permissionKey: Permissions.EVENT_READ, scope: 'EVENT' },
          { roleId: roleReaderB, permissionKey: Permissions.REGISTRY_READ, scope: 'EVENT' },
          { roleId: roleReaderB, permissionKey: Permissions.EVENT_READ, scope: 'EVENT' },
        ]);

        await tx.insert(roleAssignments).values([
          { roleId: roleReaderA, membershipId: memReaderA },
          { roleId: roleOwnA, membershipId: memOwnA },
          { roleId: roleNoPermA, membershipId: memNoPermA },
          { roleId: roleReaderB, membershipId: memForeignB },
          { roleId: roleReaderA, membershipId: memInactiveA },
        ]);

        // Seed 1,500 persons in eventA (1,200 EVENT + 300 RESTRICTED), plus 20 SCENARIO, plus 50 foreign in eventB.
        // Give the newest 10 visible persons an identical createdAt timestamp to verify strict deterministic ID tie-breaking.
        const baseTime = Date.now() - 10_000_000;
        const sharedTieTime = new Date(baseTime + 2_000_000);
        const visiblePersonIds = new Set<string>();
        const restrictedPersonIds: string[] = [];
        const scenarioPersonIds = new Set<string>();
        const foreignPersonIds = new Set<string>();
        const ownOnlyOwnedIds = new Set<string>();
        const tieBreakerIds: string[] = [];

        const resourceBatch: Array<typeof resources.$inferInsert> = [];
        const personBatch: Array<typeof persons.$inferInsert> = [];

        for (let i = 0; i < 1500; i++) {
          const id = generateId();
          const isVisible = i < 1200;
          const visibility = isVisible ? 'EVENT' : 'RESTRICTED';
          const isTieRecord = i >= 1190 && i < 1200;
          const createdAt = isTieRecord ? sharedTieTime : new Date(baseTime + i * 1000);
          const ownerUserId = i < 3 ? ownOnlyA.id : null;
          if (ownerUserId) ownOnlyOwnedIds.add(id);
          if (isVisible) visiblePersonIds.add(id);
          else restrictedPersonIds.push(id);
          if (isTieRecord) tieBreakerIds.push(id);

          resourceBatch.push({
            id,
            eventId: eventA,
            resourceType: 'person',
            visibility,
            ownerUserId,
            createdAt,
            updatedAt: createdAt,
          });
          personBatch.push({
            id,
            identifier: `PER-T${String(i + 1).padStart(6, '0')}`,
            displayName: isVisible
              ? i === 42
                ? 'Literal %_ Wildcard Person'
                : `Person Seed ${String(i + 1).padStart(4, '0')} Novak`
              : `Restricted Secret Person ${String(i + 1).padStart(4, '0')}`,
            givenName: `Given${i + 1}`,
            familyName: `Novak${i + 1}`,
            dateOfBirth: '1986-05-14',
            nationality: 'CZ',
            emails: [{ value: `p${i + 1}@exercise.test`, label: 'Primary', primary: true }],
            phones: [{ value: `+420700${String(i).padStart(6, '0')}`, label: 'Mobile', primary: true }],
            description: `Operational dossier entry #${i + 1} for bounded pagination verification.`,
            status: 'ACTIVE',
            provenance: i % 3 === 0 ? 'SYNTHETIC' : 'MANUAL',
            aliases: [`Alias-${i + 1}`],
            createdAt,
            updatedAt: createdAt,
          });
        }

        for (let i = 0; i < 20; i++) {
          const id = generateId();
          scenarioPersonIds.add(id);
          resourceBatch.push({
            id,
            eventId: eventA,
            resourceType: 'person',
            visibility: 'SCENARIO',
          });
          personBatch.push({
            id,
            identifier: `PER-SC${String(i + 1).padStart(5, '0')}`,
            displayName: `Scenario Confidential ${i + 1}`,
            status: 'ACTIVE',
            provenance: 'SYNTHETIC',
            aliases: [],
          });
        }

        for (let i = 0; i < 50; i++) {
          const id = generateId();
          foreignPersonIds.add(id);
          resourceBatch.push({
            id,
            eventId: eventB,
            resourceType: 'person',
            visibility: 'EVENT',
          });
          personBatch.push({
            id,
            identifier: `PER-FN${String(i + 1).padStart(5, '0')}`,
            displayName: `Foreign Event Person ${i + 1}`,
            status: 'ACTIVE',
            provenance: 'MANUAL',
            aliases: [],
          });
        }

        for (let i = 0; i < resourceBatch.length; i += 250) {
          await tx.insert(resources).values(resourceBatch.slice(i, i + 250));
          await tx.insert(persons).values(personBatch.slice(i, i + 250));
        }

        const freshUser = (u: AuthenticatedUser): AuthenticatedUser => {
          const copy = { ...u };
          beginResourceAccessRequest(copy);
          return copy;
        };

        // 1. Legacy client (no limit/offset) receives bounded page 1 with explicit pagination metadata & headers
        const reply = createMockReply();
        const legacyPage = await registryController.listPersons(
          eventA,
          {},
          freshUser(readerA),
          reply as never
        );
        assert.equal(legacyPage.items.length, DEFAULT_REGISTRY_PAGE_LIMIT);
        assert.equal(legacyPage.limit, DEFAULT_REGISTRY_PAGE_LIMIT);
        assert.equal(legacyPage.offset, 0);
        assert.equal(legacyPage.total, 1200);
        assert.equal(legacyPage.hasMore, true);
        assert.equal(legacyPage.nextOffset, DEFAULT_REGISTRY_PAGE_LIMIT);
        assert.equal(reply.headers.get('X-Total-Count'), '1200');
        assert.equal(reply.headers.get('X-Page-Limit'), String(DEFAULT_REGISTRY_PAGE_LIMIT));
        assert.equal(reply.headers.get('X-Page-Offset'), '0');
        assert.equal(reply.headers.get('X-Has-More'), 'true');

        // Payload budget: 50 items should be bounded well under 60 KB (vs ~891 KB unbounded)
        const pageBytes = Buffer.byteLength(JSON.stringify(legacyPage), 'utf8');
        assert.ok(
          pageBytes < 60_000,
          `Expected bounded page payload < 60 KB, got ${pageBytes} bytes`
        );

        // Verify deterministic ID tie-breaking on identical createdAt timestamps
        const expectedTopTieIds = [...tieBreakerIds].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
        assert.deepEqual(
          legacyPage.items.slice(0, expectedTopTieIds.length).map((p) => p.id),
          expectedTopTieIds
        );

        // 2. Full page traversal across all 1,200 authorized persons (limit=200 => 6 pages)
        const seenIds = new Set<string>();
        let cursorOffset = 0;
        let pagesVisited = 0;
        while (true) {
          const page = await registryController.listPersons(
            eventA,
            { limit: String(MAX_REGISTRY_PAGE_LIMIT), offset: String(cursorOffset) },
            freshUser(readerA)
          );
          pagesVisited++;
          assert.equal(page.total, 1200);
          assert.equal(page.limit, MAX_REGISTRY_PAGE_LIMIT);
          assert.equal(page.offset, cursorOffset);
          for (const item of page.items) {
            assert.equal(seenIds.has(item.id), false, `Duplicate person ID across pages: ${item.id}`);
            assert.equal(visiblePersonIds.has(item.id), true, `Unauthorized person leaked: ${item.id}`);
            assert.equal(scenarioPersonIds.has(item.id), false);
            assert.equal(foreignPersonIds.has(item.id), false);
            seenIds.add(item.id);
          }
          if (pagesVisited < 6) {
            assert.equal(page.hasMore, true);
            assert.equal(page.nextOffset, cursorOffset + MAX_REGISTRY_PAGE_LIMIT);
            cursorOffset = page.nextOffset!;
          } else {
            assert.equal(page.hasMore, false);
            assert.equal(page.nextOffset, null);
            break;
          }
        }
        assert.equal(pagesVisited, 6);
        assert.equal(seenIds.size, 1200);

        // 3. Offset beyond authorized total returns clean empty page without leaking hidden counts
        for (const beyondOffset of ['1200', '1500', '5000']) {
          const emptyPage = await registryController.listPersons(
            eventA,
            { limit: '50', offset: beyondOffset },
            freshUser(readerA)
          );
          assert.deepEqual(emptyPage.items, []);
          assert.equal(emptyPage.total, 1200);
          assert.equal(emptyPage.hasMore, false);
          assert.equal(emptyPage.nextOffset, null);
        }

        // 4. Search zero-leak: searching for RESTRICTED, SCENARIO, or foreign names returns total=0
        for (const hiddenQuery of ['Restricted Secret Person', 'Scenario Confidential', 'Foreign Event Person']) {
          const res = await registryController.listPersons(
            eventA,
            { q: hiddenQuery, limit: '50', offset: '0' },
            freshUser(readerA)
          );
          assert.deepEqual(res.items, []);
          assert.equal(res.total, 0);
          assert.equal(res.hasMore, false);
          assert.equal(res.nextOffset, null);
        }

        // Literal SQL wildcard search (%_) matches only the literal record
        const literalSearch = await registryController.listPersons(
          eventA,
          { q: '%_', limit: '50', offset: '0' },
          freshUser(readerA)
        );
        assert.equal(literalSearch.total, 1);
        assert.equal(literalSearch.items[0]?.displayName, 'Literal %_ Wildcard Person');

        // Explicit ACL grant on 2 restricted persons increases authorized total accurately to 1,202
        const grantedRestricted = restrictedPersonIds.slice(0, 2);
        await tx.insert(resourceAccessControl).values(
          grantedRestricted.map((resourceId) => ({
            id: generateId(),
            resourceId,
            principalType: 'USER',
            principalId: readerA.id,
          }))
        );
        const afterGrantPage = await registryController.listPersons(
          eventA,
          { q: 'Restricted Secret Person', limit: '50', offset: '0' },
          freshUser(readerA)
        );
        assert.equal(afterGrantPage.total, 2);
        assert.deepEqual(
          afterGrantPage.items.map((p) => p.id).sort(),
          [...grantedRestricted].sort()
        );

        // 5. OWN-scoped reader sees ONLY their 3 owned persons (no leak of other 1,197 EVENT rows)
        const ownPage = await registryController.listPersons(
          eventA,
          { limit: '50', offset: '0' },
          freshUser(ownOnlyA)
        );
        assert.equal(ownPage.total, 3);
        assert.equal(ownPage.hasMore, false);
        assert.deepEqual(
          ownPage.items.map((p) => p.id).sort(),
          Array.from(ownOnlyOwnedIds).sort()
        );

        // 6. Unauthorized, foreign-event, and inactive users get HTTP 403 on ALL pages & queries
        for (const deniedUser of [noPermA, foreignB, inactiveA]) {
          for (const q of [
            {},
            { limit: '50', offset: '0' },
            { limit: '50', offset: '1200' },
            { q: 'Person Seed', limit: '10', offset: '0' },
          ]) {
            await assert.rejects(
              registryController.listPersons(eventA, q, freshUser(deniedUser)),
              ForbiddenException
            );
          }
          await assert.rejects(
            licencesController.list(eventA, { limit: '10', offset: '0' }, freshUser(deniedUser)),
            ForbiddenException
          );
        }

        // Foreign user CAN still page their own authorized eventB (50 persons) cleanly
        const eventBPage = await registryController.listPersons(
          eventB,
          { limit: '25', offset: '0' },
          freshUser(foreignB)
        );
        assert.equal(eventBPage.total, 50);
        assert.equal(eventBPage.items.length, 25);
        assert.equal(eventBPage.hasMore, true);
        assert.equal(eventBPage.nextOffset, 25);

        // 7. Invalid pagination inputs are rejected with HTTP 400
        for (const invalidQuery of [
          { limit: '0' },
          { limit: '-5' },
          { limit: '201' },
          { limit: '9999' },
          { limit: 'abc' },
          { limit: '12.5' },
          { offset: '-1' },
          { offset: 'abc' },
          { provenance: 'INVALID' },
        ]) {
          await assert.rejects(
            registryController.listPersons(eventA, invalidQuery, freshUser(readerA)),
            BadRequestException
          );
          await assert.rejects(
            licencesController.list(eventA, invalidQuery, freshUser(readerA)),
            BadRequestException
          );
        }

        // 8. Verify search + provenance + bounded pagination + zero-leak across ALL remaining 6 entity types
        const seed3Visible1Hidden = async (
          resourceType: 'organisation' | 'location' | 'vehicle' | 'device' | 'weapon' | 'licence'
        ) => {
          const ids = [generateId(), generateId(), generateId(), generateId(), generateId()];
          const t0 = Date.now() - 500_000;
          await tx.insert(resources).values([
            { id: ids[0], eventId: eventA, resourceType, visibility: 'EVENT', createdAt: new Date(t0 + 1000) },
            { id: ids[1], eventId: eventA, resourceType, visibility: 'EVENT', createdAt: new Date(t0 + 2000) },
            { id: ids[2], eventId: eventA, resourceType, visibility: 'EVENT', createdAt: new Date(t0 + 3000) },
            { id: ids[3], eventId: eventA, resourceType, visibility: 'RESTRICTED', createdAt: new Date(t0 + 4000) },
            { id: ids[4], eventId: eventB, resourceType, visibility: 'EVENT', createdAt: new Date(t0 + 5000) },
          ]);
          return { ids, t0 };
        };

        // Organisations
        const orgSeed = await seed3Visible1Hidden('organisation');
        await tx.insert(organisations).values([
          { id: orgSeed.ids[0], identifier: 'ORG-T000001', name: 'Alpha Grid Corp', provenance: 'MANUAL', createdAt: new Date(orgSeed.t0 + 1000) },
          { id: orgSeed.ids[1], identifier: 'ORG-T000002', name: 'Beta Grid Corp', provenance: 'SYNTHETIC', createdAt: new Date(orgSeed.t0 + 2000) },
          { id: orgSeed.ids[2], identifier: 'ORG-T000003', name: 'Gamma Logistics', provenance: 'MANUAL', createdAt: new Date(orgSeed.t0 + 3000) },
          { id: orgSeed.ids[3], identifier: 'ORG-T000004', name: 'Hidden Grid Secret', provenance: 'MANUAL', createdAt: new Date(orgSeed.t0 + 4000) },
          { id: orgSeed.ids[4], identifier: 'ORG-T000005', name: 'Foreign Grid Corp', provenance: 'MANUAL', createdAt: new Date(orgSeed.t0 + 5000) },
        ]);
        const orgP1 = await registryController.listOrganisations(eventA, { limit: '2', offset: '0' }, freshUser(readerA));
        assert.equal(orgP1.total, 3);
        assert.equal(orgP1.items.length, 2);
        assert.equal(orgP1.hasMore, true);
        assert.equal(orgP1.nextOffset, 2);
        const orgSearch = await registryController.listOrganisations(eventA, { q: 'Grid', provenance: 'SYNTHETIC', limit: '10', offset: '0' }, freshUser(readerA));
        assert.equal(orgSearch.total, 1);
        assert.equal(orgSearch.items[0]?.id, orgSeed.ids[1]);

        // Locations
        const locSeed = await seed3Visible1Hidden('location');
        await tx.insert(locations).values([
          { id: locSeed.ids[0], identifier: 'LOC-T000001', name: 'Central Depot', city: 'Prague', provenance: 'MANUAL', createdAt: new Date(locSeed.t0 + 1000) },
          { id: locSeed.ids[1], identifier: 'LOC-T000002', name: 'North Sub-Station', city: 'Brno', provenance: 'SYNTHETIC', createdAt: new Date(locSeed.t0 + 2000) },
          { id: locSeed.ids[2], identifier: 'LOC-T000003', name: 'East Clinic', city: 'Prague', provenance: 'MANUAL', createdAt: new Date(locSeed.t0 + 3000) },
          { id: locSeed.ids[3], identifier: 'LOC-T000004', name: 'Restricted Bunker', city: 'Prague', provenance: 'MANUAL', createdAt: new Date(locSeed.t0 + 4000) },
          { id: locSeed.ids[4], identifier: 'LOC-T000005', name: 'Foreign Depot', city: 'Prague', provenance: 'MANUAL', createdAt: new Date(locSeed.t0 + 5000) },
        ]);
        const locP1 = await registryController.listLocations(eventA, { limit: '2', offset: '0' }, freshUser(readerA));
        assert.equal(locP1.total, 3);
        assert.equal(locP1.hasMore, true);
        const locSearch = await registryController.listLocations(eventA, { q: 'Prague', limit: '10', offset: '0' }, freshUser(readerA));
        assert.equal(locSearch.total, 2);

        // Vehicles
        const vehSeed = await seed3Visible1Hidden('vehicle');
        await tx.insert(vehicles).values([
          { id: vehSeed.ids[0], identifier: 'VEH-T000001', label: 'Skoda Octavia', registrationPlate: '1AA-1001', provenance: 'MANUAL', createdAt: new Date(vehSeed.t0 + 1000) },
          { id: vehSeed.ids[1], identifier: 'VEH-T000002', label: 'VW Transporter', registrationPlate: '2BB-2002', provenance: 'SYNTHETIC', createdAt: new Date(vehSeed.t0 + 2000) },
          { id: vehSeed.ids[2], identifier: 'VEH-T000003', label: 'Ford Transit', registrationPlate: '3CC-3003', provenance: 'MANUAL', createdAt: new Date(vehSeed.t0 + 3000) },
          { id: vehSeed.ids[3], identifier: 'VEH-T000004', label: 'Restricted Van', registrationPlate: '9ZZ-9999', provenance: 'MANUAL', createdAt: new Date(vehSeed.t0 + 4000) },
          { id: vehSeed.ids[4], identifier: 'VEH-T000005', label: 'Foreign Truck', registrationPlate: '8YY-8888', provenance: 'MANUAL', createdAt: new Date(vehSeed.t0 + 5000) },
        ]);
        const vehP1 = await registryController.listVehicles(eventA, { limit: '2', offset: '0' }, freshUser(readerA));
        assert.equal(vehP1.total, 3);
        const vehSearch = await registryController.listVehicles(eventA, { q: '2BB-2002', limit: '10', offset: '0' }, freshUser(readerA));
        assert.equal(vehSearch.total, 1);
        assert.equal(vehSearch.items[0]?.id, vehSeed.ids[1]);

        // Devices
        const devSeed = await seed3Visible1Hidden('device');
        await tx.insert(devices).values([
          { id: devSeed.ids[0], identifier: 'DEV-T000001', label: 'Ops Laptop', deviceType: 'LAPTOP', hostname: 'ops-01.local', provenance: 'MANUAL', createdAt: new Date(devSeed.t0 + 1000) },
          { id: devSeed.ids[1], identifier: 'DEV-T000002', label: 'Core Router', deviceType: 'ROUTER', hostname: 'core-gw.local', provenance: 'SYNTHETIC', createdAt: new Date(devSeed.t0 + 2000) },
          { id: devSeed.ids[2], identifier: 'DEV-T000003', label: 'Field Phone', deviceType: 'PHONE', hostname: 'field-03.local', provenance: 'MANUAL', createdAt: new Date(devSeed.t0 + 3000) },
          { id: devSeed.ids[3], identifier: 'DEV-T000004', label: 'Restricted HSM', deviceType: 'SERVER', hostname: 'hsm-secret.local', provenance: 'MANUAL', createdAt: new Date(devSeed.t0 + 4000) },
          { id: devSeed.ids[4], identifier: 'DEV-T000005', label: 'Foreign Server', deviceType: 'SERVER', hostname: 'foreign-01.local', provenance: 'MANUAL', createdAt: new Date(devSeed.t0 + 5000) },
        ]);
        const devP1 = await registryController.listDevices(eventA, { limit: '2', offset: '0' }, freshUser(readerA));
        assert.equal(devP1.total, 3);
        const devSearch = await registryController.listDevices(eventA, { q: 'core-gw', limit: '10', offset: '0' }, freshUser(readerA));
        assert.equal(devSearch.total, 1);
        assert.equal(devSearch.items[0]?.id, devSeed.ids[1]);

        // Weapons
        const wpnSeed = await seed3Visible1Hidden('weapon');
        await tx.insert(weapons).values([
          { id: wpnSeed.ids[0], identifier: 'WPN-T000001', category: 'PISTOL', manufacturer: 'CZ', model: 'P-10C', provenance: 'MANUAL', createdAt: new Date(wpnSeed.t0 + 1000) },
          { id: wpnSeed.ids[1], identifier: 'WPN-T000002', category: 'RIFLE', manufacturer: 'CZ', model: 'BREN 2', provenance: 'SYNTHETIC', createdAt: new Date(wpnSeed.t0 + 2000) },
          { id: wpnSeed.ids[2], identifier: 'WPN-T000003', category: 'SHOTGUN', manufacturer: 'Mossberg', model: '590', provenance: 'MANUAL', createdAt: new Date(wpnSeed.t0 + 3000) },
          { id: wpnSeed.ids[3], identifier: 'WPN-T000004', category: 'RESTRICTED_ARM', manufacturer: 'Secret', model: 'X1', provenance: 'MANUAL', createdAt: new Date(wpnSeed.t0 + 4000) },
          { id: wpnSeed.ids[4], identifier: 'WPN-T000005', category: 'PISTOL', manufacturer: 'Foreign', model: 'F1', provenance: 'MANUAL', createdAt: new Date(wpnSeed.t0 + 5000) },
        ]);
        const wpnP1 = await registryController.listWeapons(eventA, { limit: '2', offset: '0' }, freshUser(readerA));
        assert.equal(wpnP1.total, 3);
        const wpnSearch = await registryController.listWeapons(eventA, { q: 'BREN', limit: '10', offset: '0' }, freshUser(readerA));
        assert.equal(wpnSearch.total, 1);
        assert.equal(wpnSearch.items[0]?.id, wpnSeed.ids[1]);

        // Licences
        const licSeed = await seed3Visible1Hidden('licence');
        await tx.insert(licences).values([
          { id: licSeed.ids[0], identifier: 'LIC-T000001', title: 'Driving Permit B', category: 'DRIVING', licenceNumber: 'DRV-101', validFrom: '2025-01-01', status: 'ISSUED', provenance: 'MANUAL', createdAt: new Date(licSeed.t0 + 1000) },
          { id: licSeed.ids[1], identifier: 'LIC-T000002', title: 'Firearms Permit E', category: 'FIREARMS', licenceNumber: 'FIR-202', validFrom: '2025-01-01', status: 'ISSUED', provenance: 'SYNTHETIC', createdAt: new Date(licSeed.t0 + 2000) },
          { id: licSeed.ids[2], identifier: 'LIC-T000003', title: 'Security Clearance', category: 'SECURITY', licenceNumber: 'SEC-303', validFrom: '2025-01-01', status: 'ISSUED', provenance: 'MANUAL', createdAt: new Date(licSeed.t0 + 3000) },
          { id: licSeed.ids[3], identifier: 'LIC-T000004', title: 'Restricted Permit', category: 'SECURITY', licenceNumber: 'SEC-999', validFrom: '2025-01-01', status: 'ISSUED', provenance: 'MANUAL', createdAt: new Date(licSeed.t0 + 4000) },
          { id: licSeed.ids[4], identifier: 'LIC-T000005', title: 'Foreign Permit', category: 'DRIVING', licenceNumber: 'FOR-888', validFrom: '2025-01-01', status: 'ISSUED', provenance: 'MANUAL', createdAt: new Date(licSeed.t0 + 5000) },
        ]);
        const licReply = createMockReply();
        const licP1 = await licencesController.list(eventA, { limit: '2', offset: '0' }, freshUser(readerA), licReply as never);
        assert.equal(licP1.total, 3);
        assert.equal(licP1.items.length, 2);
        assert.equal(licP1.hasMore, true);
        assert.equal(licP1.nextOffset, 2);
        assert.equal(licReply.headers.get('X-Total-Count'), '3');
        const licP2 = await licencesController.list(eventA, { limit: '2', offset: '2' }, freshUser(readerA));
        assert.equal(licP2.items.length, 1);
        assert.equal(licP2.hasMore, false);
        assert.equal(licP2.nextOffset, null);
        const licSearch = await licencesController.list(eventA, { q: 'FIR-202', limit: '10', offset: '0' }, freshUser(readerA));
        assert.equal(licSearch.total, 1);
        assert.equal(licSearch.items[0]?.id, licSeed.ids[1]);

        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    } finally {
      await closeDatabaseConnection();
    }
  }
);
