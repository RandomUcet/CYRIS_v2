import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { verifyDatedCoreEditions, type DatedCorpusEdition } from './edition-promotion.js';
import { CYRIS_CORE_STATUTES } from './types.js';

const scopeDate = '2026-12-06';
const precedingDate = '2026-11-01';
const amendedAct = '141/1961';

function officialEdition(act: string, effectiveFrom: string, effectiveTo: string | null = null): DatedCorpusEdition {
  const [number, year] = act.split('/');
  return {
    act,
    versionUri: `/eli/cz/sb/${year}/${number}/${effectiveFrom}`,
    effectiveFrom,
    effectiveTo,
    versionType: 'KONSOL',
    sourceChannel: 'ESBIRKA_SPARQL',
    repealed: false,
    repealDate: null,
  };
}

const coverage = CYRIS_CORE_STATUTES.map(act => officialEdition(act, precedingDate));
const coveredEdition = coverage.find(edition => edition.act === amendedAct)!;
const otherActs = coverage.filter(edition => edition.act !== amendedAct);

describe('Same-date official edition promotion', () => {
  it('accepts adjoining official editions while preserving the original all-act date', () => {
    const historical = officialEdition(amendedAct, '2026-01-01', precedingDate);
    verifyDatedCoreEditions([...otherActs, historical, coveredEdition], scopeDate);
  });

  it('rejects a missing core act on the exclusive end of its coverage', () => {
    const insufficient = officialEdition(amendedAct, precedingDate, scopeDate);
    assert.throws(() => verifyDatedCoreEditions([...otherActs, insufficient], scopeDate), /all core acts on the original scope date/);
  });

  it('rejects overlapping editions even when the effective date is outside their overlap', () => {
    const overlapping = officialEdition(amendedAct, '2026-01-01', '2026-11-02');
    assert.throws(() => verifyDatedCoreEditions([...otherActs, overlapping, coveredEdition], scopeDate), /intervals overlap/);
  });

  it('requires canonical official edition metadata for every retained act', () => {
    const noncanonical = {...coveredEdition, versionUri: '/eli/cz/sb/1961/141/2026-10-31'};
    const outOfScope = officialEdition('99/2020', precedingDate);
    for (const edition of [noncanonical, outOfScope]) {
      assert.throws(() => verifyDatedCoreEditions([...coverage, edition], scopeDate), /verified official editions of the original core acts/);
    }
  });
});
