import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { COURT_LOCALES, COURT_MESSAGES, ct, normalizeCourtLocale, type CourtMessageKey } from './court-i18n';
import {
  buildCourtResourceHref,
  buildSanitizedCourtExport,
  defaultLinkTypeForRequestKind,
  formatHumanLabel,
  isRawUuid,
  resolveCourtRoleProfile,
  type CourtPermissionSnapshot,
  type CourtPrintableReportView,
} from './court-workspace-model';

const basePerms: CourtPermissionSnapshot = {
  viewAsActive: false,
  canCreateCase: false,
  canUpdateCase: false,
  canAssignParty: false,
  canManageCharges: false,
  canSubmitExhibit: false,
  canDecideExhibit: false,
  canManageHearing: false,
  canCreateFiling: false,
  canCreateDecision: false,
  canReadRequests: false,
  canCreateRequest: false,
  canRespondRequest: false,
};

describe('court-i18n 4-locale coverage (CZ/EN/DE/PL)', () => {
  it('provides non-empty translations across cs, en, de and pl for every message key', () => {
    const keys = Object.keys(COURT_MESSAGES) as CourtMessageKey[];
    assert.ok(keys.length >= 60, 'Expected comprehensive court dictionary');
    for (const key of keys) {
      for (const locale of COURT_LOCALES) {
        const value = ct(locale, key);
        assert.equal(typeof value, 'string');
        assert.ok(value.trim().length > 0, `Empty translation for ${key} in locale ${locale}`);
      }
    }
  });

  it('normalizes unknown locales safely to en', () => {
    assert.equal(normalizeCourtLocale('cs'), 'cs');
    assert.equal(normalizeCourtLocale('de'), 'de');
    assert.equal(normalizeCourtLocale('pl'), 'pl');
    assert.equal(normalizeCourtLocale('fr'), 'en');
    assert.equal(normalizeCourtLocale(undefined), 'en');
  });
});

describe('court-workspace-model role separation & UI boundaries', () => {
  it('separates Prosecutor, Judge, Defence, Specialist and View-As postures cleanly', () => {
    const prosecutor = resolveCourtRoleProfile({
      ...basePerms,
      canCreateCase: true,
      canManageCharges: true,
      canSubmitExhibit: true,
      canCreateFiling: true,
      canReadRequests: true,
      canCreateRequest: true,
    });
    assert.equal(prosecutor.posture, 'PROSECUTOR');
    assert.equal(prosecutor.canGrantDisclosure, true);
    assert.equal(prosecutor.canUpdateChargeDisposition, false);
    assert.ok(prosecutor.allowedFilingTypes.includes('INDICTMENT'));
    assert.ok(!prosecutor.allowedFilingTypes.includes('JUDGMENT'));
    assert.ok(!prosecutor.allowedFilingTypes.includes('ORDER'));

    const judge = resolveCourtRoleProfile({
      ...basePerms,
      canUpdateCase: true,
      canDecideExhibit: true,
      canManageHearing: true,
      canCreateDecision: true,
      canReadRequests: true,
      canCreateRequest: true,
    });
    assert.equal(judge.posture, 'JUDGE');
    assert.equal(judge.canGrantDisclosure, true);
    assert.equal(judge.canUpdateChargeDisposition, true);
    assert.deepEqual(judge.allowedFilingTypes, []);

    const defence = resolveCourtRoleProfile({
      ...basePerms,
      canCreateFiling: true,
      canReadRequests: true,
      canCreateRequest: true,
    });
    assert.equal(defence.posture, 'DEFENCE');
    assert.equal(defence.canGrantDisclosure, false);
    assert.equal(defence.canUpdateChargeDisposition, false);
    assert.ok(defence.allowedFilingTypes.includes('DEFENCE_BRIEF'));
    assert.ok(!defence.allowedFilingTypes.includes('INDICTMENT'));
    assert.ok(!defence.allowedFilingTypes.includes('ORDER'));
    assert.ok(!defence.allowedFilingTypes.includes('JUDGMENT'));

    const specialist = resolveCourtRoleProfile({
      ...basePerms,
      canReadRequests: true,
      canRespondRequest: true,
    });
    assert.equal(specialist.posture, 'SPECIALIST');
    assert.equal(specialist.canGrantDisclosure, true);
    assert.deepEqual(specialist.allowedFilingTypes, []);

    const viewAsJudge = resolveCourtRoleProfile({
      ...basePerms,
      viewAsActive: true,
      canCreateDecision: true,
      canManageCharges: true,
      canCreateFiling: true,
    });
    assert.equal(viewAsJudge.posture, 'OBSERVER');
    assert.equal(viewAsJudge.canGrantDisclosure, false);
    assert.equal(viewAsJudge.canUpdateChargeDisposition, false);
    assert.deepEqual(viewAsJudge.allowedFilingTypes, []);
  });

  it('maps legal request kinds to matching canonical resource picker types and routes', () => {
    assert.equal(defaultLinkTypeForRequestKind('EVIDENCE'), 'evidence');
    assert.equal(defaultLinkTypeForRequestKind('DOCUMENT'), 'document');
    assert.equal(defaultLinkTypeForRequestKind('LAB_REPORT'), 'lab_analysis');
    assert.equal(defaultLinkTypeForRequestKind('FORENSIC_REPORT'), 'forensic_analysis');
    assert.equal(defaultLinkTypeForRequestKind('MEDICAL_REPORT'), 'medical_encounter');
    assert.equal(defaultLinkTypeForRequestKind('EXPERT_OPINION'), 'document');

    const evId = '11111111-1111-4111-8111-111111111111';
    const resId = '22222222-2222-4222-8222-222222222222';
    assert.equal(buildCourtResourceHref(evId, 'evidence', resId), `/events/${evId}/evidence/${resId}`);
    assert.equal(buildCourtResourceHref(evId, 'lab_analysis', resId), `/events/${evId}/lab/${resId}`);
    assert.equal(buildCourtResourceHref(evId, 'forensic_analysis', resId), `/events/${evId}/forensics/${resId}`);
    assert.equal(buildCourtResourceHref(evId, 'medical_encounter', resId), `/events/${evId}/medical/${resId}`);
    assert.equal(buildCourtResourceHref(evId, 'document', resId), `/events/${evId}/documents?document=${resId}`);
    assert.equal(buildCourtResourceHref(evId, 'person', resId), `/events/${evId}/registry/persons/${resId}`);
    assert.equal(buildCourtResourceHref(evId, 'organisation', resId), `/events/${evId}/registry/organisations/${resId}`);
  });

  it('strips raw UUIDs from human display labels', () => {
    const rawUuid = '0195823b-1234-7abc-8def-1234567890ab';
    assert.equal(isRawUuid(rawUuid), true);
    assert.equal(isRawUuid('CRT-0001'), false);
    assert.equal(formatHumanLabel(rawUuid, rawUuid, 'Unnamed record'), 'Unnamed record');
    assert.equal(formatHumanLabel('EX-01', 'Seized Router', 'Fallback'), 'EX-01 · Seized Router');
  });

  it('sanitizes structured JSON export: marks simulationOnly and strips raw internal user UUIDs', () => {
    const actorUuid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const report: CourtPrintableReportView = {
      simulationOnly: true,
      generatedAt: '2026-11-30T12:00:00.000Z',
      generatedBy: 'Judge Svobodova',
      redactionNotice: 'SIMULATION / EXERCISE ONLY',
      requestsIncluded: true,
      courtCase: {
        id: '11111111-1111-4111-8111-111111111111',
        eventId: '22222222-2222-4222-8222-222222222222',
        courtCaseNumber: 'CRT-0007',
        title: 'Simulated Cyber Trial',
        summary: 'Summary text',
        status: 'ACTIVE',
        originatingCaseId: '33333333-3333-4333-8333-333333333333',
        originatingCaseNumber: 'CASE-0003',
        openedAt: '2026-11-30T10:00:00.000Z',
        closedAt: null,
        createdAt: '2026-11-30T10:00:00.000Z',
        updatedAt: '2026-11-30T11:00:00.000Z',
        parties: [
          {
            id: '44444444-4444-4444-8444-444444444444',
            courtCaseId: '11111111-1111-4111-8111-111111111111',
            partyResourceId: actorUuid,
            partyRole: 'DEFENCE',
            partyName: 'Counsel Dvorak',
            partyType: 'person',
            notes: 'Assigned defence',
            createdAt: '2026-11-30T10:05:00.000Z',
          },
        ],
        charges: [
          {
            id: '55555555-5555-4555-8555-555555555555',
            courtCaseId: '11111111-1111-4111-8111-111111111111',
            code: 'SIM-1',
            title: 'Simulated Intrusion',
            description: 'Factual basis',
            status: 'ADMITTED',
            relatedCaseResourceId: null,
            createdAt: '2026-11-30T10:10:00.000Z',
            updatedAt: '2026-11-30T10:10:00.000Z',
          },
        ],
        exhibits: [
          {
            id: '66666666-6666-4666-8666-666666666666',
            courtCaseId: '11111111-1111-4111-8111-111111111111',
            evidenceId: '77777777-7777-4777-8777-777777777777',
            evidenceNumber: 'E-0001',
            evidenceDescription: 'Seized router',
            documentId: null,
            exhibitNumber: 'EX-01',
            status: 'ADMITTED',
            proposedByUserId: actorUuid,
            proposedAt: '2026-11-30T10:15:00.000Z',
            decisionByUserId: actorUuid,
            decidedAt: '2026-11-30T10:20:00.000Z',
            decisionReason: 'Admissible',
            chainOfCustodyCount: 2,
            createdAt: '2026-11-30T10:15:00.000Z',
            updatedAt: '2026-11-30T10:20:00.000Z',
          },
        ],
        hearings: [],
        filings: [
          {
            id: '88888888-8888-4888-8888-888888888888',
            courtCaseId: '11111111-1111-4111-8111-111111111111',
            documentId: '99999999-9999-4999-8999-999999999999',
            documentTitle: 'Defence Brief',
            documentNumber: 'DOC-001',
            filingType: 'DEFENCE_BRIEF',
            filedByUserId: actorUuid,
            filedAt: '2026-11-30T10:25:00.000Z',
            notes: null,
            createdAt: '2026-11-30T10:25:00.000Z',
          },
        ],
        decisions: [
          {
            id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
            courtCaseId: '11111111-1111-4111-8111-111111111111',
            decisionType: 'INTERLOCUTORY_ORDER',
            summary: 'Order text',
            reasoning: 'Reasoning text',
            decidedAt: '2026-11-30T10:30:00.000Z',
            decidedByUserId: actorUuid,
            documentId: null,
            createdAt: '2026-11-30T10:30:00.000Z',
          },
        ],
      },
      disclosures: [
        {
          id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
          courtCaseId: '11111111-1111-4111-8111-111111111111',
          courtCaseNumber: 'CRT-0007',
          targetResourceId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
          targetResourceType: 'evidence',
          targetIdentifier: 'E-001',
          targetTitle: 'Seized Ledger',
          targetHref: '/events/ev/evidence/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
          principalType: 'USER',
          principalId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
          principalLabel: 'Defence Counsel Dvorak',
          reason: 'Initial pre-trial disclosure',
          actorUserId: actorUuid,
          actorDisplayName: 'Prosecutor Novak',
          actorRoles: ['Státní zástupce'],
          actorUnits: ['Prosecution Office'],
          disclosedAt: '2026-11-30T10:26:00.000Z',
          status: 'REVOKED',
          active: false,
          canRevoke: false,
          revokedAt: '2026-11-30T10:40:00.000Z',
          revokedByUserId: actorUuid,
          revokedByDisplayName: 'Judge Svobodova',
          revokedActorRoles: ['Soudce'],
          revokedActorUnits: ['Soudní senát'],
          revocationReason: 'Protective order revoked access to exhibit E-001',
        },
      ],
      requests: [],
      auditHistory: [
        {
          id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          occurredAt: '2026-11-30T10:30:00.000Z',
          action: 'court.decision.issued',
          resourceType: 'court_decision',
          actorDisplayName: 'Judge Svobodova',
          actorRoles: ['Soudce'],
          actorUnits: ['Soudní senát'],
          targetLabel: 'INTERLOCUTORY_ORDER',
          summary: 'Judicial decision issued: INTERLOCUTORY_ORDER',
          reason: null,
        },
      ],
    };

    const sanitized = buildSanitizedCourtExport(report);
    const json = JSON.stringify(sanitized);
    assert.equal(sanitized.simulationOnly, true);
    assert.equal(sanitized.docket.courtCaseNumber, 'CRT-0007');
    assert.equal(sanitized.docket.originatingCaseNumber, 'CASE-0003');
    assert.ok(!json.includes(actorUuid), 'Sanitized JSON export must not expose internal user UUIDs');
    assert.ok(!json.includes('dddddddd-dddd-4ddd-8ddd-dddddddddddd'), 'Sanitized export must not expose disclosure UUID');
    assert.ok(!json.includes('ffffffff-ffff-4fff-8fff-ffffffffffff'), 'Sanitized export must not expose recipient UUID');
    assert.equal(sanitized.disclosures[0]?.status, 'REVOKED');
    assert.equal(sanitized.disclosures[0]?.active, false);
    assert.equal(sanitized.disclosures[0]?.revokedBy, 'Judge Svobodova');
    assert.equal(sanitized.disclosures[0]?.revocationReason, 'Protective order revoked access to exhibit E-001');
    assert.ok(json.includes('Judge Svobodova'));
    assert.ok(json.includes('EX-01'));
    assert.ok(json.includes('DOC-001'));
  });
});
