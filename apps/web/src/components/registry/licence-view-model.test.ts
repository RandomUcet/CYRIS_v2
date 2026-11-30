import assert from 'node:assert/strict';
import test from 'node:test';
import { getLicenceDictionary, type LicenceLocale } from './licence-i18n';
import {
  buildLicencePrintModel,
  buildLicenceValidityViewModel,
  buildOwnershipAuthorityRows,
  formatLicenceHistorySummary,
  getAllowedTransitions,
  transitionRequiresReason,
  type LicenceDossierData,
} from './licence-view-model';

const sampleDossier: LicenceDossierData = {
  licence: {
    id: '11111111-1111-4111-8111-111111111111',
    eventId: '22222222-2222-4222-8222-222222222222',
    identifier: 'LIC-000042',
    title: 'Firearms Permit Group E',
    category: 'FIREARMS',
    licenceNumber: 'ZP-2030-0441',
    validFrom: '2030-05-01',
    validUntil: '2030-05-10',
    status: 'ISSUED',
    description: 'Scenario permit for concealed carry.',
    visibility: 'EVENT',
    asOfDate: '2030-05-05',
    effectiveStatus: 'VALID',
    createdAt: '2030-05-01T08:00:00.000Z',
    updatedAt: '2030-05-05T09:00:00.000Z',
  },
  scenarioClock: {
    asOfDate: '2030-05-05',
    asOfTimestamp: '2030-05-05T10:00:00.000Z',
    timezone: 'Europe/Prague',
    mode: 'SCENARIO_TIME',
    paused: false,
    speedMultiplier: 1,
  },
  authority: {
    effectiveStatus: 'VALID',
    hasActiveLegalAuthority: true,
    reasonCode: 'ACTIVE_AUTHORITY',
    ownershipDistinctNotice: true,
  },
  holder: {
    id: '33333333-3333-4333-8333-333333333333',
    resourceType: 'person',
    identifier: 'PER-000101',
    label: 'Jan Dvorak',
    relationshipId: 'rel-h1',
  },
  issuer: {
    id: '44444444-4444-4444-8444-444444444444',
    resourceType: 'organisation',
    identifier: 'ORG-000101',
    label: 'Regional Firearms Authority',
    relationshipId: 'rel-i1',
  },
  linkedObjects: [
    {
      relationshipId: 'rel-l1',
      relationshipType: 'AUTHORIZES',
      direction: 'OUTGOING',
      createdAt: '2030-05-01T08:05:00.000Z',
      note: 'Duty sidearm',
      confersAuthority: true,
      resource: {
        id: '55555555-5555-4555-8555-555555555555',
        resourceType: 'weapon',
        identifier: 'WPN-000101',
        label: 'CZ P-10C',
        subtitle: 'PISTOL · S/N CZ-991001',
      },
    },
  ],
  holderOwnedWeapons: [
    {
      weaponId: '55555555-5555-4555-8555-555555555555',
      identifier: 'WPN-000101',
      label: 'CZ P-10C',
      category: 'PISTOL',
      serialNumber: 'CZ-991001',
      ownershipRelationshipId: 'rel-o1',
      explicitlyCoveredByThisLicence: true,
      licenceConfersAuthority: true,
      authorityAssessment: 'AUTHORIZED_BY_THIS_LICENCE',
    },
    {
      weaponId: '66666666-6666-4666-8666-666666666666',
      identifier: 'WPN-000102',
      label: 'CZ BREN 2',
      category: 'RIFLE',
      serialNumber: 'CZ-882002',
      ownershipRelationshipId: 'rel-o2',
      explicitlyCoveredByThisLicence: false,
      licenceConfersAuthority: false,
      authorityAssessment: 'OWNED_NOT_COVERED_BY_THIS_LICENCE',
    },
  ],
  history: [
    {
      id: 'h-1',
      occurredAt: '2030-05-01T08:00:00.000Z',
      action: 'registry.licence.created',
      actorDisplayName: 'BPS Investigator A',
      reason: null,
      previousStatus: null,
      nextStatus: 'ISSUED',
      changedFields: [],
      asOfDate: '2030-05-01',
      relationshipType: null,
      holderChange: null,
      issuerChange: null,
      linkedTarget: null,
    },
    {
      id: 'h-2',
      occurredAt: '2030-05-04T11:30:00.000Z',
      action: 'registry.licence.suspended',
      actorDisplayName: 'BPS Investigator A',
      reason: 'Compliance check',
      previousStatus: 'ISSUED',
      nextStatus: 'SUSPENDED',
      changedFields: ['status'],
      asOfDate: '2030-05-04',
      relationshipType: null,
      holderChange: null,
      issuerChange: null,
      linkedTarget: null,
    },
  ],
  permissions: {
    canEdit: true,
    canManageLinks: true,
    canViewTimeline: true,
  },
};

test('4-locale dictionary provides complete localized copy for cs, en, de, pl', () => {
  const locales: LicenceLocale[] = ['cs', 'en', 'de', 'pl'];
  const tabLabels = new Set<string>();
  const ownershipTitles = new Set<string>();

  for (const loc of locales) {
    const dict = getLicenceDictionary(loc);
    assert.ok(dict.tabLabel.length > 3);
    assert.ok(dict.ownershipDistinctTitle.length > 5);
    assert.ok(dict.ownershipDistinctBody.length > 20);
    assert.ok(dict.reassignSelectPrincipalError.length > 10);
    assert.notEqual(dict.reassignSelectPrincipalError, dict.newHolderLabel);
    assert.ok(dict.printSimulationBanner.includes('CYRIS'));
    assert.ok(dict.printDocumentTitle.length > 5);
    for (const cat of ['DRIVING', 'FIREARMS', 'PROFESSIONAL', 'BUSINESS', 'SECURITY', 'OTHER']) {
      assert.ok(dict.categories[cat], `Missing category ${cat} in ${loc}`);
    }
    for (const st of ['VALID', 'NOT_YET_VALID', 'EXPIRED', 'SUSPENDED', 'REVOKED', 'ARCHIVED']) {
      assert.ok(dict.effectiveStatuses[st], `Missing effective status ${st} in ${loc}`);
    }
    tabLabels.add(dict.tabLabel);
    ownershipTitles.add(dict.ownershipDistinctTitle);
  }

  // All 4 locales have distinct localized headings
  assert.equal(tabLabels.size, 4);
  assert.equal(ownershipTitles.size, 4);
});

test('validity view model evaluates scenario date, boundary dates, and checkDate accurately', () => {
  const validVm = buildLicenceValidityViewModel(sampleDossier.licence, '2030-05-11', 'en');
  assert.equal(validVm.effectiveStatus, 'VALID');
  assert.equal(validVm.tone, 'valid');
  assert.equal(validVm.hasActiveLegalAuthority, true);
  assert.equal(validVm.checkDateStatus, 'EXPIRED');
  assert.equal(validVm.checkDateTone, 'danger');

  const notYetVm = buildLicenceValidityViewModel(sampleDossier.licence, '2030-04-30', 'cs');
  assert.equal(notYetVm.checkDateStatus, 'NOT_YET_VALID');
  assert.equal(notYetVm.checkDateTone, 'warning');
  assert.equal(notYetVm.checkDateLabel, 'Dosud neúčinné');

  const revokedVm = buildLicenceValidityViewModel(
    { ...sampleDossier.licence, status: 'REVOKED', effectiveStatus: 'REVOKED' },
    '2030-05-05',
    'de'
  );
  assert.equal(revokedVm.hasActiveLegalAuthority, false);
  assert.equal(revokedVm.tone, 'danger');
  assert.equal(revokedVm.checkDateStatus, 'REVOKED');
  assert.equal(revokedVm.badgeLabel, 'Widerrufen');
});

test('ownership vs authority rows and print view model separate OWNS from active legal authority', () => {
  const rows = buildOwnershipAuthorityRows(sampleDossier, 'pl');
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.licenceConfersAuthority, true);
  assert.equal(rows[0]?.tone, 'valid');
  assert.equal(rows[1]?.licenceConfersAuthority, false);
  assert.equal(rows[1]?.tone, 'warning');
  assert.match(rows[1]!.ownershipLabel, /OWNS/);

  const suspendedDossier: LicenceDossierData = {
    ...sampleDossier,
    licence: { ...sampleDossier.licence, status: 'SUSPENDED', effectiveStatus: 'SUSPENDED' },
    authority: { ...sampleDossier.authority, effectiveStatus: 'SUSPENDED', hasActiveLegalAuthority: false },
    holderOwnedWeapons: [
      {
        ...sampleDossier.holderOwnedWeapons[0]!,
        licenceConfersAuthority: false,
        authorityAssessment: 'OWNED_WITHOUT_ACTIVE_AUTHORITY',
      },
    ],
  };
  const suspendedRows = buildOwnershipAuthorityRows(suspendedDossier, 'en');
  assert.equal(suspendedRows[0]?.tone, 'danger');
  assert.equal(suspendedRows[0]?.licenceConfersAuthority, false);

  const printModel = buildLicencePrintModel(sampleDossier, 'cs');
  assert.equal(printModel.locale, 'cs');
  assert.equal(printModel.identifier, 'LIC-000042');
  assert.equal(printModel.asOfDate, '2030-05-05');
  assert.equal(printModel.timezone, 'Europe/Prague');
  assert.equal(printModel.holderDisplay, 'PER-000101 · Jan Dvorak');
  assert.equal(printModel.issuerDisplay, 'ORG-000101 · Regional Firearms Authority');
  assert.equal(printModel.linkedObjects.length, 1);
  assert.equal(printModel.ownershipRows.length, 2);
  assert.equal(printModel.historyRows.length, 2);
  assert.match(printModel.ownershipDistinctTitle, /Vlastnictví/);

  const histSummary = formatLicenceHistorySummary(sampleDossier.history[1]!, 'en');
  assert.equal(histSummary.actionLabel, 'Licence suspended');
  assert.match(histSummary.detailLine, /Compliance check/);
});

test('allowed transitions and reason requirements match backend rules', () => {
  assert.deepEqual(getAllowedTransitions('ISSUED'), ['SUSPENDED', 'REVOKED', 'ARCHIVED']);
  assert.deepEqual(getAllowedTransitions('SUSPENDED'), ['ISSUED', 'REVOKED', 'ARCHIVED']);
  assert.deepEqual(getAllowedTransitions('REVOKED'), ['ARCHIVED']);
  assert.deepEqual(getAllowedTransitions('ARCHIVED'), []);
  assert.equal(transitionRequiresReason('ISSUED', 'SUSPENDED'), true);
  assert.equal(transitionRequiresReason('ISSUED', 'REVOKED'), true);
  assert.equal(transitionRequiresReason('SUSPENDED', 'ISSUED'), true);
  assert.equal(transitionRequiresReason('REVOKED', 'ARCHIVED'), false);
});
