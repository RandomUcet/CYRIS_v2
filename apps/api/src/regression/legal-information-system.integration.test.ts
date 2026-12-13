import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { eq } from 'drizzle-orm';
import {
  getDbClient,
  closeDatabaseConnection,
  events,
  users,
  eventMemberships,
  roles,
  rolePermissions,
  roleAssignments,
  resources,
  cases,
  courtCases,
  legalCorpusSnapshots,
  legalCorpusProvisions,
  legalCorpusSyncState,
  legalResearchNotes,
  auditEvents,
} from '@cyris/db';
import { generateId, Permissions } from '@cyris/shared';
import { AuthorizationService } from '../modules/authorization/authorization.service.js';
import { AuditService } from '../modules/audit/audit.service.js';
import { ResourceAccessService } from '../modules/resources/resource-access.service.js';
import { LegalLibraryService, computeLegalTextDiff } from '../modules/court/legal-library.service.js';
import { inspectRelationalRetention } from '../scripts/retention-relational-plan.js';
import {
  requireVerifiedIsolatedDatabase,
  skipWithoutVerifiedDatabase,
} from './isolated-postgres-harness.js';

skipWithoutVerifiedDatabase(
  'Phase 2.1 Legal Information System: catalog, version diff, verified citations, notes & case attachment',
  async () => {
    const db = getDbClient({ url: requireVerifiedIsolatedDatabase()! });
    const eventId = generateId();
    const otherEventId = generateId();
    const prosecutorId = generateId();
    const investigatorId = generateId();
    const readerOnlyId = generateId();
    const outsiderId = generateId();
    const prosecutorRoleId = generateId();
    const investigatorRoleId = generateId();
    const readerRoleId = generateId();
    const prosecutorMemberId = generateId();
    const investigatorMemberId = generateId();
    const readerMemberId = generateId();
    const courtCaseId = generateId();
    const foreignCourtCaseId = generateId();
    const invCaseId = generateId();

    const prosecutor = { id: prosecutorId, status: 'ACTIVE', email: 'pros@test.invalid', displayName: 'Prosecutor' } as any;
    const investigator = { id: investigatorId, status: 'ACTIVE', email: 'inv@test.invalid', displayName: 'Investigator' } as any;
    const readerOnly = { id: readerOnlyId, status: 'ACTIVE', email: 'reader@test.invalid', displayName: 'Reader Only' } as any;
    const outsider = { id: outsiderId, status: 'ACTIVE', email: 'out@test.invalid', displayName: 'Outsider' } as any;

    let draftPayload: string | null = null;
    const gateway = {
      getStatus: async () => ({ configured: true, enabled: true }),
      execute: async () => ({
        text: draftPayload!,
        runId: generateId(),
        model: 'fixture-spark',
        durationMs: 42,
      }),
    };

    try {
      await db.insert(users).values([
        { id: prosecutorId, email: `${prosecutorId}@example.test`, displayName: 'Prosecutor', status: 'ACTIVE' },
        { id: investigatorId, email: `${investigatorId}@example.test`, displayName: 'Investigator', status: 'ACTIVE' },
        { id: readerOnlyId, email: `${readerOnlyId}@example.test`, displayName: 'Reader Only', status: 'ACTIVE' },
        { id: outsiderId, email: `${outsiderId}@example.test`, displayName: 'Outsider', status: 'ACTIVE' },
      ]);
      await db.insert(events).values([
        { id: eventId, slug: eventId, name: 'Legal Info Test Event', status: 'ACTIVE' },
        { id: otherEventId, slug: otherEventId, name: 'Foreign Event', status: 'ACTIVE' },
      ]);
      await db.insert(eventMemberships).values([
        { id: prosecutorMemberId, eventId, userId: prosecutorId, status: 'ACTIVE' },
        { id: investigatorMemberId, eventId, userId: investigatorId, status: 'ACTIVE' },
        { id: readerMemberId, eventId, userId: readerOnlyId, status: 'ACTIVE' },
        { eventId: otherEventId, userId: outsiderId, status: 'ACTIVE' },
      ]);
      await db.insert(roles).values([
        { id: prosecutorRoleId, eventId, name: 'Prosecutor', slug: 'lis-prosecutor' },
        { id: investigatorRoleId, eventId, name: 'Investigator', slug: 'lis-investigator' },
        { id: readerRoleId, eventId, name: 'Court Reader', slug: 'lis-reader' },
      ]);
      await db.insert(rolePermissions).values([
        { roleId: prosecutorRoleId, permissionKey: Permissions.COURT_READ, scope: 'EVENT' },
        { roleId: prosecutorRoleId, permissionKey: Permissions.COURT_FILING_CREATE, scope: 'EVENT' },
        { roleId: investigatorRoleId, permissionKey: Permissions.CASE_READ, scope: 'EVENT' },
        { roleId: investigatorRoleId, permissionKey: Permissions.CASE_UPDATE, scope: 'OWN' },
        { roleId: readerRoleId, permissionKey: Permissions.COURT_READ, scope: 'EVENT' },
      ]);
      await db.insert(roleAssignments).values([
        { roleId: prosecutorRoleId, membershipId: prosecutorMemberId },
        { roleId: investigatorRoleId, membershipId: investigatorMemberId },
        { roleId: readerRoleId, membershipId: readerMemberId },
      ]);

      await db.insert(resources).values([
        { id: courtCaseId, eventId, resourceType: 'court_case', visibility: 'EVENT', ownerUserId: prosecutorId },
        { id: foreignCourtCaseId, eventId: otherEventId, resourceType: 'court_case', visibility: 'EVENT', ownerUserId: outsiderId },
        { id: invCaseId, eventId, resourceType: 'case', visibility: 'EVENT', ownerUserId: investigatorId },
      ]);
      await db.insert(courtCases).values([
        { id: courtCaseId, eventId, courtCaseNumber: 'CRT-0010', title: 'Court File A', status: 'PREPARATION' },
        { id: foreignCourtCaseId, eventId: otherEventId, courtCaseNumber: 'CRT-9999', title: 'Foreign Court File', status: 'PREPARATION' },
      ]);
      await db.insert(cases).values([
        { id: invCaseId, caseNumber: 'CASE-0010', title: 'Investigation Case A', status: 'OPEN', priority: 'HIGH' },
      ]);

      // Run official snapshot assertions inside a rolled-back transaction so global corpus stays untouched.
      const rollback = new Error('rollback synthetic legal info fixture');
      await assert.rejects(
        db.transaction(async (tx) => {
          const snapshotId = `lis-${generateId()}`;
          const v1Id = generateId();
          const v2Id = generateId();
          const v1Text = '(1) Kdo neoprávněně překoná bezpečnostní opatření, bude potrestán odnětím svobody až na dvě léta.';
          const v2Text = '(1) Kdo neoprávněně překoná bezpečnostní opatření, bude potrestán odnětím svobody až na tři léta.\n(2) Odnětím svobody na jeden rok až pět let bude pachatel potrestán, způsobí-li značnou škodu.';
          const v1Sha = createHash('sha256').update(v1Text).digest('hex');
          const v2Sha = createHash('sha256').update(v2Text).digest('hex');

          await tx
            .update(legalCorpusSnapshots)
            .set({ status: 'ARCHIVED' })
            .where(eq(legalCorpusSnapshots.status, 'ACTIVE'));

          await tx.insert(legalCorpusSnapshots).values({
            id: snapshotId,
            collection: 'CZ_STATUTE',
            sourceChannel: 'ESBIRKA_SPARQL',
            sourceEndpoint: 'https://opendata.eselpoint.gov.cz/sparql',
            rawSha256: v2Sha,
            normalizedSha256: v2Sha,
            status: 'ACTIVE',
            scopeDate: null,
            provisionCount: 2,
            actCount: 1,
            versionCount: 2,
            activatedAt: new Date(),
          });
          await tx.insert(legalCorpusProvisions).values([
            {
              snapshotId,
              id: v1Id,
              collection: 'CZ_STATUTE',
              act: '40/2009',
              actTitle: 'Trestní zákoník (syntetický test)',
              provision: '§ 230',
              heading: 'Neoprávněný přístup k počítačovému systému',
              text: v1Text,
              effectiveFrom: '2020-01-01',
              effectiveTo: '2025-01-01',
              sourceUrl: 'https://e-sbirka.gov.cz/sb/2009/40/2020-01-01',
              eliUri: 'https://e-sbirka.gov.cz/eli/cz/sb/2009/40/2020-01-01',
              versionUri: 'https://e-sbirka.gov.cz/sb/2009/40/2020-01-01',
              versionType: 'KONSOL',
              hierarchyPath: 'ČÁST DRUHÁ > HLAVA V > Díl 3',
              sortOrderHex: '000230',
              sha256: v1Sha,
              sourceChannel: 'ESBIRKA_SPARQL',
              capturedAt: new Date(),
              informativeNotice: 'Synthetic test fixture',
            },
            {
              snapshotId,
              id: v2Id,
              collection: 'CZ_STATUTE',
              act: '40/2009',
              actTitle: 'Trestní zákoník (syntetický test)',
              provision: '§ 230',
              heading: 'Neoprávněný přístup k počítačovému systému',
              text: v2Text,
              effectiveFrom: '2025-01-01',
              effectiveTo: null,
              sourceUrl: 'https://e-sbirka.gov.cz/sb/2009/40/2025-01-01',
              eliUri: 'https://e-sbirka.gov.cz/eli/cz/sb/2009/40/2025-01-01',
              versionUri: 'https://e-sbirka.gov.cz/sb/2009/40/2025-01-01',
              versionType: 'KONSOL',
              hierarchyPath: 'ČÁST DRUHÁ > HLAVA V > Díl 3',
              sortOrderHex: '000230',
              sha256: v2Sha,
              sourceChannel: 'ESBIRKA_SPARQL',
              capturedAt: new Date(),
              informativeNotice: 'Synthetic test fixture',
            },
          ]);
          await tx
            .insert(legalCorpusSyncState)
            .values({
              collection: 'CZ_STATUTE',
              searchIndexStatus: 'UNAVAILABLE',
              searchIndexSyncedSnapshotId: null,
            })
            .onConflictDoUpdate({
              target: legalCorpusSyncState.collection,
              set: { searchIndexStatus: 'UNAVAILABLE', searchIndexSyncedSnapshotId: null },
            });

          const txProvider = { client: tx } as any;
          const authSvc = new AuthorizationService(txProvider);
          const auditSvc = new AuditService(txProvider);
          const accessSvc = new ResourceAccessService(txProvider, authSvc);
          const service = new LegalLibraryService(txProvider, authSvc, auditSvc, gateway as any, undefined, accessSvc);

          // 1. Access control: outsider denied; investigator (CASE_READ) and prosecutor (COURT_READ) allowed.
          await assert.rejects(service.getCoverage(eventId, outsider), ForbiddenException);
          const cov = await service.getCoverage(eventId, investigator);
          assert.equal(cov.available, true);
          assert.equal(cov.acts, 1);
          assert.equal(cov.provisions, 2);
          assert.equal(cov.coverageKind, 'BOUNDED_PILOT_AND_CURATED');
          assert.equal(cov.syncStatus?.paused, false);
          assert.equal(cov.syncStatus?.hasError, false);

          // 2. Browsable catalog & historical versions
          const catalog = await service.listCatalogActs(eventId, prosecutor, '40/2009');
          assert.equal(catalog.acts.length, 1);
          assert.equal(catalog.acts[0]!.act, '40/2009');
          assert.equal(catalog.acts[0]!.versionCount, 2);

          const versions = await service.listActVersions(eventId, prosecutor, '40/2009');
          assert.equal(versions.versions.length, 2);
          assert.equal(versions.versions[0]!.effectiveFrom, '2025-01-01');
          assert.equal(versions.versions[1]!.effectiveFrom, '2020-01-01');

          // 3. Structured provisions on historical date vs current date
          const oldProv = await service.getActProvisions(eventId, prosecutor, '40/2009', '2024-06-01');
          assert.equal(oldProv.provisions.length, 1);
          assert.equal(oldProv.provisions[0]!.id, v1Id);
          assert.equal(oldProv.provisions[0]!.citationLabel, '§ 230 zák. č. 40/2009 Sb.');
          assert.ok(Array.isArray(oldProv.provisions[0]!.crossReferenceIds));

          // 4. Authoritative two-date version comparison
          const cmp = await service.compareProvision(eventId, prosecutor, '40/2009', '§ 230', '2024-06-01', '2026-01-15');
          assert.equal(cmp.changed, true);
          assert.equal(cmp.from?.id, v1Id);
          assert.equal(cmp.to?.id, v2Id);
          assert.ok(cmp.diffLines.some((l) => l.kind === 'removed' && l.text.includes('dvě léta')));
          assert.ok(cmp.diffLines.some((l) => l.kind === 'added' && l.text.includes('tři léta')));
          assert.ok(cmp.diffLines.some((l) => l.kind === 'added' && l.text.includes('značnou škodu')));

          // 5. Unified browse search (official corpus)
          const browseHit = await service.browse(eventId, investigator, 'bezpečnostní opatření', '2026-01-15', 'OFFICIAL');
          assert.equal(browseHit.items.length, 1);
          assert.equal(browseHit.items[0]!.id, v2Id);
          assert.equal(browseHit.insufficientDataReason, 'NONE');

          const browseMiss = await service.browse(eventId, investigator, 'neexistujici_pojem_xyz', '2026-01-15', 'ALL');
          assert.equal(browseMiss.items.length, 0);
          assert.equal(browseMiss.insufficientDataReason, 'NO_MATCH');

          // 6. Pinned official research + verifySparkLegalDraft anti-hallucination gate
          draftPayload = JSON.stringify({
            points: [{ analysis: 'Podle § 230 odst. 2 zák. č. 40/2009 Sb. hrozí 1 až 5 let při značné škodě.', sourceIds: [v2Id] }],
            missingFacts: ['Výše způsobené škody'],
            limitations: ['Návrh je nutné ověřit v e-Sbírce.'],
          });
          const grounded = await service.research(eventId, prosecutor, {
            question: 'Jaká sazba platí pro neoprávněný přístup při značné škodě?',
            asOf: '2026-01-15',
            sourceIds: [],
            officialSourceIds: [v2Id],
            autoSources: false,
            locale: 'cs',
          });
          assert.equal(grounded.citationVerified, true);
          assert.equal(grounded.sources[0]?.origin, 'OFFICIAL_GLOBAL_CORPUS');

          // Hallucinated prose provision (§ 999) MUST be rejected fail-closed!
          draftPayload = JSON.stringify({
            points: [{ analysis: 'Podle § 999 zák. č. 40/2009 Sb. je čin promlčen.', sourceIds: [v2Id] }],
            missingFacts: [],
            limitations: ['Test'],
          });
          await assert.rejects(
            service.research(eventId, prosecutor, {
              question: 'Ověření neexistujícího paragrafu v textu',
              asOf: '2026-01-15',
              sourceIds: [],
              officialSourceIds: [v2Id],
              autoSources: false,
              locale: 'cs',
            }),
            BadGatewayException,
          );

          // 7. Saved research notes & forged citation rejection
          await assert.rejects(
            service.createNote(eventId, prosecutor, {
              title: 'Forged citation note',
              asOf: '2026-01-15',
              body: 'Attempt to store an unverified statutory SHA-256 digest.',
              citations: [
                {
                  origin: 'OFFICIAL_GLOBAL_CORPUS',
                  sourceId: v2Id,
                  snapshotId,
                  act: '40/2009',
                  provision: '§ 230',
                  heading: 'Forged',
                  effectiveFrom: '2025-01-01',
                  effectiveTo: null,
                  sourceUrl: 'https://e-sbirka.gov.cz/sb/2009/40/2025-01-01',
                  sha256: '0'.repeat(64),
                },
              ],
            }),
            BadRequestException,
          );

          const note = await service.createNote(eventId, prosecutor, {
            title: 'Kvalifikace § 230 odst. 2 TZ',
            question: 'Značná škoda při neoprávněném přístupu',
            asOf: '2026-01-15',
            body: 'Ustanovení § 230 odst. 2 TZ vyžaduje prokázání značné škody.',
            citations: [
              {
                origin: 'OFFICIAL_GLOBAL_CORPUS',
                sourceId: v2Id,
                snapshotId,
                act: '40/2009',
                provision: '§ 230',
                heading: 'Neoprávněný přístup k počítačovému systému',
                effectiveFrom: '2025-01-01',
                effectiveTo: null,
                sourceUrl: 'https://e-sbirka.gov.cz/sb/2009/40/2025-01-01',
                sha256: v2Sha,
              },
            ],
          });
          assert.equal(note.citations.length, 1);

          // 8. Authorized case attachment & negative checks
          // Reader-only without COURT_UPDATE/COURT_FILING_CREATE cannot attach even their own note
          const readerNote = await service.createNote(eventId, readerOnly, {
            title: 'Reader note',
            asOf: '2026-01-15',
            body: 'Note created by court reader without filing or update permission.',
            citations: [],
          });
          await assert.rejects(
            service.attachNote(eventId, readerOnly, readerNote.id, {
              targetType: 'COURT_CASE',
              targetId: courtCaseId,
            }),
            ForbiddenException,
          );
          // Cross-event court case attachment rejected
          await assert.rejects(
            service.attachNote(eventId, prosecutor, note.id, {
              targetType: 'COURT_CASE',
              targetId: foreignCourtCaseId,
            }),
            NotFoundException,
          );
          // Prosecutor attaches to same-event court case -> succeeds + audit logged!
          const attached = await service.attachNote(eventId, prosecutor, note.id, {
            targetType: 'COURT_CASE',
            targetId: courtCaseId,
          });
          assert.equal(attached.targetType, 'COURT_CASE');
          assert.equal(attached.targetId, courtCaseId);
          assert.equal(attached.targetLabel, 'CRT-0010 · Court File A');

          // The investigator can attach at case scope without operation-wide update.
          const attachable = await service.listAttachableCases(eventId, investigator);
          assert.deepEqual(attachable.investigationCases.map(({ id }) => id), [invCaseId]);
          const invNote = await service.createNote(eventId, investigator, {
            title: 'Vyšetřovací právní poznámka',
            asOf: '2026-01-15',
            body: 'Právní poznámka k vyšetřovacímu spisu CASE-0010.',
            citations: [],
          });
          const invAttached = await service.attachNote(eventId, investigator, invNote.id, {
            targetType: 'INVESTIGATION_CASE',
            targetId: invCaseId,
          });
          assert.equal(invAttached.targetLabel, 'CASE-0010 · Investigation Case A');

          // Verify audit event recorded
          const auditRows = await tx
            .select({ action: auditEvents.action })
            .from(auditEvents)
            .where(eq(auditEvents.resourceId, note.id));
          assert.ok(auditRows.some((a) => a.action === 'legal.research.note.attached'));

          // 9. Verify relational retention inspection accepts legal_research_notes cleanly!
          const retention = await inspectRelationalRetention(tx as any, eventId);
          assert.deepEqual(retention.unknownTables, []);
          assert.deepEqual(retention.conflicts, []);
          assert.ok(retention.tables.some((t) => t.table === 'legal_research_notes' && t.count === 3));

          throw rollback;
        }),
        rollback,
      );

      // Quick unit check on computeLegalTextDiff
      const diff = computeLegalTextDiff('A\nB', 'A\nC');
      assert.deepEqual(diff, [
        { kind: 'unchanged', text: 'A' },
        { kind: 'removed', text: 'B' },
        { kind: 'added', text: 'C' },
      ]);
    } finally {
      await db.delete(legalResearchNotes).where(eq(legalResearchNotes.eventId, eventId));
      await db.delete(events).where(eq(events.id, eventId));
      await db.delete(events).where(eq(events.id, otherEventId));
      await db.delete(users).where(eq(users.id, prosecutorId));
      await db.delete(users).where(eq(users.id, investigatorId));
      await db.delete(users).where(eq(users.id, readerOnlyId));
      await db.delete(users).where(eq(users.id, outsiderId));
      await closeDatabaseConnection();
    }
  },
);
