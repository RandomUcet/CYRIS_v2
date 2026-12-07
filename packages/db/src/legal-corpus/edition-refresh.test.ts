import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planOfficialEditionRefresh, type OfficialEditionHeader } from './edition-refresh.js';
import { EsbirkaSparqlAdapter } from './esbirka-adapters.js';
import { EsbirkaParseError } from './esbirka-parser.js';
import { OfficialSourcePolicyError } from './official-http.js';

const act = '141/1961';
const actPath = '/eli/cz/sb/1961/141';
const actIri = `https://opendata.eselpoint.gov.cz/esel-esb${actPath}`;
const from = '2026-10-31';
const through = '2026-12-06';
const scope = { act, from, through };

const previous: OfficialEditionHeader = {
  act, versionUri: `${actPath}/2026-01-01`, effectiveFrom: '2026-01-01', effectiveTo: '2026-11-01',
};
const succeeding: OfficialEditionHeader = {
  act, versionUri: `${actPath}/2026-11-01`, effectiveFrom: '2026-11-01', effectiveTo: '2027-01-01',
};
const sourceHeader = (date: string, inclusiveEnd: string | null, iri = actIri) => ({
  ver: { value: `${iri}/${date}` }, od: { value: date },
  ...(inclusiveEnd === null ? {} : { do: { value: inclusiveEnd } }),
});

function sparqlResponse(bindings: unknown[]) {
  return new Response(JSON.stringify({ head: { vars: [] }, results: { bindings } }), {
    headers: { 'content-type': 'application/sparql-results+json' },
  });
}

function headerTransport(rows: unknown[], count = rows.length, queries: string[] = []) {
  return new EsbirkaSparqlAdapter({ fetchImpl: async (input) => {
    const query = new URL(String(input)).searchParams.get('query')!;
    queries.push(query);
    return query.includes('COUNT(*)') ? sparqlResponse([{ count: { value: String(count) } }]) : sparqlResponse(rows);
  } });
}

test('discovers and checks a bounded, header-only window spanning a Czech amendment', async () => {
  const queries: string[] = [];
  const adapter = headerTransport([
    sourceHeader('2026-01-01', '2026-10-31'),
    sourceHeader('2026-11-01', '2026-12-31'),
  ], 2, queries);
  const result = await adapter.discoverEditionWindow(scope);
  assert.deepEqual(result.editions, [previous, succeeding]);
  assert.match(result.rawSha256, /^[a-f0-9]{64}$/);
  assert.ok(result.rawByteLength > 0);
  assert.equal(queries.length, 2);
  assert.match(queries[0]!, /COUNT\(\*\)/);
  assert.match(queries[1]!, /STR\(\?do\) >= "2026-10-31"/);
  assert.ok(queries[1]?.includes('<' + actIri + '>'));
  assert.match(queries[1]!, /LIMIT 3$/);
  assert.ok(queries.every(query => !query.includes('text-fragmentu')));
});

test('rejects missing, duplicate, foreign and overlapping official headers', async () => {
  const a = sourceHeader('2026-01-01', '2026-10-31');
  const cases: { rows: unknown[]; count: number; code: string }[] = [
    { rows: [a], count: 2, code: 'INVALID_SCHEMA' },
    { rows: [a, a], count: 2, code: 'OVERLAPPING_VERSIONS' },
    { rows: [sourceHeader('2026-01-01', '2026-10-31', actIri.replace('/141', '/142'))], count: 1, code: 'INVALID_SCHEMA' },
    { rows: [sourceHeader('2026-01-01', null), sourceHeader('2026-11-01', '2026-12-31')], count: 2, code: 'OVERLAPPING_VERSIONS' },
    { rows: [sourceHeader('2027-01-01', null)], count: 1, code: 'INVALID_DATE' },
  ];
  for (const { rows, count, code } of cases) {
    await assert.rejects(() => headerTransport(rows, count).discoverEditionWindow(scope),
      (error: unknown) => error instanceof EsbirkaParseError && error.code === code);
  }
});

test('caps header requests and accepts a confirmed empty window without implying withdrawal', async () => {
  const queries: string[] = [];
  await assert.rejects(() => headerTransport([], 65, queries).discoverEditionWindow(scope),
    (error: unknown) => error instanceof OfficialSourcePolicyError && error.code === 'PAYLOAD_TOO_LARGE');
  assert.equal(queries.length, 1);
  await assert.rejects(() => headerTransport([], 0, queries).discoverEditionWindow({ ...scope, from: '2026-02-31' }));
  assert.equal(queries.length, 1, 'invalid calendars must fail before egress');

  const empty = await headerTransport([]).discoverEditionWindow(scope);
  assert.equal(planOfficialEditionRefresh(empty, []).status, 'NO_VERIFIED_EDITION');
  assert.deepEqual(planOfficialEditionRefresh(empty, [previous]), {
    status: 'KNOWN_EDITION_UNCONFIRMED', candidates: [], unconfirmedEditionUris: [previous.versionUri],
  });
});

test('plans a new edition, a verified predecessor closure, and a content-only recheck', async () => {
  const window = await headerTransport([
    sourceHeader('2026-01-01', '2026-10-31'), sourceHeader('2026-11-01', '2026-12-31'),
  ]).discoverEditionWindow(scope);
  assert.deepEqual(planOfficialEditionRefresh(window, [previous]).candidates, [
    { edition: succeeding, reason: 'MISSING_EDITION' },
  ]);
  assert.deepEqual(planOfficialEditionRefresh(window, [{ ...previous, effectiveTo: null }]).candidates, [
    { edition: previous, reason: 'INTERVAL_CHANGED' },
    { edition: succeeding, reason: 'MISSING_EDITION' },
  ]);
  assert.deepEqual(planOfficialEditionRefresh(window, [previous, succeeding]).candidates, [
    { edition: succeeding, reason: 'CHECK_CONTENT' },
  ]);
});

test('cross-checks the exact complete body against the discovered edition interval', async () => {
  const batchBody = {
    ...sourceHeader(succeeding.effectiveFrom, '2026-12-31'),
    akt: { value: actIri },
    citace: { value: '§ 1' },
    zf: { value: `${actIri}/${succeeding.effectiveFrom}/dokument/norma/par_1` },
    typZneni: { value: 'KONSOL' },
    text: { value: 'Izolovaný příklad pro automatický test ustanovení.' },
  };
  const adapter = new EsbirkaSparqlAdapter({ fetchImpl: async (input) => {
    const query = new URL(String(input)).searchParams.get('query')!;
    assert.match(query, /STR\(\?od\) IN \("2026-11-01"\)/);
    return query.includes('COUNT(*)') ? sparqlResponse([{ count: { value: '1' } }]) : sparqlResponse([batchBody]);
  } });
  assert.equal((await adapter.fetchVerifiedEdition(succeeding)).provisions[0]?.effectiveTo, succeeding.effectiveTo);
  await assert.rejects(() => adapter.fetchVerifiedEdition({ ...succeeding, effectiveTo: null }),
    (error: unknown) => error instanceof EsbirkaParseError && error.code === 'INVALID_SCHEMA');
});
