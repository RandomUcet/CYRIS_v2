import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EsbirkaSparqlAdapter } from './esbirka-adapters.js';
import { EsbirkaParseError } from './esbirka-parser.js';
import { OfficialSourcePolicyError } from './official-http.js';

const act = '40/2009';
const actIri = 'https://opendata.eselpoint.gov.cz/esel-esb/eli/cz/sb/2009/40';
const edition = `${actIri}/2025-01-01`;
const makeRow = (path: string, text?: string) => ({
  akt: { value: actIri },
  ver: { value: edition },
  od: { value: '2025-01-01' },
  do: { value: '2025-12-31' },
  zf: { value: `${edition}/dokument/${path}` },
  ...(text ? { text: { value: text } } : {}),
});

function response(bindings: unknown[]) {
  return new Response(JSON.stringify({ head: { vars: [] }, results: { bindings } }), {
    headers: { 'content-type': 'application/sparql-results+json' },
  });
}

test('joins bounded official edition pages before assembling provisions across a page boundary', async () => {
  const firstPage = [
    ...Array.from({ length: 1499 }, (_, index) => makeRow(`a_${String(index).padStart(4, '0')}`)),
    makeRow('par_23', 'Izolovaný příklad nadpisu testovacího ustanovení.'),
  ];
  const secondPage = [makeRow('par_23/odst_1', 'Izolovaný příklad druhé části z další stránky.')];
  const queries: string[] = [];
  const fetchImpl: typeof fetch = async (input) => {
    const query = new URL(String(input)).searchParams.get('query')!;
    queries.push(query);
    if (queries.length === 1) return response([{ count: { value: '1501' } }]);
    return response(queries.length === 2 ? firstPage : secondPage);
  };

  const batch = await new EsbirkaSparqlAdapter({ fetchImpl })
    .fetchNormalizedBatch({ acts: [act], effectiveOn: '2025-12-31' });

  assert.equal(queries.length, 3);
  assert.match(queries[0]!, /COUNT\(\*\)/);
  assert.match(queries[0]!, /STR\(\?do\) >= "2025-12-31"/);
  assert.match(queries[1]!, /ORDER BY STR\(\?zf\) LIMIT 1500$/);
  assert.ok(queries[2]?.includes(`FILTER(STR(?zf) > "${firstPage.at(-1)?.zf.value}")`));
  assert.match(queries[2]!, /LIMIT 2$/);
  assert.equal(batch.provisions.length, 1);
  assert.match(batch.provisions[0]!.text, /druhé části z další stránky/);
  assert.equal(batch.provisions[0]!.effectiveTo, '2026-01-01');
  assert.match(batch.rawSha256, /^[a-f0-9]{64}$/);
});

test('rejects short, overfilled or inconsistent official edition pages without returning a partial batch', async () => {
  const row = makeRow('par_23', 'Izolovaný příklad testovacího ustanovení.');
  for (const [count, rows] of [[2, [row]], [1, [row, row]], [2, [row, row]]] as const) {
    let request = 0;
    const fetchImpl: typeof fetch = async () => ++request === 1
      ? response([{ count: { value: String(count) } }])
      : response([...rows]);
    await assert.rejects(
      () => new EsbirkaSparqlAdapter({ fetchImpl }).fetchNormalizedBatch({ acts: [act], versionDates: ['2025-01-01'] }),
      (error: unknown) => error instanceof EsbirkaParseError && error.code === 'INVALID_SCHEMA',
    );
  }
});

test('rejects noncalendar scopes before egress and excessive editions before fetching fragments', async () => {
  let requests = 0;
  const adapter = new EsbirkaSparqlAdapter({ fetchImpl: async () => {
    requests++;
    return response([{ count: { value: '15001' } }]);
  } });
  await assert.rejects(
    () => adapter.fetchNormalizedBatch({ acts: [act], effectiveOn: '2025-02-31' }),
    (error: unknown) => error instanceof OfficialSourcePolicyError && error.code === 'OUTBOUND_CASE_CONTEXT_FORBIDDEN',
  );
  assert.equal(requests, 0);
  await assert.rejects(
    () => adapter.fetchNormalizedBatch({ acts: [act], effectiveOn: '2025-12-31' }),
    (error: unknown) => error instanceof OfficialSourcePolicyError && error.code === 'PAYLOAD_TOO_LARGE',
  );
  assert.equal(requests, 1);
});
