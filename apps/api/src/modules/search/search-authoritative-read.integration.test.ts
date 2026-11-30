import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eq, inArray } from 'drizzle-orm';
import {
  getDbClient,
  closeDatabaseConnection,
  users,
  roles,
  rolePermissions,
  roleAssignments,
  events,
  organizationalUnits,
  resources,
  persons,
  evidence,
  devices,
  labAnalyses,
  labAnalysisEvidence,
  forensicAnalyses,
  forensicAnalysisDevices,
} from '@cyris/db';
import { generateId, Permissions, PermissionScopes } from '@cyris/shared';
import { requireVerifiedIsolatedDatabase } from '../../regression/isolated-postgres-harness.js';
import type { DatabaseService } from '../database/database.service.js';
import type { ConfigService } from '../config/config.service.js';
import type { AuthenticatedUser } from '../auth/session.service.js';
import { SearchAuthzService } from './search-authz.service.js';
import { SearchService } from './search.service.js';

const testDbUrl = requireVerifiedIsolatedDatabase();

function makeHit(
  resourceType: string,
  canonicalId: string,
  eventId: string,
  title: string,
  visibility = 'EVENT',
  unitIds: string[] = [],
  requiredPermission = ({
    person: Permissions.REGISTRY_READ, lab_analysis: Permissions.LAB_READ,
    forensic_analysis: Permissions.FORENSICS_READ, event: Permissions.EVENT_READ,
    unit: Permissions.UNIT_READ, role: Permissions.ROLE_READ,
  } as Record<string, string>)[resourceType]
) {
  return {
    document: {
      id: `${resourceType}:${canonicalId}`,
      canonicalId,
      resourceType,
      eventId,
      title,
      subtitle: '',
      route: `/events/${eventId}/${resourceType}/${canonicalId}`,
      status: 'ACTIVE',
      tags: [],
      visibility,
      unitIds,
      requiredPermission,
    },
    highlights: [],
  };
}

test(
  'SearchService and SearchAuthzService enforce authoritative PostgreSQL visibility and existence on returned Typesense hits',
  { skip: !testDbUrl },
  async () => {
    const db = getDbClient({ url: testDbUrl! });
    const eventId = generateId();
    const otherEventId = generateId();
    const adminUserId = generateId();
    const adminRoleId = generateId();
    const unitId = generateId();
    const eventRoleId = generateId();

    const visiblePersonId = generateId();
    const restrictedPersonId = generateId();
    const movedPersonId = generateId();
    const otherUnitId = generateId();
    const scenarioPersonId = generateId();
    const deletedPersonId = generateId();
    const restrictedEvidenceId = generateId();
    const labAnalysisId = generateId();
    const restrictedDeviceId = generateId();
    const forensicAnalysisId = generateId();

    try {
      await db.insert(users).values({
        id: adminUserId,
        email: `search-guard-${adminUserId}@test.invalid`,
        displayName: 'Search Guard Admin',
        status: 'ACTIVE',
      });
      await db.insert(roles).values({
        id: adminRoleId,
        name: `Platform Admin ${adminRoleId.slice(0, 6)}`,
        slug: `plat-admin-${adminRoleId.slice(0, 8)}`,
      });
      await db.insert(rolePermissions).values({
        id: generateId(),
        roleId: adminRoleId,
        permissionKey: Permissions.PLATFORM_MANAGE,
        scope: PermissionScopes.PLATFORM,
      });
      await db.insert(roleAssignments).values({
        id: generateId(),
        roleId: adminRoleId,
        userId: adminUserId,
      });

      await db.insert(events).values([
        { id: eventId, slug: `sg-evt-${eventId.slice(0, 8)}`, name: 'Search Guard Event', status: 'ACTIVE' },
        { id: otherEventId, slug: `sg-oth-${otherEventId.slice(0, 8)}`, name: 'Other Event', status: 'ACTIVE' },
      ]);
      await db.insert(organizationalUnits).values({
        id: unitId,
        eventId,
        name: 'Alpha Unit',
        slug: `alpha-${unitId.slice(0, 8)}`,
        kind: 'TEAM',
      });
      await db.insert(organizationalUnits).values({id:otherUnitId,eventId,name:'Other Unit',slug:`other-${otherUnitId.slice(0,8)}`,kind:'TEAM'});
      await db.insert(roles).values({
        id: eventRoleId,
        eventId,
        name: 'Exercise Analyst',
        slug: `analyst-${eventRoleId.slice(0, 8)}`,
      });

      await db.insert(resources).values([
        { id: visiblePersonId, eventId, resourceType: 'person', visibility: 'EVENT', ownerUserId: adminUserId },
        { id: restrictedPersonId, eventId, resourceType: 'person', visibility: 'RESTRICTED', ownerUserId: adminUserId },
        { id: movedPersonId, eventId, resourceType:'person', visibility:'UNIT', owningUnitId:otherUnitId, ownerUserId:adminUserId },
        { id: scenarioPersonId, eventId, resourceType: 'person', visibility: 'SCENARIO', ownerUserId: adminUserId },
        { id: restrictedEvidenceId, eventId, resourceType: 'evidence', visibility: 'RESTRICTED', ownerUserId: adminUserId },
        { id: labAnalysisId, eventId, resourceType: 'lab_analysis', visibility: 'EVENT', ownerUserId: adminUserId },
        { id: restrictedDeviceId, eventId, resourceType: 'device', visibility: 'RESTRICTED', ownerUserId: adminUserId },
        { id: forensicAnalysisId, eventId, resourceType: 'forensic_analysis', visibility: 'EVENT', ownerUserId: adminUserId },
      ]);

      await db.insert(persons).values([
        { id: visiblePersonId, displayName: 'Visible Person', status: 'ACTIVE' },
        { id: restrictedPersonId, displayName: 'Restricted Person', status: 'ACTIVE' },
        { id: movedPersonId, displayName:'Moved Person', status:'ACTIVE' },
        { id: scenarioPersonId, displayName: 'Scenario Person', status: 'ACTIVE' },
      ]);
      await db.insert(evidence).values({
        id: restrictedEvidenceId,
        evidenceNumber: 'EV-GUARD-1',
        title: 'Restricted Sample',
        evidenceType: 'BIOLOGICAL',
        status: 'COLLECTED',
        currentHolderType: 'USER',
        currentHolderId: adminUserId,
      });
      await db.insert(labAnalyses).values({
        id: labAnalysisId,
        analysisNumber: 'LAB-GUARD-1',
        analysisType: 'TOXICOLOGY',
        status: 'COMPLETED',
        requestedByUserId: adminUserId,
      });
      await db.insert(labAnalysisEvidence).values({
        analysisId: labAnalysisId,
        evidenceId: restrictedEvidenceId,
      });
      await db.insert(devices).values({
        id: restrictedDeviceId,
        label: 'Restricted Phone',
        deviceType: 'PHONE',
        status: 'ACTIVE',
      });
      await db.insert(forensicAnalyses).values({
        id: forensicAnalysisId,
        eventId,
        analysisNumber: 'FOR-GUARD-1',
        analysisType: 'MOBILE_EXTRACTION',
        status: 'COMPLETED',
        requestedByUserId: adminUserId,
      });
      await db.insert(forensicAnalysisDevices).values({
        analysisId: forensicAnalysisId,
        deviceId: restrictedDeviceId,
      });

      const databaseService = { client: db } as unknown as DatabaseService;
      const configService = {
        values: {
          TYPESENSE_HOST: '127.0.0.1',
          TYPESENSE_PORT: 8108,
          TYPESENSE_API_KEY: 'unused-mock-key',
        },
      } as unknown as ConfigService;
      const searchAuthzService = new SearchAuthzService(databaseService);
      const searchService = new SearchService(configService, searchAuthzService);

      // Stub Typesense client to simulate transiently resurrected / stale hits sitting in Typesense.
      const staleTypesenseHits = [
        makeHit('person', visiblePersonId, eventId, 'Visible Person'),
        makeHit('person', restrictedPersonId, eventId, 'Resurrected Restricted Person'),
        makeHit('person', movedPersonId, eventId, 'Stale event-wide person'),
        makeHit('person', movedPersonId, eventId, 'Stale former unit person','UNIT',[unitId]),
        makeHit('person', movedPersonId, eventId, 'Current unit person','UNIT',[otherUnitId]),
        makeHit('person', scenarioPersonId, eventId, 'Resurrected Scenario Person'),
        makeHit('person', deletedPersonId, eventId, 'Deleted Ghost Person'),
        makeHit('person', visiblePersonId, otherEventId, 'Cross-Event Drifted Person'),
        makeHit('lab_analysis', labAnalysisId, eventId, 'Lab Linked To Restricted Evidence'),
        makeHit('forensic_analysis', forensicAnalysisId, eventId, 'Forensic Linked To Restricted Device'),
        makeHit('event', eventId, eventId, 'Search Guard Event'),
        makeHit('unit', unitId, eventId, 'Alpha Unit', 'UNIT', [unitId]),
        makeHit('unit', unitId, eventId, 'Stale event-wide unit'),
        makeHit('unit', unitId, eventId, 'Stale foreign unit grant', 'UNIT', [otherUnitId]),
        makeHit('person', visiblePersonId, eventId, 'Stale permission', 'EVENT', [], Permissions.EVENT_READ),
        makeHit('role', eventRoleId, eventId, 'Stale platform role', 'PLATFORM'),
        makeHit('role', eventRoleId, eventId, 'Exercise Analyst'),
        makeHit('unit', generateId(), eventId, 'Deleted Ghost Unit'),
      ];

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (searchService as any).client = {
        collections: () => ({
          documents: () => ({
            search: async () => ({
              found: staleTypesenseHits.length,
              hits: staleTypesenseHits,
            }),
          }),
        }),
      };

      const adminUser = {
        id: adminUserId,
        email: `search-guard-${adminUserId}@test.invalid`,
        displayName: 'Search Guard Admin',
        status: 'ACTIVE',
      } as AuthenticatedUser;

      const response = await searchService.search({ q: 'guard', page: 1, limit: 20 }, adminUser);

      assert.deepEqual(
        response.results.map((r) => `${r.type}:${r.canonicalId}`),
        [
          `person:${visiblePersonId}`,
          `person:${movedPersonId}`,
          `event:${eventId}`,
          `unit:${unitId}`,
          `role:${eventRoleId}`,
        ],
        'Only currently authoritative, non-restricted, non-deleted hits may be returned'
      );
      assert.equal(
        response.total,
        5,
        'Total must count only verified hits on this page'
      );

      assert.equal(response.results.find(r=>r.canonicalId===movedPersonId)?.title,'Current unit person');

      // Also verify when ONLY a resurrected RESTRICTED hit is returned, total becomes 0.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (searchService as any).client = {
        collections: () => ({
          documents: () => ({
            search: async () => ({
              found: 1,
              hits: [makeHit('person', restrictedPersonId, eventId, 'Resurrected Restricted Person')],
            }),
          }),
        }),
      };

      const restrictedOnly = await searchService.search({ q: 'restricted', page: 1, limit: 10 }, adminUser);
      assert.deepEqual(restrictedOnly.results, []);
      assert.equal(restrictedOnly.total, 0);
    } finally {
      await db.delete(events).where(inArray(events.id, [eventId, otherEventId])).catch(() => undefined);
      await db.delete(roles).where(eq(roles.id, adminRoleId)).catch(() => undefined);
      await db.delete(users).where(eq(users.id, adminUserId)).catch(() => undefined);
      await closeDatabaseConnection();
    }
  }
);

// This regression does not require PostgreSQL or Typesense: the DB decision is
// stubbed so CI always checks the response boundary, even without an isolated DB.
test('search never exposes index-wide counts from unverified pages', async () => {
  const eventId = generateId();
  const visibleId = generateId();
  const hiddenId = generateId();
  const config = {
    values: {
      TYPESENSE_HOST: '127.0.0.1',
      TYPESENSE_PORT: 8108,
      TYPESENSE_API_KEY: 'unused-mock-key',
    },
  } as unknown as ConfigService;
  const authz = {
    buildTypesenseFilter: async () => 'visibility:=EVENT',
    filterAuthorizedHits: async <T extends { canonicalId: string }>(hits: readonly T[]) =>
      hits.filter(hit => hit.canonicalId === visibleId),
  } as unknown as SearchAuthzService;
  const service = new SearchService(config, authz);
  const user = { id: generateId(), status: 'ACTIVE' } as AuthenticatedUser;
  const visibleHit = makeHit('person', visibleId, eventId, 'Visible');
  const staleHit = makeHit('person', hiddenId, eventId, 'Hidden');
  const cases = [
    { page: 1, hits: [visibleHit], expected: 1 },
    { page: 2, hits: [staleHit], expected: 0 },
    { page: 3, hits: [], expected: 0 },
    { page: 4, hits: [visibleHit, staleHit], expected: 1 },
  ];
  for (const scenario of cases) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (service as any).client = {
      collections: () => ({
        documents: () => ({
          search: async () => ({
            get found(): number {
              throw new Error('Unverified index-wide count must not be read');
            },
            hits: scenario.hits,
          }),
        }),
      }),
    };
    const response = await service.search({ q: 'test', page: scenario.page, limit: 2 }, user);
    assert.equal(response.page, scenario.page);
    assert.equal(response.total, scenario.expected);
    assert.equal(response.results.length, scenario.expected);
    assert.ok(response.results.every(item => item.canonicalId === visibleId));
  }
});
