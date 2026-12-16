import 'reflect-metadata';
import assert from 'node:assert/strict';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import {
  activityEvents,
  auditEvents,
  closeDatabaseConnection,
  documents,
  eventMemberships,
  events,
  getDbClient,
  licences,
  organisations,
  persons,
  resourceRelationships,
  resources,
  roleAssignments,
  rolePermissions,
  roles,
  scenarioClocks,
  users,
  weapons,
} from '@cyris/db';
import { generateId, Permissions, type PermissionKey } from '@cyris/shared';
import { DatabaseService } from '../database/database.service.js';
import { AuthorizationService } from '../authorization/authorization.service.js';
import {
  ResourceAccessService,
  beginResourceAccessRequest,
} from '../resources/resource-access.service.js';
import { ResourceService } from '../resources/resource.service.js';
import { ActivityService } from '../resources/activity.service.js';
import { IdentifierAllocatorService } from '../resources/identifier-allocator.service.js';
import { AuditService } from '../audit/audit.service.js';
import { SearchIndexerService } from '../search/search-indexer.service.js';
import { LicencesController, LicencesService } from './licences.js';
import type { AuthenticatedUser } from '../auth/session.service.js';
import {
  requireVerifiedIsolatedDatabase,
  skipWithoutVerifiedDatabase,
} from '../../regression/isolated-postgres-harness.js';

function freshUser(user: AuthenticatedUser): AuthenticatedUser {
  const copy: AuthenticatedUser = { ...user };
  beginResourceAccessRequest(copy);
  return copy;
}

skipWithoutVerifiedDatabase(
  'licence domain workflow: principal integrity, scenario-time validity, ownership != authority, transitions, history, zero-leak redaction, and 80-record pagination',
  async () => {
    const db = getDbClient({ url: requireVerifiedIsolatedDatabase()! });
    const rollback = new Error('ROLLBACK_LICENCE_WORKFLOW_INTEGRATION');

    try {
      await db.transaction(async (tx) => {
        const database = { client: tx } as unknown as DatabaseService;
        const auth = new AuthorizationService(database);
        const access = new ResourceAccessService(database, auth);
        const audit = new AuditService(database);
        const activity = new ActivityService(database, auth, access);
        const search = new SearchIndexerService(database, {} as never);
        const resourceService = new ResourceService(database, audit, activity, search);
        const identifiers = new IdentifierAllocatorService(database);

        const service = new LicencesService(
          database,
          auth,
          access,
          resourceService,
          identifiers,
          audit,
          search,
          activity
        );
        const controller = new LicencesController(service);

        // 1. Seed two isolated exercises (eventA in Europe/Prague, eventB foreign)
        const eventA = generateId();
        const eventB = generateId();
        await tx.insert(events).values([
          {
            id: eventA,
            name: 'Licence Workflow Exercise A',
            slug: `lic-wf-a-${eventA.slice(0, 8)}`,
            defaultTimezone: 'Europe/Prague',
          },
          {
            id: eventB,
            name: 'Foreign Exercise B',
            slug: `lic-wf-b-${eventB.slice(0, 8)}`,
            defaultTimezone: 'UTC',
          },
        ]);

        // Set scenario clock in eventA to 2030-05-01T22:30:00Z -> 2030-05-02 in Europe/Prague (CEST)
        await tx.insert(scenarioClocks).values({
          eventId: eventA,
          mode: 'SCENARIO_TIME',
          pausedScenarioTime: new Date('2030-05-01T22:30:00.000Z'),
          speedMultiplier: 1,
        });

        // 2. Canonical non-admin users:
        // - organizerA: EVENT registry + document + timeline + scenario read (non-platform-admin)
        // - investigatorA: EVENT registry read/create/update/rel + document read + timeline read (NO scenario, NO restricted grants)
        // - readOnlyA: EVENT registry read ONLY (cannot create/update/reassign/link)
        // - noPermA: active member of eventA WITHOUT registry.read
        // - foreignB: active member of eventB WITH full registry permissions in eventB
        // - disabledA: SUSPENDED account with active membership in eventA
        const mkUser = (name: string, status: 'ACTIVE' | 'SUSPENDED' = 'ACTIVE'): AuthenticatedUser => ({
          id: generateId(),
          displayName: name,
          email: `${generateId()}@exercise.test`,
          status,
        });

        const organizerA = mkUser('Exercise Organizer A');
        const investigatorA = mkUser('BPS Investigator A');
        const readOnlyA = mkUser('Registry Observer A');
        const noPermA = mkUser('Unauthorized Participant A');
        const foreignB = mkUser('Foreign Event Operator B');
        const disabledA = mkUser('Disabled Operator A', 'SUSPENDED');

        await tx.insert(users).values([
          organizerA,
          investigatorA,
          readOnlyA,
          noPermA,
          foreignB,
          disabledA,
        ]);

        const grantRole = async (
          user: AuthenticatedUser,
          eventId: string,
          perms: PermissionKey[]
        ) => {
          const membershipId = generateId();
          const roleId = generateId();
          await tx.insert(eventMemberships).values({
            id: membershipId,
            eventId,
            userId: user.id,
            status: 'ACTIVE',
          });
          await tx.insert(roles).values({
            id: roleId,
            eventId,
            name: `Role-${roleId.slice(0, 8)}`,
            slug: `role-${roleId.slice(0, 8)}`,
          });
          await tx.insert(rolePermissions).values(
            perms.map((permissionKey) => ({
              roleId,
              permissionKey,
              scope: 'EVENT',
            }))
          );
          await tx.insert(roleAssignments).values({ roleId, membershipId });
        };

        const fullRegistryPerms: PermissionKey[] = [
          Permissions.EVENT_READ,
          Permissions.REGISTRY_READ,
          Permissions.REGISTRY_CREATE,
          Permissions.REGISTRY_UPDATE,
          Permissions.REGISTRY_RELATIONSHIP_MANAGE,
          Permissions.DOCUMENT_READ,
          Permissions.TIMELINE_READ,
        ];

        await grantRole(organizerA, eventA, [...fullRegistryPerms, Permissions.SCENARIO_READ]);
        await grantRole(investigatorA, eventA, fullRegistryPerms);
        await grantRole(readOnlyA, eventA, [Permissions.EVENT_READ, Permissions.REGISTRY_READ]);
        await grantRole(noPermA, eventA, [Permissions.EVENT_READ]);
        await grantRole(foreignB, eventB, fullRegistryPerms);
        await grantRole(disabledA, eventA, fullRegistryPerms);

        // 3. Seed domain entities: persons, organisations, weapons, documents (EVENT, RESTRICTED, SCENARIO, foreign)
        const holderPersonId = generateId();
        const secondHolderPersonId = generateId();
        const issuerOrgId = generateId();
        const secondIssuerOrgId = generateId();
        const foreignOrgId = generateId();
        const weaponAuthorizedId = generateId();
        const weaponUnlicensedOwnedId = generateId();
        const weaponRestrictedOwnedId = generateId();
        const weaponRestrictedLinkedId = generateId();
        const docPublicId = generateId();
        const docScenarioId = generateId();

        await tx.insert(resources).values([
          { id: holderPersonId, eventId: eventA, resourceType: 'person', visibility: 'EVENT' },
          { id: secondHolderPersonId, eventId: eventA, resourceType: 'person', visibility: 'EVENT' },
          { id: issuerOrgId, eventId: eventA, resourceType: 'organisation', visibility: 'EVENT' },
          { id: secondIssuerOrgId, eventId: eventA, resourceType: 'organisation', visibility: 'EVENT' },
          { id: foreignOrgId, eventId: eventB, resourceType: 'organisation', visibility: 'EVENT' },
          { id: weaponAuthorizedId, eventId: eventA, resourceType: 'weapon', visibility: 'EVENT' },
          { id: weaponUnlicensedOwnedId, eventId: eventA, resourceType: 'weapon', visibility: 'EVENT' },
          {
            id: weaponRestrictedOwnedId,
            eventId: eventA,
            resourceType: 'weapon',
            visibility: 'RESTRICTED',
            ownerUserId: organizerA.id,
          },
          {
            id: weaponRestrictedLinkedId,
            eventId: eventA,
            resourceType: 'weapon',
            visibility: 'RESTRICTED',
            ownerUserId: organizerA.id,
          },
          { id: docPublicId, eventId: eventA, resourceType: 'document', visibility: 'EVENT' },
          {
            id: docScenarioId,
            eventId: eventA,
            resourceType: 'document',
            visibility: 'SCENARIO',
            ownerUserId: organizerA.id,
          },
        ]);

        await tx.insert(persons).values([
          { id: holderPersonId, identifier: 'PER-000101', displayName: 'Jan Dvorak' },
          { id: secondHolderPersonId, identifier: 'PER-000102', displayName: 'Petra Svobodova' },
        ]);
        await tx.insert(organisations).values([
          { id: issuerOrgId, identifier: 'ORG-000101', name: 'Regional Firearms Authority' },
          { id: secondIssuerOrgId, identifier: 'ORG-000102', name: 'Ministry Licensing Directorate' },
          { id: foreignOrgId, identifier: 'ORG-F00001', name: 'Foreign Licensing Board' },
        ]);
        await tx.insert(weapons).values([
          {
            id: weaponAuthorizedId,
            identifier: 'WPN-000101',
            category: 'PISTOL',
            manufacturer: 'CZ',
            model: 'P-10C',
            serialNumber: 'CZ-991001',
          },
          {
            id: weaponUnlicensedOwnedId,
            identifier: 'WPN-000102',
            category: 'RIFLE',
            manufacturer: 'CZ',
            model: 'BREN 2',
            serialNumber: 'CZ-882002',
          },
          {
            id: weaponRestrictedOwnedId,
            identifier: 'WPN-SEC001',
            category: 'SMG',
            manufacturer: 'ClassifiedArm',
            model: 'Covert-X',
            serialNumber: 'SECRET-777',
          },
          {
            id: weaponRestrictedLinkedId,
            identifier: 'WPN-SEC002',
            category: 'RIFLE',
            manufacturer: 'ClassifiedArm',
            model: 'Covert-Y',
            serialNumber: 'SECRET-888',
          },
        ]);
        await tx.insert(documents).values([
          {
            id: docPublicId,
            eventId: eventA,
            documentNumber: 'DOC-000101',
            title: 'Firearms Proficiency Certificate',
            documentType: 'CERTIFICATE',
            originalFilename: 'proficiency.pdf',
            mimeType: 'application/pdf',
            byteSize: 1024,
            objectKey: 'docs/proficiency.pdf',
            sha256: 'a'.repeat(64),
          },
          {
            id: docScenarioId,
            eventId: eventA,
            documentNumber: 'DOC-SEC001',
            title: 'Classified ExCon Backstory Memo',
            documentType: 'MEMO',
            originalFilename: 'backstory.pdf',
            mimeType: 'application/pdf',
            byteSize: 2048,
            objectKey: 'docs/backstory.pdf',
            sha256: 'b'.repeat(64),
          },
        ]);

        // Establish weapon ownership (OWNS) for Jan Dvorak across all 3 weapons
        await tx.insert(resourceRelationships).values([
          {
            id: generateId(),
            eventId: eventA,
            sourceResourceId: holderPersonId,
            targetResourceId: weaponAuthorizedId,
            relationshipType: 'OWNS',
          },
          {
            id: generateId(),
            eventId: eventA,
            sourceResourceId: holderPersonId,
            targetResourceId: weaponUnlicensedOwnedId,
            relationshipType: 'OWNS',
          },
          {
            id: generateId(),
            eventId: eventA,
            sourceResourceId: holderPersonId,
            targetResourceId: weaponRestrictedOwnedId,
            relationshipType: 'OWNS',
          },
        ]);

        // --- TEST A: Creation integrity & validation ---
        // Reject self-issuing (organisation cannot issue to itself)
        await assert.rejects(
          async () =>
            controller.create(
              eventA,
              {
                title: 'Self-Issued Permit',
                category: 'SECURITY',
                holderId: issuerOrgId,
                issuerId: issuerOrgId,
                validFrom: '2030-05-01',
              },
              freshUser(investigatorA)
            ),
          BadRequestException
        );

        // Reject foreign-event issuer
        await assert.rejects(
          async () =>
            controller.create(
              eventA,
              {
                title: 'Cross-Event Issuer Permit',
                category: 'FIREARMS',
                holderId: holderPersonId,
                issuerId: foreignOrgId,
                validFrom: '2030-05-01',
              },
              freshUser(investigatorA)
            ),
          BadRequestException
        );

        // Reject person as issuer (issuer must be organisation)
        await assert.rejects(
          async () =>
            controller.create(
              eventA,
              {
                title: 'Person Issuer Permit',
                category: 'FIREARMS',
                holderId: holderPersonId,
                issuerId: secondHolderPersonId,
                validFrom: '2030-05-01',
              },
              freshUser(investigatorA)
            ),
          BadRequestException
        );

        // Reject end date preceding start date & invalid calendar date
        await assert.rejects(
          async () =>
            controller.create(
              eventA,
              {
                title: 'Inverted Dates Permit',
                category: 'FIREARMS',
                holderId: holderPersonId,
                issuerId: issuerOrgId,
                validFrom: '2030-05-10',
                validUntil: '2030-05-01',
              },
              freshUser(investigatorA)
            ),
          BadRequestException
        );
        await assert.rejects(
          async () =>
            controller.create(
              eventA,
              {
                title: 'Impossible Date Permit',
                category: 'FIREARMS',
                holderId: holderPersonId,
                issuerId: issuerOrgId,
                validFrom: '2030-02-30',
              },
              freshUser(investigatorA)
            ),
          BadRequestException
        );

        // Reject SCENARIO visibility creation by non-scenario investigator
        await assert.rejects(
          async () =>
            controller.create(
              eventA,
              {
                title: 'Hidden Scenario Permit',
                category: 'FIREARMS',
                holderId: holderPersonId,
                issuerId: issuerOrgId,
                validFrom: '2030-05-01',
                visibility: 'SCENARIO',
              },
              freshUser(investigatorA)
            ),
          ForbiddenException
        );

        // Reject creation by read-only, unauthorized, foreign, and disabled users
        for (const denied of [readOnlyA, noPermA, foreignB, disabledA]) {
          await assert.rejects(
            async () =>
              controller.create(
                eventA,
                {
                  title: 'Unauthorized Permit',
                  category: 'FIREARMS',
                  holderId: holderPersonId,
                  issuerId: issuerOrgId,
                  validFrom: '2030-05-01',
                },
                freshUser(denied)
              ),
            ForbiddenException
          );
        }

        // Create valid firearms licence active on Europe/Prague date 2030-05-02 (inclusive boundaries!)
        const createdLicence = await controller.create(
          eventA,
          {
            title: 'Firearms Permit Group E',
            category: 'FIREARMS',
            licenceNumber: 'ZP-2030-0441',
            holderId: holderPersonId,
            issuerId: issuerOrgId,
            validFrom: '2030-05-02',
            validUntil: '2030-05-02',
            status: 'ISSUED',
            description: 'Authorizes concealed carry of listed sidearm.',
          },
          freshUser(investigatorA)
        );
        // Scenario clock is 2030-05-01T22:30Z => 2030-05-02 in Europe/Prague!
        assert.equal(createdLicence.asOfDate, '2030-05-02');
        assert.equal(createdLicence.effectiveStatus, 'VALID');

        // Verify NOT_YET_VALID and EXPIRED against scenario clock
        const futureLicence = await controller.create(
          eventA,
          {
            title: 'Future Firearms Permit',
            category: 'FIREARMS',
            holderId: holderPersonId,
            issuerId: issuerOrgId,
            validFrom: '2030-05-03',
            validUntil: '2030-06-01',
          },
          freshUser(investigatorA)
        );
        assert.equal(futureLicence.effectiveStatus, 'NOT_YET_VALID');

        const expiredLicence = await controller.create(
          eventA,
          {
            title: 'Expired Firearms Permit',
            category: 'FIREARMS',
            holderId: holderPersonId,
            issuerId: issuerOrgId,
            validFrom: '2030-01-01',
            validUntil: '2030-05-01',
          },
          freshUser(investigatorA)
        );
        // On 2030-05-02 (Prague), validUntil 2030-05-01 is EXPIRED even though UTC date is still 2030-05-01!
        assert.equal(expiredLicence.asOfDate, '2030-05-02');
        assert.equal(expiredLicence.effectiveStatus, 'EXPIRED');

        // --- TEST B: Linked Objects & Weapon Ownership != Legal Authority ---
        // Explicitly reject assigning OWNS relationship to a licence
        await assert.rejects(
          async () =>
            controller.addLinkedObject(
              eventA,
              createdLicence.id,
              { targetResourceId: weaponAuthorizedId, relationshipType: 'OWNS' },
              freshUser(investigatorA)
            ),
          BadRequestException
        );

        // Link authorized weapon & public document as investigator
        await controller.addLinkedObject(
          eventA,
          createdLicence.id,
          {
            targetResourceId: weaponAuthorizedId,
            relationshipType: 'AUTHORIZES',
            note: 'Covered duty sidearm',
          },
          freshUser(investigatorA)
        );
        await controller.addLinkedObject(
          eventA,
          createdLicence.id,
          {
            targetResourceId: docPublicId,
            relationshipType: 'SUPPORTED_BY',
            note: 'Qualification record',
          },
          freshUser(investigatorA)
        );

        // Organizer links RESTRICTED weapon and SCENARIO document to the same licence
        await controller.addLinkedObject(
          eventA,
          createdLicence.id,
          {
            targetResourceId: weaponRestrictedLinkedId,
            relationshipType: 'AUTHORIZES',
            note: 'Covert weapon — restricted note',
          },
          freshUser(organizerA)
        );
        await controller.addLinkedObject(
          eventA,
          createdLicence.id,
          {
            targetResourceId: docScenarioId,
            relationshipType: 'SUPPORTED_BY',
            note: 'Scenario-only memo',
          },
          freshUser(organizerA)
        );

        // Investigator dossier check:
        // 1. Sees holder, issuer, public weapon link, public doc link.
        // 2. Does NOT see RESTRICTED linked weapon, SCENARIO doc, or RESTRICTED owned weapon (ZERO LEAK!).
        // 3. Weapon ownership vs authority clearly distinguishes authorized vs unlicensed owned weapon!
        const invDossier = await controller.dossier(
          eventA,
          createdLicence.id,
          freshUser(investigatorA)
        );
        assert.equal(invDossier.holder?.id, holderPersonId);
        assert.equal(invDossier.holder?.label, 'Jan Dvorak');
        assert.equal(invDossier.issuer?.id, issuerOrgId);
        assert.equal(invDossier.issuer?.label, 'Regional Firearms Authority');
        assert.equal(invDossier.authority.hasActiveLegalAuthority, true);
        assert.equal(invDossier.scenarioClock.asOfDate, '2030-05-02');
        assert.equal(invDossier.scenarioClock.timezone, 'Europe/Prague');

        // Linked objects for investigator: ONLY the 2 public links (no restricted/scenario leak!)
        const invLinkedIds = invDossier.linkedObjects.map((item) => item.resource.id).sort();
        assert.deepEqual(invLinkedIds, [docPublicId, weaponAuthorizedId].sort());
        const invDossierJson = JSON.stringify(invDossier);
        assert.equal(invDossierJson.includes('Covert-X'), false);
        assert.equal(invDossierJson.includes('Covert-Y'), false);
        assert.equal(invDossierJson.includes('WPN-SEC001'), false);
        assert.equal(invDossierJson.includes('WPN-SEC002'), false);
        assert.equal(invDossierJson.includes('DOC-SEC001'), false);
        assert.equal(invDossierJson.includes('Classified ExCon Backstory Memo'), false);
        assert.equal(invDossierJson.includes('Covert weapon — restricted note'), false);

        // Ownership vs Authority for investigator: sees 2 visible owned weapons (NOT restricted 3rd!)
        assert.equal(invDossier.holderOwnedWeapons.length, 2);
        const wpnAuthAssessment = invDossier.holderOwnedWeapons.find(
          (w) => w.weaponId === weaponAuthorizedId
        );
        const wpnUnlicensedAssessment = invDossier.holderOwnedWeapons.find(
          (w) => w.weaponId === weaponUnlicensedOwnedId
        );
        assert.equal(wpnAuthAssessment?.authorityAssessment, 'AUTHORIZED_BY_THIS_LICENCE');
        assert.equal(wpnAuthAssessment?.licenceConfersAuthority, true);
        assert.equal(
          wpnUnlicensedAssessment?.authorityAssessment,
          'OWNED_NOT_COVERED_BY_THIS_LICENCE'
        );
        assert.equal(wpnUnlicensedAssessment?.licenceConfersAuthority, false);

        // Organizer DOES see the restricted & scenario records
        const orgDossier = await controller.dossier(
          eventA,
          createdLicence.id,
          freshUser(organizerA)
        );
        assert.equal(orgDossier.linkedObjects.length, 4);
        assert.equal(orgDossier.holderOwnedWeapons.length, 3);

        // --- TEST C: Lifecycle Transitions, Reassignment & Immutable History ---
        // Suspend without reason -> 400
        await assert.rejects(
          async () =>
            controller.transitionStatus(
              eventA,
              createdLicence.id,
              { status: 'SUSPENDED' },
              freshUser(investigatorA)
            ),
          BadRequestException
        );

        // Suspend with valid justification -> immediately revokes active legal authority on weapon!
        const suspendedDossier = await controller.transitionStatus(
          eventA,
          createdLicence.id,
          { status: 'SUSPENDED', reason: 'Pending administrative compliance inspection' },
          freshUser(investigatorA)
        );
        assert.equal(suspendedDossier.licence.status, 'SUSPENDED');
        assert.equal(suspendedDossier.licence.effectiveStatus, 'SUSPENDED');
        assert.equal(suspendedDossier.authority.hasActiveLegalAuthority, false);
        const suspendedWeapon = suspendedDossier.holderOwnedWeapons.find(
          (w) => w.weaponId === weaponAuthorizedId
        );
        assert.equal(suspendedWeapon?.authorityAssessment, 'OWNED_WITHOUT_ACTIVE_AUTHORITY');
        assert.equal(suspendedWeapon?.licenceConfersAuthority, false);

        // Reinstate (SUSPENDED -> ISSUED) with reason
        const reinstatedDossier = await controller.transitionStatus(
          eventA,
          createdLicence.id,
          { status: 'ISSUED', reason: 'Compliance inspection cleared' },
          freshUser(investigatorA)
        );
        assert.equal(reinstatedDossier.licence.status, 'ISSUED');
        assert.equal(reinstatedDossier.authority.hasActiveLegalAuthority, true);

        // Reassign holder & issuer with reason
        const reassignedDossier = await controller.reassignPrincipals(
          eventA,
          createdLicence.id,
          {
            holderId: secondHolderPersonId,
            issuerId: secondIssuerOrgId,
            reason: 'Jurisdiction transferred to Ministry Directorate',
          },
          freshUser(investigatorA)
        );
        assert.equal(reassignedDossier.holder?.id, secondHolderPersonId);
        assert.equal(reassignedDossier.issuer?.id, secondIssuerOrgId);

        // Reject reassigning to self-issuer (issuer == holder)
        await assert.rejects(
          async () =>
            controller.reassignPrincipals(
              eventA,
              createdLicence.id,
              {
                holderId: secondIssuerOrgId,
                reason: 'Invalid self-issue attempt',
              },
              freshUser(investigatorA)
            ),
          BadRequestException
        );

        // Revoke with reason
        const revokedDossier = await controller.transitionStatus(
          eventA,
          createdLicence.id,
          { status: 'REVOKED', reason: 'Material breach of firearm storage conditions' },
          freshUser(investigatorA)
        );
        assert.equal(revokedDossier.licence.status, 'REVOKED');
        assert.equal(revokedDossier.authority.hasActiveLegalAuthority, false);

        // REVOKED cannot be reinstated via transition endpoint OR via PATCH update
        await assert.rejects(
          async () =>
            controller.transitionStatus(
              eventA,
              createdLicence.id,
              { status: 'ISSUED', reason: 'Attempted illegal reinstatement' },
              freshUser(investigatorA)
            ),
          BadRequestException
        );
        await assert.rejects(
          async () =>
            controller.update(
              eventA,
              createdLicence.id,
              { status: 'ISSUED' },
              freshUser(investigatorA)
            ),
          BadRequestException
        );

        // REVOKED licence cannot be reassigned
        await assert.rejects(
          async () =>
            controller.reassignPrincipals(
              eventA,
              createdLicence.id,
              { holderId: holderPersonId, reason: 'Attempt reassign on revoked' },
              freshUser(investigatorA)
            ),
          BadRequestException
        );

        // Archive REVOKED licence -> allowed, and subsequent edits & linking rejected
        const archivedDossier = await controller.transitionStatus(
          eventA,
          createdLicence.id,
          { status: 'ARCHIVED', reason: 'Closed after final determination' },
          freshUser(investigatorA)
        );
        assert.equal(archivedDossier.licence.status, 'ARCHIVED');
        await assert.rejects(
          async () =>
            controller.update(
              eventA,
              createdLicence.id,
              { title: 'Edit archived title' },
              freshUser(investigatorA)
            ),
          BadRequestException
        );
        await assert.rejects(
          async () =>
            controller.addLinkedObject(
              eventA,
              createdLicence.id,
              { targetResourceId: weaponUnlicensedOwnedId, relationshipType: 'RELATED_TO' },
              freshUser(investigatorA)
            ),
          BadRequestException
        );

        // Verify unrelated audit rows sharing resourceType='licence' + resourceId never leak into dossier history
        await tx.insert(auditEvents).values([
          {
            id: generateId(),
            eventId: eventA,
            category: 'admin',
            action: 'admin.internal.note',
            resourceType: 'licence',
            resourceId: createdLicence.id,
            metadata: { reason: 'INTERNAL_ADMIN_SECRET_DO_NOT_LEAK' },
          },
          {
            id: generateId(),
            eventId: eventA,
            category: 'registry',
            action: 'exercise.disruption.triggered',
            resourceType: 'licence',
            resourceId: createdLicence.id,
            metadata: { reason: 'DISRUPTION_CONTROL_SECRET_DO_NOT_LEAK' },
          },
        ]);
        const filteredAuditDossier = await controller.dossier(
          eventA,
          createdLicence.id,
          freshUser(investigatorA)
        );
        const filteredAuditJson = JSON.stringify(filteredAuditDossier.history);
        assert.equal(filteredAuditJson.includes('INTERNAL_ADMIN_SECRET_DO_NOT_LEAK'), false);
        assert.equal(filteredAuditJson.includes('DISRUPTION_CONTROL_SECRET_DO_NOT_LEAK'), false);
        assert.equal(filteredAuditJson.includes('admin.internal.note'), false);
        assert.equal(filteredAuditJson.includes('exercise.disruption.triggered'), false);

        // --- TEST C2: Reassignment principal auth parity, anti-oracle, and fail-closed history redaction ---
        const restrictedHolderId = generateId();
        const scenarioIssuerId = generateId();
        await tx.insert(resources).values([
          {
            id: restrictedHolderId,
            eventId: eventA,
            resourceType: 'person',
            visibility: 'RESTRICTED',
            ownerUserId: organizerA.id,
          },
          {
            id: scenarioIssuerId,
            eventId: eventA,
            resourceType: 'organisation',
            visibility: 'SCENARIO',
            ownerUserId: organizerA.id,
          },
        ]);
        await tx.insert(persons).values({
          id: restrictedHolderId,
          identifier: 'PER-SEC901',
          displayName: 'Covert Witness Alpha',
        });
        await tx.insert(organisations).values({
          id: scenarioIssuerId,
          identifier: 'ORG-SEC901',
          name: 'Covert ExCon Directorate',
        });

        // Investigator cannot reassign to a RESTRICTED holder or SCENARIO issuer -> 403
        await assert.rejects(
          async () =>
            controller.reassignPrincipals(
              eventA,
              futureLicence.id,
              { holderId: restrictedHolderId, reason: 'Attempt assign restricted holder' },
              freshUser(investigatorA)
            ),
          ForbiddenException
        );
        await assert.rejects(
          async () =>
            controller.reassignPrincipals(
              eventA,
              futureLicence.id,
              { issuerId: scenarioIssuerId, reason: 'Attempt assign scenario issuer' },
              freshUser(investigatorA)
            ),
          ForbiddenException
        );

        // Organizer assigns RESTRICTED holder to futureLicence with sensitive reason
        const orgRestrictedReassign = await controller.reassignPrincipals(
          eventA,
          futureLicence.id,
          {
            holderId: restrictedHolderId,
            reason: 'Confidential witness protection transfer',
          },
          freshUser(organizerA)
        );
        assert.equal(orgRestrictedReassign.holder?.id, restrictedHolderId);
        assert.ok(
          orgRestrictedReassign.history.some(
            (h) =>
              h.action === 'registry.licence.reassigned' &&
              h.reason === 'Confidential witness protection transfer'
          )
        );

        // Investigator cannot overwrite an existing RESTRICTED holder -> 403 (must authorize existing edge!)
        await assert.rejects(
          async () =>
            controller.reassignPrincipals(
              eventA,
              futureLicence.id,
              { holderId: secondHolderPersonId, reason: 'Attempt overwrite restricted holder' },
              freshUser(investigatorA)
            ),
          ForbiddenException
        );

        // Investigator probing the hidden RESTRICTED holder UUID gets 403 (NOT 400 "already assigned" oracle!)
        await assert.rejects(
          async () =>
            controller.reassignPrincipals(
              eventA,
              futureLicence.id,
              { holderId: restrictedHolderId, reason: 'Probe hidden holder UUID' },
              freshUser(investigatorA)
            ),
          ForbiddenException
        );

        // Investigator dossier omits restricted holder AND completely omits the reassignment history row + reason
        const invFutureDossier1 = await controller.dossier(
          eventA,
          futureLicence.id,
          freshUser(investigatorA)
        );
        assert.equal(invFutureDossier1.holder, null);
        assert.equal(
          invFutureDossier1.history.some((h) => h.action === 'registry.licence.reassigned'),
          false
        );
        const invFutureJson1 = JSON.stringify(invFutureDossier1);
        assert.equal(invFutureJson1.includes('Covert Witness Alpha'), false);
        assert.equal(invFutureJson1.includes('PER-SEC901'), false);
        assert.equal(invFutureJson1.includes(restrictedHolderId), false);
        assert.equal(invFutureJson1.includes('Confidential witness protection transfer'), false);

        // Even after organizer reassigns back from RESTRICTED holder to an EVENT holder,
        // investigator STILL does not see either reassignment row referencing the RESTRICTED previousHolderId
        await controller.reassignPrincipals(
          eventA,
          futureLicence.id,
          {
            holderId: secondHolderPersonId,
            reason: 'Covert phase concluded for witness',
          },
          freshUser(organizerA)
        );
        const invFutureDossier2 = await controller.dossier(
          eventA,
          futureLicence.id,
          freshUser(investigatorA)
        );
        assert.equal(invFutureDossier2.holder?.id, secondHolderPersonId);
        assert.equal(
          invFutureDossier2.history.some((h) => h.action === 'registry.licence.reassigned'),
          false
        );
        const invFutureJson2 = JSON.stringify(invFutureDossier2);
        assert.equal(invFutureJson2.includes('Covert phase concluded for witness'), false);
        assert.equal(invFutureJson2.includes('Covert Witness Alpha'), false);
        assert.equal(invFutureJson2.includes(restrictedHolderId), false);

        // Verify chronological immutable audit & activity history
        const historyActions = archivedDossier.history.map((h) => h.action);
        assert.ok(historyActions.includes('registry.licence.created'));
        assert.ok(historyActions.includes('registry.licence.linked'));
        assert.ok(historyActions.includes('registry.licence.suspended'));
        assert.ok(historyActions.includes('registry.licence.reinstated'));
        assert.ok(historyActions.includes('registry.licence.reassigned'));
        assert.ok(historyActions.includes('registry.licence.revoked'));
        assert.ok(historyActions.includes('registry.licence.archived'));

        // Verify activity_events were also recorded for the licence
        const licenceActivityRows = await tx
          .select()
          .from(activityEvents)
          .where(
            and(
              eq(activityEvents.eventId, eventA),
              eq(activityEvents.resourceId, createdLicence.id)
            )
          );
        assert.ok(licenceActivityRows.length >= 6);

        // Verify audit_events table has immutable records
        const licenceAuditRows = await tx
          .select()
          .from(auditEvents)
          .where(
            and(
              eq(auditEvents.eventId, eventA),
              eq(auditEvents.resourceType, 'licence'),
              eq(auditEvents.resourceId, createdLicence.id)
            )
          );
        assert.ok(licenceAuditRows.length >= 7);

        // Negative auth checks on dossier/update/transition/reassign/links
        for (const denied of [noPermA, foreignB, disabledA]) {
          await assert.rejects(
            async () => controller.dossier(eventA, createdLicence.id, freshUser(denied)),
            ForbiddenException
          );
          await assert.rejects(
            async () => controller.list(eventA, { limit: '25', offset: '0' }, freshUser(denied)),
            ForbiddenException
          );
        }
        await assert.rejects(
          async () =>
            controller.transitionStatus(
              eventA,
              futureLicence.id,
              { status: 'SUSPENDED', reason: 'Observer cannot suspend' },
              freshUser(readOnlyA)
            ),
          ForbiddenException
        );

        // --- TEST C3: Renewal, expiringSoon flag, and audited unlinkObject ---
        const renewedSoonDossier = await controller.renew(
          eventA,
          expiredLicence.id,
          { validUntil: '2030-05-20', reason: 'Temporary 18-day renewal pending audit' },
          freshUser(investigatorA)
        );
        assert.equal(renewedSoonDossier.licence.effectiveStatus, 'VALID');
        assert.equal(renewedSoonDossier.licence.expiringSoon, true);
        assert.ok(
          renewedSoonDossier.history.some(
            (h) =>
              h.action === 'registry.licence.renewed' &&
              h.reason === 'Temporary 18-day renewal pending audit'
          )
        );
        const renewedLongDossier = await controller.renew(
          eventA,
          expiredLicence.id,
          { validUntil: '2031-12-31', reason: 'Full annual renewal' },
          freshUser(investigatorA)
        );
        assert.equal(renewedLongDossier.licence.expiringSoon, false);

        await assert.rejects(
          async () =>
            controller.renew(
              eventA,
              createdLicence.id,
              { validUntil: '2032-01-01', reason: 'Cannot renew archived' },
              freshUser(organizerA)
            ),
          BadRequestException
        );
        await assert.rejects(
          async () =>
            controller.renew(
              eventA,
              expiredLicence.id,
              { validUntil: '2032-01-01', reason: 'Observer cannot renew' },
              freshUser(readOnlyA)
            ),
          ForbiddenException
        );

        const docLinkedDossier = await controller.addLinkedObject(
          eventA,
          expiredLicence.id,
          { targetResourceId: docPublicId, relationshipType: 'SUPPORTED_BY', note: 'Attach supporting dossier' },
          freshUser(investigatorA)
        );
        assert.equal(docLinkedDossier.linkedObjects.length, 1);
        const linkedRelId = docLinkedDossier.linkedObjects[0]!.relationshipId;

        if (docLinkedDossier.holder?.relationshipId) {
          await assert.rejects(
            async () =>
              controller.unlinkObject(
                eventA,
                expiredLicence.id,
                docLinkedDossier.holder!.relationshipId,
                freshUser(organizerA)
              ),
            BadRequestException
          );
        }
        await assert.rejects(
          async () =>
            controller.unlinkObject(eventA, expiredLicence.id, linkedRelId, freshUser(readOnlyA)),
          ForbiddenException
        );
        const unlinkedDossier = await controller.unlinkObject(
          eventA,
          expiredLicence.id,
          linkedRelId,
          freshUser(investigatorA)
        );
        assert.equal(unlinkedDossier.linkedObjects.length, 0);
        assert.ok(
          unlinkedDossier.history.some((h) => h.action === 'registry.licence.object_unlinked')
        );

        // --- TEST D: Bounded Pagination across 80+ Seeded Licences (Zero Leak!) ---
        const baseTs = Date.now() - 1_000_000;
        const seededEventVisibleIds = new Set<string>([
          createdLicence.id,
          futureLicence.id,
          expiredLicence.id,
        ]);
        const seededHiddenIds = new Set<string>();
        const resBatch: Array<typeof resources.$inferInsert> = [];
        const licBatch: Array<typeof licences.$inferInsert> = [];

        // 57 more EVENT licences (+3 above = 60 visible), 12 RESTRICTED, 8 SCENARIO in eventA + 10 in eventB
        for (let i = 0; i < 77; i++) {
          const lid = generateId();
          const vis = i < 57 ? 'EVENT' : i < 69 ? 'RESTRICTED' : 'SCENARIO';
          const createdAt = new Date(baseTs + i * 1000);
          resBatch.push({
            id: lid,
            eventId: eventA,
            resourceType: 'licence',
            visibility: vis,
            ownerUserId: vis === 'EVENT' ? null : organizerA.id,
            createdAt,
            updatedAt: createdAt,
          });
          licBatch.push({
            id: lid,
            identifier: `LIC-PAG${String(i + 1).padStart(4, '0')}`,
            title: `Seeded Licence ${String(i + 1).padStart(3, '0')}`,
            category: i % 2 === 0 ? 'DRIVING' : 'SECURITY',
            licenceNumber: `PAG-${String(i + 1).padStart(4, '0')}`,
            validFrom: '2030-01-01',
            validUntil: '2030-12-31',
            status: i % 5 === 0 ? 'SUSPENDED' : 'ISSUED',
            provenance: 'SYNTHETIC',
            createdAt,
            updatedAt: createdAt,
          });
          if (vis === 'EVENT') seededEventVisibleIds.add(lid);
          else seededHiddenIds.add(lid);
        }
        for (let i = 0; i < 10; i++) {
          const lid = generateId();
          seededHiddenIds.add(lid);
          resBatch.push({
            id: lid,
            eventId: eventB,
            resourceType: 'licence',
            visibility: 'EVENT',
          });
          licBatch.push({
            id: lid,
            identifier: `LIC-FOR${String(i + 1).padStart(4, '0')}`,
            title: `Foreign Event Licence ${i + 1}`,
            category: 'DRIVING',
            validFrom: '2030-01-01',
            status: 'ISSUED',
            provenance: 'SYNTHETIC',
          });
        }
        await tx.insert(resources).values(resBatch);
        await tx.insert(licences).values(licBatch);

        // Traverse ALL pages as investigatorA (limit=25) -> 60 exact visible, 0 duplicates, 0 leaks!
        const seenIds: string[] = [];
        let cursorOffset = 0;
        let pageCount = 0;
        while (true) {
          const page = await controller.list(
            eventA,
            { limit: '25', offset: String(cursorOffset) },
            freshUser(investigatorA)
          );
          assert.equal(page.total, 60);
          pageCount++;
          for (const item of page.items) {
            assert.equal(seededHiddenIds.has(item.id), false, 'Hidden or foreign licence leaked!');
            seenIds.push(item.id);
          }
          if (!page.hasMore) {
            assert.equal(page.nextOffset, null);
            break;
          }
          assert.equal(page.nextOffset, cursorOffset + page.items.length);
          cursorOffset = page.nextOffset!;
        }
        assert.equal(pageCount, 3);
        assert.equal(seenIds.length, 60);
        assert.equal(new Set(seenIds).size, 60);
        assert.deepEqual(seenIds.slice().sort(), Array.from(seededEventVisibleIds).sort());

        // Filter by category=FIREARMS returns ONLY the 3 firearms licences created earlier
        const firearmsPage = await controller.list(
          eventA,
          { category: 'FIREARMS', limit: '50', offset: '0' },
          freshUser(investigatorA)
        );
        assert.equal(firearmsPage.total, 3);
        assert.equal(firearmsPage.items.length, 3);

        // Organizer sees 60 EVENT + 12 owned RESTRICTED + 8 SCENARIO = 80 licences in eventA (still zero foreign eventB!)
        const organizerPage = await controller.list(
          eventA,
          { limit: '200', offset: '0' },
          freshUser(organizerA)
        );
        assert.equal(organizerPage.total, 80);
        assert.equal(organizerPage.items.length, 80);

        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    } finally {
      await closeDatabaseConnection();
    }
  }
);
