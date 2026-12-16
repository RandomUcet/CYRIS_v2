import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import {
  closeDatabaseConnection,
  eventMemberships,
  events,
  getDbClient,
  membershipUnitAssignments,
  organizationalUnits,
  roleAssignments,
  rolePermissions,
  roles,
  unitCapabilities,
  users,
} from '@cyris/db';
import { generateId, Permissions, PermissionScopes, type PermissionKey } from '@cyris/shared';
import {
  PublishTeamChecklistTemplateSchema,
  TeamChecklistSubmissionSchema,
} from '@cyris/contracts';
import { AuditService } from '../modules/audit/audit.service.js';
import { AuthorizationService } from '../modules/authorization/authorization.service.js';
import type { AuthenticatedUser } from '../modules/auth/session.service.js';
import { ChecklistsService } from '../modules/checklists/checklists.service.js';
import type { DatabaseService } from '../modules/database/database.service.js';
import { EvidenceService } from '../modules/evidence/evidence.service.js';
import { ForensicsService } from '../modules/forensics/forensics.service.js';
import { ActivityService } from '../modules/resources/activity.service.js';
import { IdentifierAllocatorService } from '../modules/resources/identifier-allocator.service.js';
import { ResourceAccessService } from '../modules/resources/resource-access.service.js';
import { ResourceService } from '../modules/resources/resource.service.js';
import type { SearchIndexerService } from '../modules/search/search-indexer.service.js';
import { inspectRelationalRetention, retentionAction } from '../scripts/retention-relational-plan.js';
import { requireVerifiedIsolatedDatabase } from './isolated-postgres-harness.js';

const databaseUrl = requireVerifiedIsolatedDatabase();

test(
  'team checklists support versioned publishing, team override precedence, immutable evidence snapshots, and authorization',
  { skip: databaseUrl ? false : 'Requires explicitly isolated local PostgreSQL' },
  async () => {
    const db = getDbClient({ url: databaseUrl!, max: 10 });
    const database = { client: db } as DatabaseService;
    const auth = new AuthorizationService(database);
    const audit = new AuditService(database);
    const checklists = new ChecklistsService(database, auth, audit);
    const access = new ResourceAccessService(database, auth);
    const allocator = new IdentifierAllocatorService(database);
    const activity = new ActivityService(database, auth, access);
    const searchIndexer = {
      emitSearchUpsert: async () => undefined,
    } as unknown as SearchIndexerService;
    const resourcesSvc = new ResourceService(database, audit, activity, searchIndexer);
    const evidenceSvc = new EvidenceService(
      database,
      resourcesSvc,
      access,
      allocator,
      audit,
      activity,
      searchIndexer,
      auth,
      checklists
    );
    const forensicsSvc = new ForensicsService(
      database,
      audit,
      activity,
      resourcesSvc,
      access,
      allocator,
      auth,
      checklists
    );

    const eventId = generateId();
    const bpsUnitId = generateId();
    const otherUnitId = generateId();
    const makeUser = (name: string): AuthenticatedUser => ({
      id: generateId(),
      email: `${name.toLowerCase()}-${generateId()}@example.invalid`,
      displayName: name,
      status: 'ACTIVE',
    });
    const exconUser = makeUser('EXCON');
    const bpsUser = makeUser('BPSMember');
    const forensicUser = makeUser('ForensicAnalyst');
    const outsiderUser = makeUser('OtherTeam');

    async function enroll(
      user: AuthenticatedUser,
      perms: PermissionKey[],
      unitId?: string
    ) {
      const membershipId = generateId();
      const roleId = generateId();
      await db.insert(eventMemberships).values({
        id: membershipId,
        eventId,
        userId: user.id,
        status: 'ACTIVE',
      });
      await db.insert(roles).values({
        id: roleId,
        eventId,
        name: `Role-${user.displayName}`,
        slug: `role-${user.displayName.toLowerCase()}-${generateId().slice(0, 6)}`,
      });
      await db.insert(rolePermissions).values(
        perms.map((permissionKey) => ({
          roleId,
          permissionKey,
          scope: PermissionScopes.EVENT,
        }))
      );
      await db.insert(roleAssignments).values({ membershipId, roleId });
      if (unitId) {
        await db.insert(membershipUnitAssignments).values({ membershipId, unitId });
      }
    }

    try {
      await db.insert(events).values({
        id: eventId,
        name: 'Team Checklists Exercise',
        slug: `checklists-${eventId.slice(0, 8)}`,
        status: 'ACTIVE',
      });
      await db.insert(users).values([exconUser, bpsUser, forensicUser, outsiderUser]);
      await db.insert(organizationalUnits).values([
        {
          id: bpsUnitId,
          eventId,
          name: 'BPS Team',
          slug: `bps-${bpsUnitId.slice(0, 8)}`,
          kind: 'INVESTIGATIVE',
        },
        {
          id: otherUnitId,
          eventId,
          name: 'SOC Team',
          slug: `soc-${otherUnitId.slice(0, 8)}`,
          kind: 'OPERATIONAL',
        },
      ]);
      await db.insert(unitCapabilities).values({
        unitId: bpsUnitId,
        capabilityKey: 'digital_forensics',
      });

      await enroll(exconUser, [Permissions.SCENARIO_MANAGE, Permissions.EVIDENCE_READ]);
      await enroll(
        bpsUser,
        [Permissions.EVIDENCE_READ, Permissions.EVIDENCE_CREATE],
        bpsUnitId
      );
      await enroll(
        outsiderUser,
        [Permissions.EVIDENCE_READ, Permissions.EVIDENCE_CREATE],
        otherUnitId
      );

      // 1. Participant without scenario.manage cannot list or publish templates.
      await assert.rejects(
        () => checklists.listTemplates(eventId, bpsUser),
        ForbiddenException
      );
      await assert.rejects(
        () =>
          checklists.publishTemplate(
            eventId,
            PublishTeamChecklistTemplateSchema.parse({
              checklistKind: 'EVIDENCE_COLLECTION',
              evidenceScope: 'ALL',
              title: 'Unauthorized',
              items: [{ id: 'step-1', cs: 'Krok 1', en: 'Step 1' }],
            }),
            bpsUser
          ),
        ForbiddenException
      );

      // 2. Fallback starts at BUILTIN v1 when no custom templates exist.
      const builtin = await checklists.getActiveChecklist(eventId, bpsUser, {
        kind: 'EVIDENCE_COLLECTION',
        evidenceType: 'DIGITAL',
      });
      assert.equal(builtin.source, 'BUILTIN');
      assert.equal(builtin.versionCode, 'collection-v1');
      assert.equal(builtin.items.length, 6);

      // 3. Publish event-wide default v1, then BPS-specific v1 override.
      const globalDefault = await checklists.publishTemplate(
        eventId,
        PublishTeamChecklistTemplateSchema.parse({
          unitId: null,
          checklistKind: 'EVIDENCE_COLLECTION',
          evidenceScope: 'ALL',
          title: 'Exercise Global Collection SOP',
          items: [
            { id: 'global-1', cs: 'Obecny krok', en: 'Global step' },
          ],
        }),
        exconUser
      );
      assert.equal(globalDefault.version, 1);
      assert.equal(globalDefault.versionCode, 'collection-v1');
      assert.equal(globalDefault.isActive, true);

      const bpsV1 = await checklists.publishTemplate(
        eventId,
        PublishTeamChecklistTemplateSchema.parse({
          unitId: bpsUnitId,
          checklistKind: 'EVIDENCE_COLLECTION',
          evidenceScope: 'PHYSICAL',
          title: 'BPS Scene Sealing Protocol',
          items: [
            { id: 'bps-photo', cs: 'Dokumentovat misto BPS', en: 'Document BPS scene photo' },
            { id: 'bps-seal', cs: 'Zapecetit vzorek BPS', en: 'Apply BPS tamper seal' },
          ],
        }),
        exconUser
      );
      assert.equal(bpsV1.version, 1);
      assert.equal(bpsV1.unitId, bpsUnitId);

      // BPS sees unit override; SOC falls back to event-wide global default.
      const activeForBps = await checklists.getActiveChecklist(eventId, bpsUser, {
        kind: 'EVIDENCE_COLLECTION',
        evidenceType: 'PHYSICAL',
      });
      assert.equal(activeForBps.source, 'TEMPLATE');
      assert.equal(activeForBps.templateId, bpsV1.id);
      assert.equal(activeForBps.items[0]?.en, 'Document BPS scene photo');

      const activeForOther = await checklists.getActiveChecklist(eventId, outsiderUser, {
        kind: 'EVIDENCE_COLLECTION',
        evidenceType: 'PHYSICAL',
      });
      assert.equal(activeForOther.templateId, globalDefault.id);

      // 4. Register evidence using BPS v1 custom checklist -> immutable snapshot stored.
      const createdEvidence = await evidenceSvc.createEvidence(
        eventId,
        {
          title: 'Biological Swab #1',
          evidenceType: 'BIOLOGICAL',
          status: 'SECURED',
          owningUnitId: bpsUnitId,
          currentHolderType: 'UNIT',
          currentHolderId: bpsUnitId,
          visibility: 'EVENT',
          collectionChecklist: TeamChecklistSubmissionSchema.parse({
            version: bpsV1.versionCode,
            templateId: bpsV1.id,
            answers: [
              { id: 'bps-photo', state: 'DONE' },
              { id: 'bps-seal', state: 'NOT_DONE', note: 'Secondary seal applied in lab' },
            ],
          }),
        },
        bpsUser
      );
      assert.equal(createdEvidence.collectionChecklist?.templateId, bpsV1.id);
      assert.equal(createdEvidence.collectionChecklist?.answers.length, 2);

      // 5. Publishing BPS v2 automatically deactivates v1; old submissions fail against v2.
      const bpsV2 = await checklists.publishTemplate(
        eventId,
        PublishTeamChecklistTemplateSchema.parse({
          unitId: bpsUnitId,
          checklistKind: 'EVIDENCE_COLLECTION',
          evidenceScope: 'PHYSICAL',
          title: 'BPS Scene Sealing Protocol v2',
          items: [
            { id: 'bps-v2-1', cs: 'Novy krok v2', en: 'New v2 step' },
          ],
        }),
        exconUser
      );
      assert.equal(bpsV2.version, 2);
      assert.equal(bpsV2.versionCode, 'collection-v2');
      assert.equal(bpsV2.isActive, true);

      const allTemplates = await checklists.listTemplates(eventId, exconUser);
      const oldTemplate = allTemplates.find((t) => t.id === bpsV1.id);
      assert.equal(oldTemplate?.isActive, false);
      assert.equal(oldTemplate?.executionCount, 1);

      // Execution history retains full snapshot & exception notes tied to immutable v1 template.
      const executions = await checklists.listExecutions(eventId, exconUser, {
        templateId: bpsV1.id,
        limit: 50,
      });
      assert.equal(executions.length, 1);
      assert.equal(executions[0]?.resourceId, createdEvidence.id);
      assert.equal(executions[0]?.versionCode, 'collection-v1');
      assert.equal(executions[0]?.doneCount, 1);
      assert.equal(executions[0]?.notDoneCount, 1);
      assert.equal(executions[0]?.exceptions[0]?.note, 'Secondary seal applied in lab');

      await assert.rejects(
        () => checklists.listExecutions(eventId, bpsUser, { limit: 50 }),
        ForbiddenException
      );

      // Stale submission referencing deactivated v1 is rejected.
      await assert.rejects(
        () =>
          checklists.buildSubmissionSnapshot(
            eventId,
            'EVIDENCE_COLLECTION',
            TeamChecklistSubmissionSchema.parse({
              version: bpsV1.versionCode,
              templateId: bpsV1.id,
              answers: [
                { id: 'bps-photo', state: 'DONE' },
                { id: 'bps-seal', state: 'DONE' },
              ],
            }),
            bpsUser.id,
            new Date().toISOString(),
            'BIOLOGICAL'
          ),
        BadRequestException
      );

      // Immutable historical evidence receipt remains preserved with original v1 items.
      const fetchedEvidence = await evidenceSvc.getEvidence(eventId, createdEvidence.id, bpsUser);
      assert.equal(fetchedEvidence.collectionChecklist?.version, 'collection-v1');
      assert.equal(fetchedEvidence.collectionChecklist?.answers[0]?.en, 'Document BPS scene photo');
      assert.equal(
        fetchedEvidence.collectionChecklist?.answers[1]?.note,
        'Secondary seal applied in lab'
      );

      // 6. Deactivating BPS v2 falls back cleanly to event-wide global default.
      await checklists.deactivateTemplate(eventId, bpsV2.id, exconUser);
      const fallbackToGlobal = await checklists.getActiveChecklist(eventId, bpsUser, {
        kind: 'EVIDENCE_COLLECTION',
        evidenceType: 'PHYSICAL',
      });
      assert.equal(fallbackToGlobal.templateId, globalDefault.id);

      // 7. FORENSIC_INTAKE checklist publish, execution on accept, immutability & history.
      await enroll(
        forensicUser,
        [
          Permissions.FORENSICS_REQUEST,
          Permissions.FORENSICS_ACCEPT,
          Permissions.FORENSICS_WORK,
          Permissions.FORENSICS_COMPLETE,
          Permissions.FORENSICS_READ,
          Permissions.EVIDENCE_READ,
        ],
        bpsUnitId
      );
      const forensicTemplate = await checklists.publishTemplate(
        eventId,
        PublishTeamChecklistTemplateSchema.parse({
          unitId: bpsUnitId,
          checklistKind: 'FORENSIC_INTAKE',
          evidenceScope: 'ALL',
          title: 'Cyber Intake Protocol',
          items: [
            { id: 'for-wb', cs: 'Blokátor zápisu aktivní', en: 'Write blocker verified' },
            { id: 'for-hash', cs: 'Hash ověřen', en: 'Image hash verified' },
          ],
        }),
        exconUser
      );
      assert.equal(forensicTemplate.versionCode, 'forensic-intake-v1');
      const resolvedForensic = await checklists.getActiveChecklist(eventId, forensicUser, {
        kind: 'FORENSIC_INTAKE',
        unitId: bpsUnitId,
      });
      assert.equal(resolvedForensic.source, 'TEMPLATE');
      assert.equal(resolvedForensic.templateId, forensicTemplate.id);

      const createdForensic = await forensicsSvc.createAnalysis(
        eventId,
        {
          analysisType: 'DISK_IMAGE',
          priority: 'HIGH',
          purpose: 'Verify forensic image intake checklist persistence',
          assignedUnitId: bpsUnitId,
          visibility: 'EVENT',
        },
        forensicUser
      );
      const acceptedForensic = await forensicsSvc.updateStatus(
        createdForensic.id,
        {
          status: 'ACCEPTED',
          intakeChecklist: {
            version: forensicTemplate.versionCode,
            templateId: forensicTemplate.id,
            answers: [
              { id: 'for-wb', state: 'DONE' },
              { id: 'for-hash', state: 'NOT_DONE', note: 'Dual verification pending' },
            ],
          },
        },
        forensicUser
      );
      assert.equal(acceptedForensic.intakeChecklistSnapshot?.templateId, forensicTemplate.id);
      assert.equal(acceptedForensic.intakeChecklistSnapshot?.answers[1]?.note, 'Dual verification pending');

      await assert.rejects(
        () =>
          forensicsSvc.updateStatus(
            createdForensic.id,
            {
              status: 'IN_PROGRESS',
              intakeChecklist: {
                version: forensicTemplate.versionCode,
                templateId: forensicTemplate.id,
                answers: [
                  { id: 'for-wb', state: 'DONE' },
                  { id: 'for-hash', state: 'DONE' },
                ],
              },
            },
            forensicUser
          ),
        BadRequestException
      );

      const templatesAfterForensic = await checklists.listTemplates(
        eventId,
        exconUser,
        'FORENSIC_INTAKE'
      );
      assert.equal(templatesAfterForensic[0]?.executionCount, 1);

      const forensicExecutions = await checklists.listExecutions(eventId, exconUser, {
        kind: 'FORENSIC_INTAKE',
        limit: 50,
      });
      assert.equal(forensicExecutions.length, 1);
      assert.equal(forensicExecutions[0]?.analysisId, createdForensic.id);
      assert.equal(forensicExecutions[0]?.exceptions[0]?.note, 'Dual verification pending');

      // 8. Verify retention classification covers team_checklist_templates cleanly.
      const schemaMeta = await db.transaction((tx) =>
        inspectRelationalRetention(tx, eventId)
      );
      assert.equal(schemaMeta.unknownTables.length, 0);
      const checklistMeta = schemaMeta.tables.find(
        (t) => t.table === 'team_checklist_templates'
      );
      assert.ok(checklistMeta, 'team_checklist_templates must appear in retention inspection');
      assert.notEqual(retentionAction('team_checklist_templates', 'reset'), 'FAIL');
      assert.notEqual(retentionAction('team_checklist_templates', 'remove'), 'FAIL');
    } finally {
      await db.delete(events).where(eq(events.id, eventId)).catch(() => undefined);
      await db.delete(users).where(eq(users.id, exconUser.id)).catch(() => undefined);
      await db.delete(users).where(eq(users.id, bpsUser.id)).catch(() => undefined);
      await db.delete(users).where(eq(users.id, forensicUser.id)).catch(() => undefined);
      await db.delete(users).where(eq(users.id, outsiderUser.id)).catch(() => undefined);
      await closeDatabaseConnection();
    }
  }
);
