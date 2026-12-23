import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { eq, and } from 'drizzle-orm';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  getDbClient,
  closeDatabaseConnection,
  events,
  users,
  organizationalUnits,
  eventMemberships,
  membershipUnitAssignments,
  roles,
  rolePermissions,
  roleAssignments,
  resources,
  resourceAccessControl,
  courtDisclosures,
  evidence,
  documents,
  forensicAnalyses,
  analysisReportRevisions,
  labAnalyses,
  notifications,
  auditEvents,
  MembershipStatus,
  ResourceVisibility,
} from '@cyris/db';
import { generateId, Permissions, PermissionScopes, type PermissionKey } from '@cyris/shared';
import type { AuthenticatedUser } from '../auth/session.service.js';
import { AuthorizationService } from '../authorization/authorization.service.js';
import { ResourceAccessService } from '../resources/resource-access.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ActivityService } from '../resources/activity.service.js';
import { ResourceService } from '../resources/resource.service.js';
import { IdentifierAllocatorService } from '../resources/identifier-allocator.service.js';
import { CourtService } from './court.service.js';
import { CourtController } from './court.controller.js';
import { CourtRequestsService } from './court-requests.service.js';
import { listCourtWork } from './court-work.js';
import { requireVerifiedIsolatedDatabase } from '../../regression/isolated-postgres-harness.js';

const dbUrl = requireVerifiedIsolatedDatabase();

test(
  'Justice & Legal Workflows: role separation, controlled disclosure, request delivery, revocation & batched court-work ACLs against real PostgreSQL',
  { skip: !dbUrl && 'Requires verified isolated PostgreSQL (CYRIS_TEST_DATABASE_URL + CYRIS_TEST_DATABASE_ISOLATED=true)' },
  async (t) => {
    const db = getDbClient({ url: dbUrl!, max: 5 });
    const database = { client: db } as any;
    const authz = new AuthorizationService(database);
    const access = new ResourceAccessService(database, authz);
    const audit = new AuditService(database);
    const activity = new ActivityService(database, authz, access);
    const searchIndexer = {
      requestReindex: async () => undefined,
      requestRelationshipReindex: async () => undefined,
    } as any;
    const resourceService = new ResourceService(database, audit, activity, searchIndexer);
    const allocator = new IdentifierAllocatorService(database);
    const courtRequestsService = new CourtRequestsService(database, authz, access, audit);
    const courtService = new CourtService(
      database,
      audit,
      activity,
      resourceService,
      access,
      allocator,
      courtRequestsService
    );
    const courtController = new CourtController(courtService);

    const eventA = generateId();
    const eventB = generateId();
    const unitProsecutionA = generateId();
    const unitCourtA = generateId();
    const unitDefenceA = generateId();
    const unitForensicsA = generateId();
    const unitForeignB = generateId();

    const makeUser = (label: string): AuthenticatedUser => {
      const id = generateId();
      return {
        id,
        email: `${id}@cyris.test`,
        displayName: label,
        status: 'ACTIVE',
      };
    };

    const prosecutor = makeUser('Prosecutor Novak');
    const prosecutorTeammate = makeUser('Prosecutor Teammate Horak');
    const judge = makeUser('Judge Svobodova');
    const defence = makeUser('Defence Counsel Dvorak');
    const specialist = makeUser('Forensic Specialist Kral');
    const organizer = makeUser('Exercise Organizer Marek');
    const nonLegal = makeUser('Logistics Operator');
    const foreignJudge = makeUser('Foreign Event Judge');
    const allUsers = [prosecutor, prosecutorTeammate, judge, defence, specialist, organizer, nonLegal, foreignJudge];

    const memberships = new Map<string, string>();

    const seedMemberWithRole = async (
      eventId: string,
      user: AuthenticatedUser,
      unitId: string,
      roleSlug: string,
      roleName: string,
      perms: PermissionKey[]
    ) => {
      const membershipId = generateId();
      await db.insert(eventMemberships).values({
        id: membershipId,
        eventId,
        userId: user.id,
        status: MembershipStatus.ACTIVE,
      });
      await db.insert(membershipUnitAssignments).values({
        id: generateId(),
        membershipId,
        unitId,
      });
      const roleId = generateId();
      await db.insert(roles).values({
        id: roleId,
        eventId,
        slug: roleSlug,
        name: roleName,
      });
      if (perms.length > 0) {
        await db.insert(rolePermissions).values(
          perms.map((permissionKey) => ({
            id: generateId(),
            roleId,
            permissionKey,
            scope: PermissionScopes.EVENT,
          }))
        );
      }
      await db.insert(roleAssignments).values({
        id: generateId(),
        roleId,
        membershipId,
      });
      memberships.set(`${eventId}:${user.id}`, membershipId);
    };

    try {
      await db.insert(users).values(
        allUsers.map((u) => ({
          id: u.id,
          email: u.email,
          displayName: u.displayName,
          status: 'ACTIVE',
        }))
      );
      await db.insert(events).values([
        { id: eventA, name: 'DOM-04 Legal Exercise A', slug: `dom04-a-${eventA}` },
        { id: eventB, name: 'DOM-04 Legal Exercise B', slug: `dom04-b-${eventB}` },
      ]);
      await db.insert(organizationalUnits).values([
        { id: unitProsecutionA, eventId: eventA, name: 'Prosecution Office', slug: 'prosecution' },
        { id: unitCourtA, eventId: eventA, name: 'Judicial Panel', slug: 'soudni-senat' },
        { id: unitDefenceA, eventId: eventA, name: 'Defence Counsel', slug: 'defence' },
        { id: unitForensicsA, eventId: eventA, name: 'Digital Forensics Team', slug: 'forensics' },
        { id: unitForeignB, eventId: eventB, name: 'Foreign Judicial Panel', slug: 'foreign-court' },
      ]);

      // Canonical Prosecutor (no COURT_DECISION_CREATE, no COURT_HEARING_MANAGE, no COURT_EXHIBIT_DECIDE, no COURT_UPDATE)
      await seedMemberWithRole(eventA, prosecutor, unitProsecutionA, 'statni-zastupce', 'Státní zástupce', [
        Permissions.EVENT_READ,
        Permissions.COURT_READ,
        Permissions.COURT_CREATE,
        Permissions.COURT_CHARGE_MANAGE,
        Permissions.COURT_FILING_READ,
        Permissions.COURT_FILING_CREATE,
        Permissions.COURT_EXHIBIT_READ,
        Permissions.COURT_EXHIBIT_SUBMIT,
        Permissions.COURT_DECISION_READ,
        Permissions.COURT_REQUEST_READ,
        Permissions.COURT_REQUEST_CREATE,
        Permissions.DOCUMENT_READ,
        Permissions.DOCUMENT_CREATE,
        Permissions.CASE_READ,
        Permissions.EVIDENCE_READ,
        Permissions.FORENSICS_READ,
        Permissions.LAB_READ,
        Permissions.REGISTRY_READ,
      ]);

      // Canonical Judge (no COURT_CHARGE_MANAGE, no COURT_CREATE, no COURT_FILING_CREATE)
      await seedMemberWithRole(eventA, judge, unitCourtA, 'soudce', 'Soudce / Senát', [
        Permissions.EVENT_READ,
        Permissions.COURT_READ,
        Permissions.COURT_UPDATE,
        Permissions.COURT_EXHIBIT_READ,
        Permissions.COURT_EXHIBIT_DECIDE,
        Permissions.COURT_HEARING_MANAGE,
        Permissions.COURT_FILING_READ,
        Permissions.COURT_DECISION_READ,
        Permissions.COURT_DECISION_CREATE,
        Permissions.COURT_REQUEST_READ,
        Permissions.COURT_REQUEST_CREATE,
        Permissions.COURT_REQUEST_RESPOND,
        Permissions.DOCUMENT_READ,
        Permissions.CASE_READ,
        Permissions.EVIDENCE_READ,
        Permissions.FORENSICS_READ,
        Permissions.REGISTRY_READ,
      ]);

      // Canonical Defence Counsel (no COURT_CHARGE_MANAGE, no COURT_DECISION_CREATE, no COURT_EXHIBIT_DECIDE, no COURT_HEARING_MANAGE, no COURT_CREATE, no COURT_UPDATE)
      await seedMemberWithRole(eventA, defence, unitDefenceA, 'obhajce', 'Obhájce / Defence Counsel', [
        Permissions.EVENT_READ,
        Permissions.COURT_READ,
        Permissions.COURT_EXHIBIT_READ,
        Permissions.COURT_FILING_READ,
        Permissions.COURT_FILING_CREATE,
        Permissions.COURT_DECISION_READ,
        Permissions.COURT_REQUEST_READ,
        Permissions.COURT_REQUEST_CREATE,
        Permissions.DOCUMENT_READ,
        Permissions.DOCUMENT_CREATE,
        Permissions.EVIDENCE_READ,
        Permissions.FORENSICS_READ,
        Permissions.REGISTRY_READ,
      ]);

      // Canonical Specialist Responder (NO COURT_EXHIBIT_READ, NO COURT_FILING_READ, NO COURT_DECISION_READ)
      await seedMemberWithRole(eventA, specialist, unitForensicsA, 'legal-expert-liaison', 'Znalec / spojka', [
        Permissions.EVENT_READ,
        Permissions.COURT_READ,
        Permissions.COURT_REQUEST_READ,
        Permissions.COURT_REQUEST_RESPOND,
        Permissions.DOCUMENT_READ,
        Permissions.EVIDENCE_READ,
        Permissions.FORENSICS_READ,
        Permissions.LAB_READ,
        Permissions.REGISTRY_READ,
      ]);

      // Non-legal participant (no court permissions at all)
      await seedMemberWithRole(eventA, nonLegal, unitForensicsA, 'team-member', 'Team Member', [
        Permissions.EVENT_READ,
        Permissions.UNIT_READ,
      ]);

      // Prosecutor teammate in SAME owningUnitId (unitProsecutionA) with court exhibit submit & evidence read
      await seedMemberWithRole(eventA, prosecutorTeammate, unitProsecutionA, 'prosecution-teammate', 'Státní zastupitelství – kolega', [
        Permissions.EVENT_READ,
        Permissions.COURT_READ,
        Permissions.COURT_EXHIBIT_READ,
        Permissions.COURT_EXHIBIT_SUBMIT,
        Permissions.EVIDENCE_READ,
      ]);

      // Exercise organizer with SCENARIO_READ + court disclosure authority
      await seedMemberWithRole(eventA, organizer, unitCourtA, 'exercise-organizer-test', 'Exercise Organizer', [
        Permissions.EVENT_READ,
        Permissions.COURT_READ,
        Permissions.COURT_EXHIBIT_READ,
        Permissions.COURT_EXHIBIT_SUBMIT,
        Permissions.EVIDENCE_READ,
        Permissions.SCENARIO_READ,
      ]);

      // Foreign-event judge/prosecutor (full court permissions in Event B ONLY)
      await seedMemberWithRole(eventB, foreignJudge, unitForeignB, 'foreign-legal', 'Foreign Legal', [
        Permissions.EVENT_READ,
        Permissions.COURT_READ,
        Permissions.COURT_CREATE,
        Permissions.COURT_UPDATE,
        Permissions.COURT_CHARGE_MANAGE,
        Permissions.COURT_EXHIBIT_READ,
        Permissions.COURT_EXHIBIT_SUBMIT,
        Permissions.COURT_EXHIBIT_DECIDE,
        Permissions.COURT_HEARING_MANAGE,
        Permissions.COURT_FILING_READ,
        Permissions.COURT_FILING_CREATE,
        Permissions.COURT_DECISION_READ,
        Permissions.COURT_DECISION_CREATE,
        Permissions.COURT_REQUEST_READ,
        Permissions.COURT_REQUEST_CREATE,
        Permissions.COURT_REQUEST_RESPOND,
        Permissions.EVIDENCE_READ,
        Permissions.DOCUMENT_READ,
      ]);

      // Seed operational resources in Event A
      const evPublic = generateId();
      const evRestrictedA = generateId();
      const evRestrictedB = generateId();
      const evScenario = generateId();
      const docIndictment = generateId();
      const docDefenceBrief = generateId();
      const docProsecutorDraftRestricted = generateId();
      const forensicDraft = generateId();
      const forensicApprovedRestricted = generateId();
      const labDraft = generateId();

      await db.insert(resources).values([
        { id: evPublic, eventId: eventA, resourceType: 'evidence', visibility: ResourceVisibility.EVENT, ownerUserId: prosecutor.id },
        { id: evRestrictedA, eventId: eventA, resourceType: 'evidence', visibility: ResourceVisibility.RESTRICTED, ownerUserId: prosecutor.id, owningUnitId: unitProsecutionA },
        { id: evRestrictedB, eventId: eventA, resourceType: 'evidence', visibility: ResourceVisibility.RESTRICTED, ownerUserId: prosecutor.id, owningUnitId: unitProsecutionA },
        { id: evScenario, eventId: eventA, resourceType: 'evidence', visibility: ResourceVisibility.SCENARIO, ownerUserId: prosecutor.id },
        { id: docIndictment, eventId: eventA, resourceType: 'document', visibility: ResourceVisibility.EVENT, ownerUserId: prosecutor.id },
        { id: docDefenceBrief, eventId: eventA, resourceType: 'document', visibility: ResourceVisibility.EVENT, ownerUserId: defence.id },
        { id: docProsecutorDraftRestricted, eventId: eventA, resourceType: 'document', visibility: ResourceVisibility.RESTRICTED, ownerUserId: prosecutor.id, owningUnitId: unitProsecutionA },
        { id: forensicDraft, eventId: eventA, resourceType: 'forensic_analysis', visibility: ResourceVisibility.UNIT, ownerUserId: specialist.id, owningUnitId: unitForensicsA },
        { id: forensicApprovedRestricted, eventId: eventA, resourceType: 'forensic_analysis', visibility: ResourceVisibility.RESTRICTED, ownerUserId: specialist.id, owningUnitId: unitForensicsA },
        { id: labDraft, eventId: eventA, resourceType: 'lab_analysis', visibility: ResourceVisibility.UNIT, ownerUserId: specialist.id, owningUnitId: unitForensicsA },
      ]);

      await db.insert(evidence).values([
        { id: evPublic, evidenceNumber: 'E-PUB-01', title: 'Public Seized Router', description: 'Router collected at site', evidenceType: 'hardware', currentHolderId: prosecutor.id },
        { id: evRestrictedA, evidenceNumber: 'E-REST-A', title: 'Restricted Witness Intercept A', description: 'Classified intercept A', evidenceType: 'digital', currentHolderId: prosecutor.id },
        { id: evRestrictedB, evidenceNumber: 'E-REST-B', title: 'Restricted Undisclosed Source B', description: 'Classified source B', evidenceType: 'digital', currentHolderId: prosecutor.id },
        { id: evScenario, evidenceNumber: 'E-SCEN-01', title: 'Scenario Hidden Inject Item', description: 'Secret scenario truth', evidenceType: 'document', currentHolderId: prosecutor.id },
      ]);

      await db.insert(documents).values([
        {
          id: docIndictment,
          eventId: eventA,
          documentNumber: 'DOC-IND-01',
          title: 'Formal Indictment Filing',
          documentType: 'LEGAL_FILING',
          originalFilename: 'indictment.pdf',
          mimeType: 'application/pdf',
          byteSize: 1024,
          objectKey: `test/${docIndictment}.pdf`,
          sha256: 'a'.repeat(64),
          uploadedByUserId: prosecutor.id,
        },
        {
          id: docDefenceBrief,
          eventId: eventA,
          documentNumber: 'DOC-DEF-01',
          title: 'Defence Procedural Brief',
          documentType: 'LEGAL_FILING',
          originalFilename: 'defence-brief.pdf',
          mimeType: 'application/pdf',
          byteSize: 1024,
          objectKey: `test/${docDefenceBrief}.pdf`,
          sha256: 'b'.repeat(64),
          uploadedByUserId: defence.id,
        },
        {
          id: docProsecutorDraftRestricted,
          eventId: eventA,
          documentNumber: 'DOC-DRAFT-01',
          title: 'Undisclosed Prosecutor Strategy Draft',
          documentType: 'MEMO',
          originalFilename: 'prosecutor-draft.pdf',
          mimeType: 'application/pdf',
          byteSize: 1024,
          objectKey: `test/${docProsecutorDraftRestricted}.pdf`,
          sha256: 'c'.repeat(64),
          uploadedByUserId: prosecutor.id,
        },
      ]);

      const approvedAt = new Date();
      await db.insert(forensicAnalyses).values([
        { id: forensicDraft, eventId: eventA, analysisNumber: 'FOR-DRAFT-01', status: 'IN_PROGRESS', conclusion: 'Unapproved forensic draft' },
        { id: forensicApprovedRestricted, eventId: eventA, analysisNumber: 'FOR-APPR-01', status: 'APPROVED', approvedAt, conclusion: 'Approved forensic finding' },
      ]);
      await db.insert(analysisReportRevisions).values({
        eventId: eventA,
        analysisType: 'forensic_analysis',
        analysisId: forensicApprovedRestricted,
        revisionNumber: 1,
        status: 'ACTIVE',
        approvedByUserId: specialist.id,
        approvedAt,
        snapshot: { analysisNumber: 'FOR-APPR-01', conclusion: 'Approved forensic finding' },
      });

      await db.insert(labAnalyses).values([
        { id: labDraft, analysisNumber: 'LAB-DRAFT-01', status: 'COMPLETED', requestedByUserId: prosecutor.id, analysisType: 'chemical', findings: 'Unapproved lab draft' },
      ]);

      let courtCaseId = '';
      let chargeId = '';
      let publicExhibitId = '';

      // 1. Prosecutor role separation
      await t.test('1. Prosecutor manages charges/filings and is denied judicial decisions, hearings, exhibit rulings & status updates', async () => {
        const created = await courtController.createCase(
          eventA,
          { title: 'State v. Cyber Syndicate (Simulation)', summary: 'Simulated criminal proceedings' },
          prosecutor
        );
        courtCaseId = created.id;
        assert.match(created.courtCaseNumber, /^CRT-/);

        const charge = await courtController.createCharge(
          eventA,
          courtCaseId,
          { code: 'SIM-§230', title: 'Unauthorized Network Intrusion', description: 'Simulated unauthorized intrusion into power grid testbed.' },
          prosecutor
        );
        chargeId = charge.id;
        assert.equal(charge.status, 'FILED');

        const indictmentFiling = await courtController.createFiling(
          eventA,
          courtCaseId,
          { documentId: docIndictment, filingType: 'INDICTMENT' },
          prosecutor
        );
        assert.equal(indictmentFiling.filingType, 'INDICTMENT');

        // Prosecutor submits both public exhibit AND restricted exhibits (does NOT auto-disclose restricted ones!)
        const pubEx = await courtController.submitExhibit(eventA, courtCaseId, { evidenceId: evPublic }, prosecutor);
        publicExhibitId = pubEx.id;
        await courtController.submitExhibit(eventA, courtCaseId, { evidenceId: evRestrictedA }, prosecutor);
        await courtController.submitExhibit(eventA, courtCaseId, { evidenceId: evRestrictedB }, prosecutor);

        // Prosecutor can also file a restricted strategy draft only readable by prosecutor
        await courtController.createFiling(
          eventA,
          courtCaseId,
          { documentId: docProsecutorDraftRestricted, filingType: 'MOTION' },
          prosecutor
        );

        // Prosecutor DENIED judicial actions
        await assert.rejects(
          courtController.createDecision(
            eventA,
            courtCaseId,
            { decisionType: 'VERDICT_CONVICTION', summary: 'Prosecutor must not convict' },
            prosecutor
          ),
          ForbiddenException
        );
        await assert.rejects(
          courtController.decideExhibit(
            eventA,
            courtCaseId,
            publicExhibitId,
            { status: 'ADMITTED', decisionReason: 'Prosecutor cannot rule on admissibility' },
            prosecutor
          ),
          ForbiddenException
        );
        await assert.rejects(
          courtController.createHearing(
            eventA,
            courtCaseId,
            { title: 'Unauthorized hearing', scheduledAt: new Date(Date.now() + 3600_000).toISOString() },
            prosecutor
          ),
          ForbiddenException
        );
        await assert.rejects(
          courtController.updateStatus(eventA, courtCaseId, { status: 'ACTIVE' }, prosecutor),
          ForbiddenException
        );
        await assert.rejects(
          courtController.updateChargeStatus(eventA, courtCaseId, chargeId, { status: 'CONVICTED' }, prosecutor),
          ForbiddenException
        );
        await assert.rejects(
          courtController.createFiling(eventA, courtCaseId, { documentId: docIndictment, filingType: 'JUDGMENT' }, prosecutor),
          ForbiddenException
        );
      });

      // 2. Judge role separation
      await t.test('2. Judge schedules hearings, rules on exhibits & issues decisions, and is denied prosecutorial charge/filing mutations', async () => {
        await assert.rejects(
          courtController.createCharge(
            eventA,
            courtCaseId,
            { title: 'Judge-authored charge', description: 'Judges must not author prosecution charges' },
            judge
          ),
          ForbiddenException
        );
        await assert.rejects(
          courtController.createFiling(
            eventA,
            courtCaseId,
            { documentId: docIndictment, filingType: 'INDICTMENT' },
            judge
          ),
          ForbiddenException
        );

        await courtController.updateStatus(eventA, courtCaseId, { status: 'ACTIVE' }, judge);
        const hearing = await courtController.createHearing(
          eventA,
          courtCaseId,
          { title: 'Main Evidentiary Hearing', scheduledAt: new Date(Date.now() + 7200_000).toISOString() },
          judge
        );
        const started = await courtController.updateHearingStatus(
          eventA,
          courtCaseId,
          hearing.id,
          { status: 'IN_SESSION', notes: 'All parties present' },
          judge
        );
        assert.equal(started.status, 'IN_SESSION');

        const admitted = await courtController.decideExhibit(
          eventA,
          courtCaseId,
          publicExhibitId,
          { status: 'ADMITTED', decisionReason: 'Chain of custody verified' },
          judge
        );
        assert.equal(admitted.status, 'ADMITTED');

        const order = await courtController.createDecision(
          eventA,
          courtCaseId,
          { decisionType: 'INTERLOCUTORY_ORDER', summary: 'Proceed to evidentiary review' },
          judge
        );
        assert.equal(order.decisionType, 'INTERLOCUTORY_ORDER');

        const admittedCharge = await courtController.updateChargeStatus(
          eventA,
          courtCaseId,
          chargeId,
          { status: 'ADMITTED' },
          judge
        );
        assert.equal(admittedCharge.status, 'ADMITTED');

        // Prosecutor MUST be denied reverting a Judge's charge disposition (ADMITTED/CONVICTED) back to FILED!
        await assert.rejects(
          courtController.updateChargeStatus(eventA, courtCaseId, chargeId, { status: 'FILED' }, prosecutor),
          ForbiddenException
        );
      });

      // 3. Defence role separation + strict isolation from undisclosed restricted records & Specialist sub-resource gating
      await t.test('3. Defence submits defence brief and strictly cannot see undisclosed restricted evidence, drafts, or prosecutor/judicial mutations', async () => {
        const defenceFiling = await courtController.createFiling(
          eventA,
          courtCaseId,
          { documentId: docDefenceBrief, filingType: 'DEFENCE_BRIEF' },
          defence
        );
        assert.equal(defenceFiling.filingType, 'DEFENCE_BRIEF');

        // Defence DENIED prosecutorial & judicial actions
        await assert.rejects(
          courtController.createCharge(
            eventA,
            courtCaseId,
            { title: 'Defence charge', description: 'Not permitted' },
            defence
          ),
          ForbiddenException
        );
        await assert.rejects(
          courtController.createFiling(
            eventA,
            courtCaseId,
            { documentId: docDefenceBrief, filingType: 'INDICTMENT' },
            defence
          ),
          ForbiddenException
        );
        await assert.rejects(
          courtController.createFiling(
            eventA,
            courtCaseId,
            { documentId: docDefenceBrief, filingType: 'ORDER' },
            defence
          ),
          ForbiddenException
        );
        await assert.rejects(
          courtController.createDecision(
            eventA,
            courtCaseId,
            { decisionType: 'DISMISSAL', summary: 'Defence cannot dismiss' },
            defence
          ),
          ForbiddenException
        );
        await assert.rejects(
          courtController.decideExhibit(
            eventA,
            courtCaseId,
            publicExhibitId,
            { status: 'EXCLUDED', decisionReason: 'Defence cannot rule' },
            defence
          ),
          ForbiddenException
        );

        // Defence sees ONLY public exhibit & readable filings — NEVER restricted exhibits or prosecutor's restricted draft!
        const defenceDetail = await courtController.getDetail(eventA, courtCaseId, defence);
        assert.deepEqual(
          defenceDetail.exhibits.map((e) => e.evidenceId),
          [evPublic],
          'Defence must NOT see undisclosed RESTRICTED exhibits'
        );
        assert.ok(
          !defenceDetail.filings.some((f) => f.documentId === docProsecutorDraftRestricted),
          'Defence must NOT see undisclosed RESTRICTED prosecutor draft'
        );
        assert.ok(
          defenceDetail.filings.some((f) => f.documentId === docDefenceBrief),
          'Defence sees own filing'
        );

        // Audit history & printable report must NOT leak restricted exhibit numbers or restricted draft titles!
        const defenceAudit = await courtController.getAuditHistory(eventA, courtCaseId, defence);
        const auditSerialized = JSON.stringify(defenceAudit);
        assert.ok(!auditSerialized.includes('E-REST-A'), 'Restricted exhibit A leaked into Defence audit');
        assert.ok(!auditSerialized.includes('E-REST-B'), 'Restricted exhibit B leaked into Defence audit');
        assert.ok(!auditSerialized.includes('Undisclosed Prosecutor Strategy Draft'), 'Restricted draft leaked into Defence audit');

        const defenceReport = await courtController.getPrintableReport(eventA, courtCaseId, defence);
        assert.equal(defenceReport.simulationOnly, true);
        const reportSerialized = JSON.stringify(defenceReport);
        assert.ok(!reportSerialized.includes('E-REST-A'));
        assert.ok(!reportSerialized.includes('E-REST-B'));
        assert.ok(!reportSerialized.includes('Undisclosed Prosecutor Strategy Draft'));

        // Specialist liaison (NO COURT_EXHIBIT_READ / COURT_FILING_READ / COURT_DECISION_READ) sees empty sub-collections!
        const specialistDetail = await courtController.getDetail(eventA, courtCaseId, specialist);
        assert.equal(specialistDetail.exhibits.length, 0);
        assert.equal(specialistDetail.filings.length, 0);
        assert.equal(specialistDetail.decisions.length, 0);
      });

      // 4. Court evidence / expert-report request workflow + delivery back to original requester
      await t.test('4. Evidence/expert-report request workflow blocks drafts & unauthorized links, delivers approved result back to requester', async () => {
        const req = await courtRequestsService.create(
          eventA,
          courtCaseId,
          {
            kind: 'FORENSIC_REPORT',
            subject: 'Forensic report on seized router firmware',
            details: 'Deliver approved forensic analysis conclusions for court docket.',
            requestedFromUnitId: unitForensicsA,
          },
          prosecutor
        );
        assert.equal(req.status, 'OPEN');

        // Specialist cannot link unapproved forensic draft
        await assert.rejects(
          courtRequestsService.reply(
            eventA,
            courtCaseId,
            req.id,
            {
              expectedRevision: 1,
              status: 'FULFILLED',
              response: 'Attaching draft report.',
              linkedResourceId: forensicDraft,
            },
            specialist
          ),
          BadRequestException
        );

        // Specialist cannot link approved RESTRICTED report BEFORE controlled disclosure to Prosecutor!
        await assert.rejects(
          courtRequestsService.reply(
            eventA,
            courtCaseId,
            req.id,
            {
              expectedRevision: 1,
              status: 'FULFILLED',
              response: 'Attaching restricted report without disclosure.',
              linkedResourceId: forensicApprovedRestricted,
            },
            specialist
          ),
          ForbiddenException
        );

        // Specialist performs explicit controlled disclosure of the approved report to Prosecutor
        const reportDisclosure = await courtController.discloseResource(
          eventA,
          courtCaseId,
          {
            resourceId: forensicApprovedRestricted,
            principalType: 'USER',
            principalId: prosecutor.id,
            reason: 'Formal delivery of approved forensic report in response to prosecution request.',
          },
          specialist
        );
        assert.equal(reportDisclosure.targetIdentifier, 'FOR-APPR-01');
        assert.equal(reportDisclosure.active, true);

        // Now Specialist fulfills the request and delivers the approved report back to original requester!
        const fulfilled = await courtRequestsService.reply(
          eventA,
          courtCaseId,
          req.id,
          {
            expectedRevision: 1,
            status: 'FULFILLED',
            response: 'Approved forensic report delivered to prosecution.',
            linkedResourceId: forensicApprovedRestricted,
          },
          specialist
        );
        assert.equal(fulfilled.status, 'FULFILLED');
        assert.equal(fulfilled.linkedResourceId, forensicApprovedRestricted);
        assert.equal(fulfilled.linkedResource?.identifier, 'FOR-APPR-01');

        // Verify Prosecutor receives notification + resolved report, while Defence (not disclosed) gets linkedResourceId redacted!
        const prosecutorReqs = await courtRequestsService.list(eventA, courtCaseId, prosecutor);
        const foundForProsecutor = prosecutorReqs.find((r) => r.id === req.id);
        assert.equal(foundForProsecutor?.linkedResourceId, forensicApprovedRestricted);
        assert.equal(foundForProsecutor?.linkedResource?.identifier, 'FOR-APPR-01');

        const defenceReqs = await courtRequestsService.list(eventA, courtCaseId, defence);
        const foundForDefence = defenceReqs.find((r) => r.id === req.id);
        assert.equal(foundForDefence?.linkedResourceId, null, 'Defence must NOT see undisclosed linked report');
        assert.equal(foundForDefence?.linkedResource, null);

        const alerts = await db.select().from(notifications).where(eq(notifications.eventId, eventA));
        assert.ok(
          alerts.some((a) => a.type === 'COURT_REQUEST_RESPONDED' && a.userId === prosecutor.id),
          'Original requester must receive COURT_REQUEST_RESPONDED notification'
        );
      });

      // 5. Controlled disclosure: single-item scope, audit provenance, blocks scenario & drafts & foreign principals
      await t.test('5. Controlled disclosure grants access ONLY to disclosed item with immutable audit trail, never widening unrelated records', async () => {
        // Cannot disclose unapproved lab draft
        await assert.rejects(
          courtController.discloseResource(
            eventA,
            courtCaseId,
            {
              resourceId: labDraft,
              principalType: 'USER',
              principalId: defence.id,
              reason: 'Attempting to disclose unapproved lab draft',
            },
            specialist
          ),
          BadRequestException
        );

        // Existence/visibility oracle prevention: non-scenario Prosecutor gets identical 404 NotFoundException
        // for SCENARIO resource, unreadable RESTRICTED resource, and random nonexistent UUID!
        const unreadableRestrictedEv = generateId();
        await db.insert(resources).values({
          id: unreadableRestrictedEv,
          eventId: eventA,
          resourceType: 'evidence',
          visibility: ResourceVisibility.RESTRICTED,
          ownerUserId: specialist.id,
          owningUnitId: unitForensicsA,
        });
        await db.insert(evidence).values({
          id: unreadableRestrictedEv,
          evidenceNumber: 'E-SPEC-PRIV',
          title: 'Specialist Restricted Evidence',
          evidenceType: 'digital',
          currentHolderId: specialist.id,
        });

        for (const probeId of [evScenario, unreadableRestrictedEv, generateId()]) {
          await assert.rejects(
            courtController.discloseResource(
              eventA,
              courtCaseId,
              {
                resourceId: probeId,
                principalType: 'USER',
                principalId: defence.id,
                reason: 'Probing visibility/existence oracle via disclosure',
              },
              prosecutor
            ),
            (err: unknown) =>
              err instanceof NotFoundException &&
              err.message === 'Target resource not found in this exercise'
          );
        }

        // Non-scenario Prosecutor also gets 404 (not 403) when trying to submit SCENARIO evidence as exhibit
        await assert.rejects(
          courtController.submitExhibit(eventA, courtCaseId, { evidenceId: evScenario }, prosecutor),
          NotFoundException
        );

        // Organizer WITH SCENARIO_READ CAN read evScenario, so attempting to disclose or link it returns 403 ForbiddenException!
        await assert.rejects(
          courtController.discloseResource(
            eventA,
            courtCaseId,
            {
              resourceId: evScenario,
              principalType: 'USER',
              principalId: defence.id,
              reason: 'Organizer attempting to disclose scenario truth',
            },
            organizer
          ),
          ForbiddenException
        );
        await assert.rejects(
          courtController.submitExhibit(eventA, courtCaseId, { evidenceId: evScenario }, organizer),
          ForbiddenException
        );

        // Cannot disclose to a foreign-event user or unit
        await assert.rejects(
          courtController.discloseResource(
            eventA,
            courtCaseId,
            {
              resourceId: evRestrictedA,
              principalType: 'USER',
              principalId: foreignJudge.id,
              reason: 'Attempting cross-event disclosure',
            },
            prosecutor
          ),
          BadRequestException
        );
        await assert.rejects(
          courtController.discloseResource(
            eventA,
            courtCaseId,
            {
              resourceId: evRestrictedA,
              principalType: 'UNIT',
              principalId: unitForeignB,
              reason: 'Attempting cross-event unit disclosure',
            },
            prosecutor
          ),
          BadRequestException
        );

        // Prosecutor explicitly discloses ONLY evRestrictedA to Defence Counsel
        const disclosed = await courtController.discloseResource(
          eventA,
          courtCaseId,
          {
            resourceId: evRestrictedA,
            principalType: 'USER',
            principalId: defence.id,
            reason: 'Pre-trial evidentiary disclosure of Exhibit A to defence counsel.',
          },
          prosecutor
        );
        assert.equal(disclosed.targetResourceId, evRestrictedA);
        assert.equal(disclosed.targetIdentifier, 'E-REST-A');
        assert.equal(disclosed.principalLabel, defence.displayName);
        assert.ok(disclosed.actorRoles.includes('Státní zástupce'));
        assert.ok(disclosed.actorUnits.includes('Prosecution Office'));

        // Verify immutable audit record exists in PostgreSQL
        const auditRows = await db
          .select()
          .from(auditEvents)
          .where(eq(auditEvents.id, disclosed.id));
        assert.equal(auditRows.length, 1);
        assert.equal(auditRows[0]?.action, 'court.resource.disclosed');

        // Defence NOW sees evPublic + evRestrictedA, while unrelated evRestrictedB remains STRICTLY HIDDEN!
        const defenceDetailAfter = await courtController.getDetail(eventA, courtCaseId, defence);
        const defenceExhibitIds = defenceDetailAfter.exhibits.map((e) => e.evidenceId);
        assert.ok(defenceExhibitIds.includes(evPublic));
        assert.ok(defenceExhibitIds.includes(evRestrictedA), 'Disclosed exhibit A must now be visible to Defence');
        assert.ok(!defenceExhibitIds.includes(evRestrictedB), 'Unrelated restricted exhibit B must STILL be hidden!');

        // Defence cannot re-disclose someone else's RESTRICTED evRestrictedA to another user!
        await assert.rejects(
          courtController.discloseResource(
            eventA,
            courtCaseId,
            {
              resourceId: evRestrictedA,
              principalType: 'USER',
              principalId: nonLegal.id,
              reason: 'Unauthorized re-disclosure attempt by Defence',
            },
            defence
          ),
          ForbiddenException
        );

        // Non-owner teammate in the SAME owningUnitId (unitProsecutionA) who receives an explicit read grant
        // on a RESTRICTED resource MUST NOT be able to re-disclose it (403 ForbiddenException)!
        await courtController.discloseResource(
          eventA,
          courtCaseId,
          {
            resourceId: evRestrictedA,
            principalType: 'USER',
            principalId: prosecutorTeammate.id,
            reason: 'Read-only review grant for prosecution teammate.',
          },
          prosecutor
        );
        assert.equal(
          await access.canAccessResource(prosecutorTeammate, evRestrictedA, Permissions.EVIDENCE_READ),
          true,
          'Teammate should have read access after explicit grant'
        );
        await assert.rejects(
          courtController.discloseResource(
            eventA,
            courtCaseId,
            {
              resourceId: evRestrictedA,
              principalType: 'USER',
              principalId: nonLegal.id,
              reason: 'Teammate in owningUnitId attempting unauthorized re-disclosure of RESTRICTED item',
            },
            prosecutorTeammate
          ),
          ForbiddenException
        );
      });

      // 5b. AG-JUSTICE06 / AG-QA06: Individual controlled disclosure revocation, provenance safety,
      // independent grant preservation, multi-disclosure overlap, stale/concurrent revocation & redaction
      await t.test('5b. Individual controlled disclosure revocation enforces provenance, preserves independent/overlapping grants, and redacts immediately without removing defence role', async () => {
        // 1. Create a fresh RESTRICTED evidence + approved RESTRICTED document + a second court case
        const evRevokeTarget = generateId();
        await db.insert(resources).values({
          id: evRevokeTarget,
          eventId: eventA,
          resourceType: 'evidence',
          visibility: ResourceVisibility.RESTRICTED,
          ownerUserId: prosecutor.id,
          owningUnitId: unitProsecutionA,
        });
        await db.insert(evidence).values({
          id: evRevokeTarget,
          evidenceNumber: 'E-REVOKE-01',
          title: 'Sensitive Wiretap Transcript',
          description: 'Restricted wiretap excerpt subject to protective order',
          evidenceType: 'digital',
          currentHolderId: prosecutor.id,
        });
        await courtController.submitExhibit(
          eventA,
          courtCaseId,
          { evidenceId: evRevokeTarget, exhibitNumber: 'EX-REV-01' },
          prosecutor
        );

        const docIndepGrant = generateId();
        await db.insert(resources).values({
          id: docIndepGrant,
          eventId: eventA,
          resourceType: 'document',
          visibility: ResourceVisibility.RESTRICTED,
          ownerUserId: prosecutor.id,
          owningUnitId: unitProsecutionA,
        });
        await db.insert(documents).values({
          id: docIndepGrant,
          eventId: eventA,
          documentNumber: 'DOC-INDEP-01',
          title: 'Independently Granted Financial Ledger',
          documentType: 'REPORT',
          originalFilename: 'financial-ledger.pdf',
          mimeType: 'application/pdf',
          byteSize: 2048,
          objectKey: `test/${docIndepGrant}.pdf`,
          sha256: 'd'.repeat(64),
          uploadedByUserId: prosecutor.id,
        });

        const secondCase = await courtController.createCase(
          eventA,
          {
            title: 'Parallel Proceedings for Overlap Test',
            visibility: 'EVENT',
          },
          prosecutor
        );

        // Defence Counsel has NO initial access to evRevokeTarget or docIndepGrant
        assert.equal(await access.canAccessResource(defence, evRevokeTarget, Permissions.EVIDENCE_READ), false);
        assert.equal(await access.canAccessResource(defence, docIndepGrant, Permissions.DOCUMENT_READ), false);

        // Prosecutor grants disclosure D1 of evRevokeTarget to Defence Counsel
        const d1 = await courtController.discloseResource(
          eventA,
          courtCaseId,
          {
            resourceId: evRevokeTarget,
            principalType: 'USER',
            principalId: defence.id,
            reason: 'Initial pre-trial disclosure of sensitive wiretap excerpt.',
          },
          prosecutor
        );
        assert.equal(d1.status, 'ACTIVE');
        assert.equal(d1.active, true);
        assert.equal(d1.canRevoke, true);

        // Link evRevokeTarget into a fulfilled court request so we can verify historical request redaction after revoke
        const evReq = await courtRequestsService.create(
          eventA,
          courtCaseId,
          {
            kind: 'EVIDENCE',
            subject: 'Wiretap transcript delivery',
            details: 'Deliver wiretap transcript reference.',
            requestedFromUnitId: unitForensicsA,
          },
          prosecutor
        );
        // Grant specialist temporary disclosure to fulfill request, then also verify Defence sees it while D1 active
        const dSpec = await courtController.discloseResource(
          eventA,
          courtCaseId,
          {
            resourceId: evRevokeTarget,
            principalType: 'USER',
            principalId: specialist.id,
            reason: 'Allow specialist to link wiretap transcript in request reply.',
          },
          prosecutor
        );
        await courtRequestsService.reply(
          eventA,
          courtCaseId,
          evReq.id,
          {
            expectedRevision: 1,
            status: 'FULFILLED',
            response: 'Linked wiretap transcript.',
            linkedResourceId: evRevokeTarget,
          },
          specialist
        );

        // While D1 is active: Defence has access to evRevokeTarget, sees exhibit, request link, and disclosure entry (with canRevoke=false!)
        assert.equal(await access.canAccessResource(defence, evRevokeTarget, Permissions.EVIDENCE_READ), true);
        const defDisclosuresBefore = await courtController.listDisclosures(eventA, courtCaseId, defence);
        const defD1 = defDisclosuresBefore.find((x) => x.id === d1.id);
        assert.ok(defD1, 'Defence should see active disclosure for accessible target');
        assert.equal(defD1?.canRevoke, false, 'UI authority flag must be false for Defence Counsel');
        assert.equal(
          (await courtRequestsService.list(eventA, courtCaseId, defence)).find((r) => r.id === evReq.id)?.linkedResourceId,
          evRevokeTarget
        );

        // Negative authorization checks on revocation:
        // a) Invalid / too-short reason rejected with 400
        await assert.rejects(
          courtController.revokeDisclosure(eventA, courtCaseId, d1.id, { reason: 'no' }, prosecutor),
          BadRequestException
        );
        // b) Defence Counsel denied (403)
        await assert.rejects(
          courtController.revokeDisclosure(eventA, courtCaseId, d1.id, { reason: 'Defence cannot revoke disclosures' }, defence),
          ForbiddenException
        );
        // c) Non-legal user denied (403)
        await assert.rejects(
          courtController.revokeDisclosure(eventA, courtCaseId, d1.id, { reason: 'Non-legal cannot revoke' }, nonLegal),
          ForbiddenException
        );
        // d) Foreign-event Judge denied with 404 (cross-event isolation)
        await assert.rejects(
          courtController.revokeDisclosure(eventB, courtCaseId, d1.id, { reason: 'Cross-event revoke attempt' }, foreignJudge),
          NotFoundException
        );
        // e) Non-owner teammate in owningUnitId (prosecutorTeammate) gets 404 oracle-safe denial when unreadable,
        //    and 403 ForbiddenException when they can read the RESTRICTED target (like evRestrictedA) but are neither owner/discloser/judge!
        await assert.rejects(
          courtController.revokeDisclosure(eventA, courtCaseId, d1.id, { reason: 'Probing unreadable disclosure ID' }, prosecutorTeammate),
          (err: unknown) => err instanceof NotFoundException && err.message === 'Controlled disclosure not found in this court case'
        );
        await assert.rejects(
          courtController.revokeDisclosure(eventA, courtCaseId, generateId(), { reason: 'Probing nonexistent disclosure ID' }, prosecutorTeammate),
          (err: unknown) => err instanceof NotFoundException && err.message === 'Controlled disclosure not found in this court case'
        );
        // Specialist (can read evRevokeTarget via dSpec, has COURT_REQUEST_RESPOND, NOT owner/discloser/judge) -> 403!
        await assert.rejects(
          courtController.revokeDisclosure(eventA, courtCaseId, d1.id, { reason: 'Specialist cannot revoke prosecutor disclosure' }, specialist),
          ForbiddenException
        );

        // 2. Concurrent revocation race test on D1: grant Judge read access to evRevokeTarget first,
        //    then race Judge vs Prosecutor simultaneously — PostgreSQL row lock must allow EXACTLY ONE
        //    to succeed and reject the other with 409 ConflictException, writing ONE revocation audit row!
        const dJudge = await courtController.discloseResource(
          eventA,
          courtCaseId,
          {
            resourceId: evRevokeTarget,
            principalType: 'USER',
            principalId: judge.id,
            reason: 'In-camera judicial review of restricted wiretap transcript.',
          },
          prosecutor
        );
        const [r1, r2] = await Promise.allSettled([
          courtController.revokeDisclosure(
            eventA,
            courtCaseId,
            d1.id,
            { reason: 'Protective order issued: revoking wiretap disclosure D1 (attempt 1).' },
            judge
          ),
          courtController.revokeDisclosure(
            eventA,
            courtCaseId,
            d1.id,
            { reason: 'Protective order issued: revoking wiretap disclosure D1 (attempt 2).' },
            prosecutor
          ),
        ]);
        const fulfilledRevokes = [r1, r2].filter((r): r is PromiseFulfilledResult<any> => r.status === 'fulfilled');
        const rejectedRevokes = [r1, r2].filter((r): r is PromiseRejectedResult => r.status === 'rejected');
        assert.equal(fulfilledRevokes.length, 1, 'Exactly one concurrent revocation must succeed');
        assert.equal(rejectedRevokes.length, 1, 'Second concurrent revocation must fail cleanly');
        assert.ok(
          rejectedRevokes[0]!.reason instanceof ConflictException,
          `Expected ConflictException, got: ${String(rejectedRevokes[0]!.reason)}`
        );
        assert.equal(fulfilledRevokes[0]!.value.status, 'REVOKED');
        assert.equal(fulfilledRevokes[0]!.value.active, false);
        assert.equal(fulfilledRevokes[0]!.value.canRevoke, false);
        // Clean up dJudge disclosure at end (keep Judge able to view judgeReport below!)
        assert.equal(dJudge.active, true);

        // Verify Defence immediately lost access to evRevokeTarget WITHOUT losing defence role!
        assert.equal(await access.canAccessResource(defence, evRevokeTarget, Permissions.EVIDENCE_READ), false);
        const defenceDetailAfterRevoke = await courtController.getDetail(eventA, courtCaseId, defence);
        assert.equal(defenceDetailAfterRevoke.id, courtCaseId, 'Defence role & court case access must remain intact');
        assert.ok(
          !defenceDetailAfterRevoke.exhibits.some((e) => e.evidenceId === evRevokeTarget),
          'Revoked exhibit must immediately disappear from Defence case detail'
        );
        // Historical court request link & printable report & audit history must NOT leak E-REVOKE-01 to Defence!
        const defenceReqAfterRevoke = (await courtRequestsService.list(eventA, courtCaseId, defence)).find(
          (r) => r.id === evReq.id
        );
        assert.equal(defenceReqAfterRevoke?.linkedResourceId, null, 'Revoked linked evidence must be redacted from court requests');
        assert.equal(defenceReqAfterRevoke?.linkedResource, null);
        const defenceReportAfterRevoke = await courtController.getPrintableReport(eventA, courtCaseId, defence);
        const defReportText = JSON.stringify(defenceReportAfterRevoke);
        assert.ok(!defReportText.includes('E-REVOKE-01'), 'Revoked evidence identifier must not leak in Defence report');
        assert.ok(!defReportText.includes('Sensitive Wiretap Transcript'), 'Revoked evidence title must not leak in Defence report');
        assert.ok(
          !defenceReportAfterRevoke.disclosures.some((d) => d.id === d1.id),
          'Revoked disclosure must not appear in Defence disclosures list'
        );

        // Authorized Prosecutor/Judge see BOTH original grant audit AND revocation audit (immutable history!)
        const judgeReport = await courtController.getPrintableReport(eventA, courtCaseId, judge);
        const revokedLedgerRow = judgeReport.disclosures.find((d) => d.id === d1.id);
        assert.ok(revokedLedgerRow, 'Judge sees revoked disclosure in ledger');
        assert.equal(revokedLedgerRow?.status, 'REVOKED');
        assert.equal(revokedLedgerRow?.active, false);
        assert.equal(revokedLedgerRow?.canRevoke, false);
        assert.ok(revokedLedgerRow?.revokedAt);
        assert.ok(revokedLedgerRow?.revocationReason?.includes('Protective order issued'));
        const originalGrantAudits = await db
          .select()
          .from(auditEvents)
          .where(eq(auditEvents.id, d1.id));
        assert.equal(originalGrantAudits.length, 1, 'Original grant audit event must remain immutable');
        assert.equal(originalGrantAudits[0]?.action, 'court.resource.disclosed');
        const revokeAuditsForD1 = (
          await db
            .select()
            .from(auditEvents)
            .where(and(eq(auditEvents.eventId, eventA), eq(auditEvents.action, 'court.resource.disclosure_revoked')))
        ).filter((a) => (a.metadata as Record<string, unknown> | null)?.disclosureId === d1.id);
        assert.equal(revokeAuditsForD1.length, 1, 'Exactly one revocation audit row must be recorded for D1');

        // 3. Re-granting after revocation (D2) + stale revocation on D1 MUST NOT touch D2!
        const d2 = await courtController.discloseResource(
          eventA,
          courtCaseId,
          {
            resourceId: evRevokeTarget,
            principalType: 'USER',
            principalId: defence.id,
            reason: 'Re-granted wiretap transcript after redaction review.',
          },
          prosecutor
        );
        assert.notEqual(d2.id, d1.id);
        assert.equal(await access.canAccessResource(defence, evRevokeTarget, Permissions.EVIDENCE_READ), true);
        // Stale repeated revoke of D1 fails with 409 and leaves D2 active!
        await assert.rejects(
          courtController.revokeDisclosure(eventA, courtCaseId, d1.id, { reason: 'Stale retry of D1 revoke' }, prosecutor),
          ConflictException
        );
        assert.equal(
          await access.canAccessResource(defence, evRevokeTarget, Permissions.EVIDENCE_READ),
          true,
          'Stale revocation of D1 must NEVER revoke newer grant D2'
        );

        // 4. Overlapping multiple disclosures across two cases (D2 in courtCaseId + D3 in secondCase):
        //    revoking D2 preserves access through D3; revoking D3 finally removes access!
        const d3 = await courtController.discloseResource(
          eventA,
          secondCase.id,
          {
            resourceId: evRevokeTarget,
            principalType: 'USER',
            principalId: defence.id,
            reason: 'Parallel proceedings disclosure of same wiretap transcript.',
          },
          prosecutor
        );
        await courtController.revokeDisclosure(
          eventA,
          courtCaseId,
          d2.id,
          { reason: 'Closing disclosure in first case while parallel case continues.' },
          prosecutor
        );
        assert.equal(
          await access.canAccessResource(defence, evRevokeTarget, Permissions.EVIDENCE_READ),
          true,
          'Revoking D2 must NOT remove access justified by active disclosure D3 in secondCase'
        );
        await courtController.revokeDisclosure(
          eventA,
          secondCase.id,
          d3.id,
          { reason: 'Revoking final remaining disclosure D3 in parallel case.' },
          prosecutor
        );
        assert.equal(
          await access.canAccessResource(defence, evRevokeTarget, Permissions.EVIDENCE_READ),
          false,
          'Once all active disclosures are revoked, access must immediately end'
        );

        // 5. Independent resource_access_control grant SURVIVES court disclosure revocation!
        await db.insert(resourceAccessControl).values({
          id: generateId(),
          resourceId: docIndepGrant,
          principalType: 'USER',
          principalId: defence.id,
          grantedByUserId: prosecutor.id,
        });
        assert.equal(await access.canAccessResource(defence, docIndepGrant, Permissions.DOCUMENT_READ), true);

        const dIndep = await courtController.discloseResource(
          eventA,
          courtCaseId,
          {
            resourceId: docIndepGrant,
            principalType: 'USER',
            principalId: defence.id,
            reason: 'Formal court ledger disclosure overlapping independent ACL grant.',
          },
          prosecutor
        );
        const documentHref = `/events/${eventA}/documents?document=${docIndepGrant}`;
        assert.equal(dIndep.targetHref, documentHref);
        const listedDocument = (await courtController.listDisclosures(eventA, courtCaseId, defence))
          .find((record) => record.id === dIndep.id);
        assert.equal(listedDocument?.targetHref, documentHref);
        await courtController.revokeDisclosure(
          eventA,
          courtCaseId,
          dIndep.id,
          { reason: 'Revoking court disclosure while independent grant remains valid.' },
          prosecutor
        );
        assert.equal(
          await access.canAccessResource(defence, docIndepGrant, Permissions.DOCUMENT_READ),
          true,
          'Separate independently justified resource_access_control grant MUST survive court disclosure revocation'
        );
        const indepRevokeAudit = (
          await db
            .select()
            .from(auditEvents)
            .where(and(eq(auditEvents.eventId, eventA), eq(auditEvents.action, 'court.resource.disclosure_revoked')))
        ).find((a) => (a.metadata as Record<string, unknown> | null)?.disclosureId === dIndep.id);
        assert.equal(
          (indepRevokeAudit?.metadata as Record<string, unknown> | null)?.accessRetainedByOtherSource,
          'INDEPENDENT_GRANT',
          'Audit provenance must accurately record retention by independent grant'
        );

        // Clean up specialist helper disclosure so subsequent tests stay deterministic
        await courtController.revokeDisclosure(
          eventA,
          courtCaseId,
          dSpec.id,
          { reason: 'Closing temporary specialist linking grant after fulfillment.' },
          prosecutor
        );
        assert.equal(await access.canAccessResource(specialist, evRevokeTarget, Permissions.EVIDENCE_READ), false);
      });

      // 6. Non-legal denial, foreign-event isolation on EVERY route & immediate membership revocation
      await t.test('6. Non-legal denial, foreign-event isolation on all routes, and immediate membership revocation mid-flow', async () => {
        // Non-legal participant denied everywhere
        assert.equal((await courtController.listCases(eventA, {}, nonLegal)).items.length, 0);
        await assert.rejects(courtController.getDetail(eventA, courtCaseId, nonLegal), ForbiddenException);
        await assert.rejects(courtController.getAuditHistory(eventA, courtCaseId, nonLegal), ForbiddenException);
        await assert.rejects(courtController.getPrintableReport(eventA, courtCaseId, nonLegal), ForbiddenException);
        await assert.rejects(courtRequestsService.list(eventA, courtCaseId, nonLegal), ForbiddenException);

        // Foreign-event judge/prosecutor denied across Event A AND cross-event addressing on EVERY route
        assert.equal((await courtController.listCases(eventA, {}, foreignJudge)).items.length, 0);
        await assert.rejects(courtController.getDetail(eventA, courtCaseId, foreignJudge), ForbiddenException);
        await assert.rejects(courtController.getDetail(eventB, courtCaseId, foreignJudge), NotFoundException);
        await assert.rejects(courtController.getAuditHistory(eventB, courtCaseId, foreignJudge), NotFoundException);
        await assert.rejects(courtController.getPrintableReport(eventB, courtCaseId, foreignJudge), NotFoundException);
        await assert.rejects(courtController.listDisclosures(eventB, courtCaseId, foreignJudge), NotFoundException);
        await assert.rejects(
          courtController.createDecision(
            eventB,
            courtCaseId,
            { decisionType: 'DISMISSAL', summary: 'Cross-event verdict' },
            foreignJudge
          ),
          NotFoundException
        );
        await assert.rejects(
          courtController.submitExhibit(eventB, courtCaseId, { evidenceId: evPublic }, foreignJudge),
          NotFoundException
        );
        await assert.rejects(
          courtRequestsService.list(eventB, courtCaseId, foreignJudge),
          NotFoundException
        );
        await assert.rejects(
          courtRequestsService.create(
            eventB,
            courtCaseId,
            { kind: 'DOCUMENT', subject: 'Foreign request', details: 'Cross-event request attempt' },
            foreignJudge
          ),
          NotFoundException
        );

        // Mid-flow membership revocation immediately blocks Defence from reads and mutations!
        const defenceMembershipId = memberships.get(`${eventA}:${defence.id}`)!;
        await db
          .update(eventMemberships)
          .set({ status: MembershipStatus.INACTIVE })
          .where(eq(eventMemberships.id, defenceMembershipId));
        try {
          await assert.rejects(courtController.getDetail(eventA, courtCaseId, defence), ForbiddenException);
          await assert.rejects(courtController.getPrintableReport(eventA, courtCaseId, defence), ForbiddenException);
          await assert.rejects(courtController.getAuditHistory(eventA, courtCaseId, defence), ForbiddenException);
          await assert.rejects(
            courtController.createFiling(
              eventA,
              courtCaseId,
              { documentId: docDefenceBrief, filingType: 'DEFENCE_BRIEF' },
              defence
            ),
            ForbiddenException
          );
          await assert.rejects(courtRequestsService.list(eventA, courtCaseId, defence), ForbiddenException);
          assert.equal((await courtController.listCases(eventA, {}, defence)).items.length, 0);
        } finally {
          await db
            .update(eventMemberships)
            .set({ status: MembershipStatus.ACTIVE })
            .where(eq(eventMemberships.id, defenceMembershipId));
        }
        // Restored membership works again
        assert.equal((await courtController.getDetail(eventA, courtCaseId, defence)).id, courtCaseId);
      });

      // 7. listCourtWork batched ACL parity + SQL query count verification
      await t.test('7. listCourtWork batched ACL parity matches per-row canAccessResource with O(1) batched filter call', async () => {
        // Create 5 additional court cases (3 EVENT-visible, 2 RESTRICTED owned by Prosecutor) with pending requests to unitForensicsA
        const createdRequestIdsByVisibility: { visible: string[]; restricted: string[] } = {
          visible: [],
          restricted: [],
        };

        for (let i = 0; i < 5; i++) {
          const isRestricted = i >= 3;
          const extraCase = await courtController.createCase(
            eventA,
            {
              title: `Batch Parity Case ${i + 1}`,
              visibility: isRestricted ? 'RESTRICTED' : 'EVENT',
            },
            prosecutor
          );
          const extraReq = await courtRequestsService.create(
            eventA,
            extraCase.id,
            {
              kind: 'DOCUMENT',
              subject: `Batch work request ${i + 1}`,
              details: 'Testing batched ACL parity on listCourtWork.',
              requestedFromUnitId: unitForensicsA,
            },
            prosecutor
          );
          if (isRestricted) createdRequestIdsByVisibility.restricted.push(extraReq.id);
          else createdRequestIdsByVisibility.visible.push(extraReq.id);
        }

        // Spy on ResourceAccessService to verify filterAccessibleResourceIds is called ONCE and per-row canAccessResource is called ZERO times!
        let batchCalls = 0;
        let perRowCalls = 0;
        const origBatch = access.filterAccessibleResourceIds.bind(access);
        const origPerRow = access.canAccessResource.bind(access);

        const instrumentedAccess = Object.create(access) as ResourceAccessService;
        instrumentedAccess.filterAccessibleResourceIds = async (...args) => {
          batchCalls++;
          return origBatch(...args);
        };
        instrumentedAccess.canAccessResource = async (...args) => {
          perRowCalls++;
          return origPerRow(...args);
        };

        const workItems = await listCourtWork(db, authz, instrumentedAccess, eventA, specialist, 'personal');

        assert.equal(batchCalls, 1, 'listCourtWork must batch ACL checks in a single filterAccessibleResourceIds call');
        assert.equal(perRowCalls, 0, 'listCourtWork must NOT run per-row canAccessResource loops');

        const returnedIds = new Set(workItems.map((w) => w.id));
        for (const id of createdRequestIdsByVisibility.visible) {
          assert.ok(returnedIds.has(id), 'EVENT-visible case request must appear in specialist personal queue');
        }
        for (const id of createdRequestIdsByVisibility.restricted) {
          const item=workItems.find(w=>w.id===id);
          assert.ok(item,'Explicitly addressed request is visible without a whole-case grant');
          assert.equal(item.identifier,'—');
          assert.equal(item.href,`/events/${eventA}/legal-requests?request=${id}`);
        }

        // The addressed request does not confer access to the underlying judicial case.
        for(const id of createdRequestIdsByVisibility.restricted){const req=(await courtRequestsService.listEvent(eventA,specialist)).find(row=>row.id===id);assert.equal(req?.canOpenCase,false);assert.equal(req?.canRespond,true);if(req)await assert.rejects(courtRequestsService.list(eventA,req.courtCaseId,specialist),ForbiddenException);}
        // Verify Prosecutor sees all 5 in 'requested' view (including own RESTRICTED cases)
        const prosecutorWork = await listCourtWork(db, authz, access, eventA, prosecutor, 'requested');
        const prosecutorWorkIds = new Set(prosecutorWork.map((w) => w.id));
        for (const id of [...createdRequestIdsByVisibility.visible, ...createdRequestIdsByVisibility.restricted]) {
          assert.ok(prosecutorWorkIds.has(id));
        }

        // Verify non-legal user & foreign judge get empty work queues
        assert.equal((await listCourtWork(db, authz, access, eventA, nonLegal, 'personal')).length, 0);
        assert.equal((await listCourtWork(db, authz, access, eventA, foreignJudge, 'personal')).length, 0);
      });

      // Verify closed case blocks mutations cleanly
      await t.test('8. Closed court case blocks subsequent mutations until reopened by judicial authority', async () => {
        await courtController.updateStatus(eventA, courtCaseId, { status: 'CLOSED' }, judge);
        await assert.rejects(
          courtController.createCharge(
            eventA,
            courtCaseId,
            { title: 'Late charge', description: 'Cannot file on closed case' },
            prosecutor
          ),
          ConflictException
        );
        await assert.rejects(
          courtController.createFiling(
            eventA,
            courtCaseId,
            { documentId: docDefenceBrief, filingType: 'DEFENCE_BRIEF' },
            defence
          ),
          ConflictException
        );
        const activeOnCase = (await courtController.listDisclosures(eventA, courtCaseId, prosecutor)).find((d) => d.active);
        assert.ok(activeOnCase, 'Expected an active disclosure to verify closed-case revoke block');
        assert.equal(activeOnCase.canRevoke, false, 'Closed case must advertise canRevoke=false');
        await assert.rejects(
          courtController.revokeDisclosure(
            eventA,
            courtCaseId,
            activeOnCase.id,
            { reason: 'Attempting to revoke disclosure on closed legal matter' },
            prosecutor
          ),
          ConflictException
        );
      });
    } finally {
      await db.delete(events).where(eq(events.id, eventA)).catch(() => undefined);
      await db.delete(events).where(eq(events.id, eventB)).catch(() => undefined);
      for (const u of allUsers) {
        await db.delete(users).where(eq(users.id, u.id)).catch(() => undefined);
      }
      await closeDatabaseConnection();
    }
  }
);
