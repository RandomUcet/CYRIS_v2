import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assessWeaponOwnershipVsAuthority,
  canTransitionLicenceStatus,
  evaluateLicenceAuthority,
  licenceTransitionAuditAction,
  licenceTransitionRequiresReason,
  parseCreateLicenceLink,
  parseLicenceListExtraFilters,
  parseReassignLicencePrincipals,
  parseRenewLicence,
  parseTransitionLicenceStatus,
  resolveExerciseClockSnapshot,
} from './licence-policy.js';

test('licence status transition matrix enforces lifecycle invariants', () => {
  assert.equal(canTransitionLicenceStatus('ISSUED', 'SUSPENDED'), true);
  assert.equal(canTransitionLicenceStatus('ISSUED', 'REVOKED'), true);
  assert.equal(canTransitionLicenceStatus('ISSUED', 'ARCHIVED'), true);
  assert.equal(canTransitionLicenceStatus('ISSUED', 'ISSUED'), false);

  assert.equal(canTransitionLicenceStatus('SUSPENDED', 'ISSUED'), true);
  assert.equal(canTransitionLicenceStatus('SUSPENDED', 'REVOKED'), true);
  assert.equal(canTransitionLicenceStatus('SUSPENDED', 'ARCHIVED'), true);

  // Revoked licences cannot be reinstated; they may only be archived.
  assert.equal(canTransitionLicenceStatus('REVOKED', 'ISSUED'), false);
  assert.equal(canTransitionLicenceStatus('REVOKED', 'SUSPENDED'), false);
  assert.equal(canTransitionLicenceStatus('REVOKED', 'ARCHIVED'), true);

  // Archived is terminal.
  assert.equal(canTransitionLicenceStatus('ARCHIVED', 'ISSUED'), false);
  assert.equal(canTransitionLicenceStatus('ARCHIVED', 'SUSPENDED'), false);
  assert.equal(canTransitionLicenceStatus('ARCHIVED', 'REVOKED'), false);
});

test('status transitions require reason for suspend, revoke, and reinstatement', () => {
  assert.equal(licenceTransitionRequiresReason('ISSUED', 'SUSPENDED'), true);
  assert.equal(licenceTransitionRequiresReason('ISSUED', 'REVOKED'), true);
  assert.equal(licenceTransitionRequiresReason('SUSPENDED', 'ISSUED'), true);
  assert.equal(licenceTransitionRequiresReason('SUSPENDED', 'REVOKED'), true);
  assert.equal(licenceTransitionRequiresReason('ISSUED', 'ARCHIVED'), false);
  assert.equal(licenceTransitionRequiresReason('REVOKED', 'ARCHIVED'), false);

  assert.equal(licenceTransitionAuditAction('ISSUED', 'SUSPENDED'), 'registry.licence.suspended');
  assert.equal(licenceTransitionAuditAction('ISSUED', 'REVOKED'), 'registry.licence.revoked');
  assert.equal(licenceTransitionAuditAction('SUSPENDED', 'ISSUED'), 'registry.licence.reinstated');
  assert.equal(licenceTransitionAuditAction('REVOKED', 'ARCHIVED'), 'registry.licence.archived');
});

test('scenario clock resolution uses exercise timezone, respects pause, and falls back from invalid timezone', () => {
  // 2030-05-01T22:30:00Z is 2030-05-02 00:30 in Europe/Prague (CEST = UTC+2)
  const scenarioInstant = new Date('2030-05-01T22:30:00.000Z');
  const pragueSnapshot = resolveExerciseClockSnapshot(
    'Europe/Prague',
    {
      mode: 'SCENARIO_TIME',
      pausedScenarioTime: scenarioInstant,
      speedMultiplier: 1,
    },
    new Date('2026-01-01T00:00:00.000Z')
  );
  assert.equal(pragueSnapshot.asOfDate, '2030-05-02');
  assert.equal(pragueSnapshot.timezone, 'Europe/Prague');
  assert.equal(pragueSnapshot.paused, true);

  // Legacy paused clock with pausedAt but null pausedScenarioTime freezes at pausedAt
  const legacyPaused = resolveExerciseClockSnapshot(
    'UTC',
    {
      mode: 'SCENARIO_TIME',
      scenarioBaseTime: new Date('2030-06-10T00:00:00.000Z'),
      realBaseTime: new Date('2026-01-01T00:00:00.000Z'),
      pausedAt: new Date('2026-01-02T00:00:00.000Z'),
      pausedScenarioTime: null,
      speedMultiplier: 1,
    },
    new Date('2026-01-20T00:00:00.000Z')
  );
  assert.equal(legacyPaused.asOfDate, '2030-06-11');
  assert.equal(legacyPaused.paused, true);

  // Invalid timezone gracefully falls back to UTC rather than returning null
  const invalidTz = resolveExerciseClockSnapshot(
    'Not/A_Real_Zone',
    {
      mode: 'SCENARIO_TIME',
      pausedScenarioTime: new Date('2030-05-01T12:00:00.000Z'),
    }
  );
  assert.equal(invalidTz.timezone, 'UTC');
  assert.equal(invalidTz.asOfDate, '2030-05-01');
});

test('evaluateLicenceAuthority handles inclusive dates and status overrides', () => {
  assert.equal(
    evaluateLicenceAuthority('ISSUED', '2030-05-01', '2030-05-10', '2030-04-30').effectiveStatus,
    'NOT_YET_VALID'
  );
  assert.equal(
    evaluateLicenceAuthority('ISSUED', '2030-05-01', '2030-05-10', '2030-04-30').hasActiveLegalAuthority,
    false
  );
  // Inclusive boundaries
  assert.equal(
    evaluateLicenceAuthority('ISSUED', '2030-05-01', '2030-05-10', '2030-05-01').hasActiveLegalAuthority,
    true
  );
  assert.equal(
    evaluateLicenceAuthority('ISSUED', '2030-05-01', '2030-05-10', '2030-05-10').hasActiveLegalAuthority,
    true
  );
  assert.equal(
    evaluateLicenceAuthority('ISSUED', '2030-05-01', '2030-05-10', '2030-05-11').effectiveStatus,
    'EXPIRED'
  );
  assert.equal(
    evaluateLicenceAuthority('SUSPENDED', '2030-05-01', '2030-05-10', '2030-05-05').hasActiveLegalAuthority,
    false
  );
  assert.equal(
    evaluateLicenceAuthority('REVOKED', '2030-05-01', '2030-05-10', '2030-05-05').hasActiveLegalAuthority,
    false
  );
});

test('assessWeaponOwnershipVsAuthority strictly separates weapon ownership from valid legal authority', () => {
  const covered = new Set(['wpn-1']);

  assert.deepEqual(
    assessWeaponOwnershipVsAuthority({
      weaponId: 'wpn-1',
      licenceEffectiveStatus: 'VALID',
      linkedAuthorizationWeaponIds: covered,
    }),
    {
      explicitlyCoveredByThisLicence: true,
      licenceConfersAuthority: true,
      authorityAssessment: 'AUTHORIZED_BY_THIS_LICENCE',
    }
  );

  // Owned weapon covered by a SUSPENDED/REVOKED/EXPIRED licence has NO active authority
  for (const inactiveStatus of ['SUSPENDED', 'REVOKED', 'EXPIRED', 'NOT_YET_VALID', 'ARCHIVED'] as const) {
    assert.deepEqual(
      assessWeaponOwnershipVsAuthority({
        weaponId: 'wpn-1',
        licenceEffectiveStatus: inactiveStatus,
        linkedAuthorizationWeaponIds: covered,
      }),
      {
        explicitlyCoveredByThisLicence: true,
        licenceConfersAuthority: false,
        authorityAssessment: 'OWNED_WITHOUT_ACTIVE_AUTHORITY',
      }
    );
  }

  // Owned weapon NOT linked to this licence is NEVER authorized by ownership alone
  assert.deepEqual(
    assessWeaponOwnershipVsAuthority({
      weaponId: 'wpn-unlicensed',
      licenceEffectiveStatus: 'VALID',
      linkedAuthorizationWeaponIds: covered,
    }),
    {
      explicitlyCoveredByThisLicence: false,
      licenceConfersAuthority: false,
      authorityAssessment: 'OWNED_NOT_COVERED_BY_THIS_LICENCE',
    }
  );
});

test('input parsers reject OWNS on licence links, unknown keys, and invalid filters', () => {
  const validUuid = '11111111-1111-4111-8111-111111111111';

  const ownsAttempt = parseCreateLicenceLink({
    targetResourceId: validUuid,
    relationshipType: 'OWNS',
  });
  assert.equal(ownsAttempt.success, false);
  if (!ownsAttempt.success) {
    assert.match(ownsAttempt.message, /ownership/i);
  }

  const okLink = parseCreateLicenceLink({
    targetResourceId: validUuid,
    relationshipType: 'AUTHORIZES',
    note: 'Covers duty sidearm',
  });
  assert.equal(okLink.success, true);

  assert.equal(
    parseTransitionLicenceStatus({ status: 'SUSPENDED', reason: 'Under review', extra: true }).success,
    false
  );
  assert.equal(
    parseReassignLicencePrincipals({ reason: 'Missing principals' }).success,
    false
  );
  assert.equal(
    parseReassignLicencePrincipals({ holderId: validUuid, reason: 'ok' }).success,
    false
  );
  assert.equal(
    parseReassignLicencePrincipals({ holderId: validUuid, reason: 'Transfer approved' }).success,
    true
  );

  assert.equal(parseLicenceListExtraFilters({ category: 'FIREARMS', status: 'ISSUED' }).success, true);
  assert.equal(parseLicenceListExtraFilters({ category: 'INVALID' }).success, false);
  assert.equal(parseLicenceListExtraFilters({ status: 'BOGUS' }).success, false);

  assert.equal(parseRenewLicence({ validUntil: '2028-12-31', reason: 'Extended inspection pass' }).success, true);
  assert.equal(parseRenewLicence({ validUntil: '2028-02-30' }).success, false);
  assert.equal(parseRenewLicence({ validUntil: '2028-12-31', reason: 'ab' }).success, false);
  assert.equal(parseRenewLicence({ validUntil: '2028-12-31', extra: true }).success, false);

  const soonEval = evaluateLicenceAuthority('ISSUED', '2026-01-01', '2026-06-25', '2026-06-10');
  assert.equal(soonEval.expiringSoon, true);
  const laterEval = evaluateLicenceAuthority('ISSUED', '2026-01-01', '2026-09-01', '2026-06-10');
  assert.equal(laterEval.expiringSoon, false);
});
