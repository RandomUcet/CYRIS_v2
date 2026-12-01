import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import {
  assertAllowedOfficialUrl,
  assertCanonicalActIdentifiers,
  CzechJudikaturaProvider,
  EsbirkaOpenDataDumpAdapter,
  EsbirkaParseError,
  EsbirkaRestApiAdapter,
  EsbirkaSparqlAdapter,
  EurLexProvider,
  fetchOfficialResourceBounded,
  gunzipBounded,
  inclusiveEndToExclusiveEffectiveTo,
  LegalCorpusStagingStore,
  OFFICIAL_ESBIRKA_OPENDATA_HOSTS,
  OfficialSourcePolicyError,
  parseEsbirkaOpenDataDumpBundle,
  parseEsbirkaSparqlResponse,
  sanitizeEsbirkaFragmentText,
  toPr119BulkImportBatches,
  validateCorpusProvisions,
  type LegalCorpusSourceProvider,
  type RawFetchedCorpusBatch,
  type SourceAvailabilityStatus,
} from './index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.join(__dirname, 'fixtures');

async function loadJsonFixture(name: string): Promise<Record<string, unknown>> {
  const raw = await readFile(path.join(FIXTURES_DIR, name), 'utf8');
  return JSON.parse(raw) as Record<string, unknown>;
}

describe('Official e-Sbírka Parser — Real Verified MV ČR Samples', () => {
  it('parses real MV ČR SPARQL samples (2/1993, 40/2009, 273/2008) with exact inclusive->exclusive dates', async () => {
    const fixture = await loadJsonFixture('esbirka-sparql-real-samples.json');
    const result = parseEsbirkaSparqlResponse(fixture['sparql'], {
      capturedAt: '2026-12-01T12:58:00.000Z',
    });

    assert.ok(result.provisions.length >= 6, `Expected >=6 assembled provisions, got ${result.provisions.length}`);

    // Verify 2/1993 Sb. Čl. 6 historical (1999-01-01) vs amended (2021-10-01)
    const cl6Old = result.provisions.find(
      (p) => p.act === '2/1993' && p.provision.includes('Čl. 6') && p.effectiveFrom === '1999-01-01',
    );
    const cl6New = result.provisions.find(
      (p) => p.act === '2/1993' && p.provision.includes('Čl. 6') && p.effectiveFrom === '2021-10-01',
    );
    assert.ok(cl6Old, 'Missing 2/1993 Čl. 6 (1999-01-01)');
    assert.ok(cl6New, 'Missing 2/1993 Čl. 6 (2021-10-01)');
    assert.equal(cl6Old.sourceInclusiveEffectiveTo, '2021-09-30');
    assert.equal(cl6Old.effectiveTo, '2021-10-01'); // Exclusive upper bound -> zero blackout gap!
    assert.equal(cl6New.effectiveTo, null);
    assert.ok(!cl6Old.text.includes('i se zbraní'), '1999 text must not contain 2021 amendment');
    assert.ok(cl6New.text.includes('i se zbraní'), '2021 text must contain real weapon self-defense clause');
    assert.ok(!cl6Old.provision.includes('  '), 'Double spaces from raw MV ČR citation must be collapsed');

    // Verify 40/2009 Sb. § 138 damage threshold amendment (2010 vs 2025)
    const par138Old = result.provisions.find(
      (p) => p.act === '40/2009' && p.provision === '§ 138' && p.effectiveFrom === '2010-01-01',
    );
    const par138New = result.provisions.find(
      (p) => p.act === '40/2009' && p.provision === '§ 138' && p.effectiveFrom === '2025-01-01',
    );
    assert.ok(par138Old, 'Missing 40/2009 § 138 (2010-01-01)');
    assert.ok(par138New, 'Missing 40/2009 § 138 (2025-01-01)');
    assert.equal(par138Old.sourceInclusiveEffectiveTo, '2011-06-30');
    assert.equal(par138Old.effectiveTo, '2011-07-01');
    assert.equal(par138New.sourceInclusiveEffectiveTo, '2025-02-10');
    assert.equal(par138New.effectiveTo, '2025-02-11');
    assert.ok(par138Old.text.includes('5 000'), '2010 § 138 must reflect 5 000 Kč threshold');
    assert.ok(par138New.text.includes('10 000'), '2025 § 138 must reflect 10 000 Kč threshold');

    // Verify 40/2009 Sb. § 205 HTML sanitization, heading extraction, cross-ref preservation, official URL
    const par205 = result.provisions.find(
      (p) => p.act === '40/2009' && p.provision === '§ 205' && p.effectiveFrom === '2025-01-01',
    );
    assert.ok(par205, 'Missing 40/2009 § 205 (2025-01-01)');
    assert.equal(par205.heading, 'Krádež');
    assert.equal(par205.sourceUrl, 'https://e-sbirka.gov.cz/sb/2009/40/2025-01-01#par_205');
    assert.ok(!par205.text.includes('<var>') && !par205.text.includes('<a '), 'All HTML tags must be stripped');
    assert.ok(par205.crossReferenceIds.includes('36752317'), 'Internal cross-reference IDs must be preserved');

    // Verify 273/2008 Sb. Police Act provisions
    const police2 = result.provisions.find((p) => p.act === '273/2008' && p.provision === '§ 2');
    const police24 = result.provisions.find((p) => p.act === '273/2008' && p.provision === '§ 24');
    assert.ok(police2, 'Missing 273/2008 § 2');
    assert.ok(police24, 'Missing 273/2008 § 24');

    // Verify PR #119 bulk-import projection passes strict schema validation
    const batches = toPr119BulkImportBatches(result.provisions);
    assert.equal(batches.length, 1);
    assert.equal(batches[0]!.sources.length, result.provisions.length);
    for (const s of batches[0]!.sources) {
      assert.equal(s.confirmedSource, true);
      assert.ok(s.sourceUrl.startsWith('https://e-sbirka.gov.cz/'));
    }
  });

  it('parses real Open Data dump bundle, skips VYHLZNE baseline duplicates, and handles gzipped air-gapped mirror', async () => {
    const dumpFixture = await loadJsonFixture('esbirka-opendata-dump-sample.json');
    const parsed = parseEsbirkaOpenDataDumpBundle(dumpFixture, {
      capturedAt: '2026-12-01T13:00:00.000Z',
    });

    assert.equal(parsed.provisions.length, 2);
    assert.equal(parsed.provisions[0]!.effectiveFrom, '1999-01-01');
    assert.equal(parsed.provisions[0]!.effectiveTo, '2021-10-01');
    assert.equal(parsed.provisions[1]!.effectiveFrom, '2021-10-01');
    assert.equal(parsed.provisions[1]!.effectiveTo, null);

    // Round-trip through EsbirkaOpenDataDumpAdapter reading a real .json.gz archive
    const dir = await mkdtemp(path.join(tmpdir(), 'cyris-ai04-gz-'));
    try {
      const gzPath = path.join(dir, 'bundle.json.gz');
      await writeFile(gzPath, gzipSync(Buffer.from(JSON.stringify(dumpFixture), 'utf8')));
      const adapter = new EsbirkaOpenDataDumpAdapter({ localBundlePath: gzPath });
      const batch = await adapter.fetchNormalizedBatch({ acts: ['2/1993'] });
      assert.equal(batch.channel, 'ESBIRKA_OPENDATA_DUMP');
      assert.equal(batch.provisions.length, 2);
      assert.equal(batch.rawSha256.length, 64);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('handles leap-year inclusive->exclusive date conversion accurately', () => {
    assert.equal(inclusiveEndToExclusiveEffectiveTo('2024-02-28'), '2024-02-29');
    assert.equal(inclusiveEndToExclusiveEffectiveTo('2024-02-29'), '2024-03-01');
    assert.equal(inclusiveEndToExclusiveEffectiveTo('2025-12-31'), '2026-01-01');
    assert.equal(inclusiveEndToExclusiveEffectiveTo(null), null);
    assert.throws(() => inclusiveEndToExclusiveEffectiveTo('2025-02-30'), EsbirkaParseError);
    assert.throws(() => inclusiveEndToExclusiveEffectiveTo('0000-00-00'), EsbirkaParseError);
  });
});

describe('Security & Fail-Closed Negative Controls', () => {
  it('blocks disallowed hosts, non-HTTPS, credentials, custom ports, and private IPs', () => {
    assert.throws(
      () => assertAllowedOfficialUrl('http://opendata.eselpoint.gov.cz/sparql', OFFICIAL_ESBIRKA_OPENDATA_HOSTS),
      (err: unknown) => err instanceof OfficialSourcePolicyError && err.code === 'DISALLOWED_PROTOCOL',
    );
    assert.throws(
      () => assertAllowedOfficialUrl('https://evil.example/sparql', OFFICIAL_ESBIRKA_OPENDATA_HOSTS),
      (err: unknown) => err instanceof OfficialSourcePolicyError && err.code === 'DISALLOWED_HOST',
    );
    assert.throws(
      () => assertAllowedOfficialUrl('https://user:pass@opendata.eselpoint.gov.cz/sparql', OFFICIAL_ESBIRKA_OPENDATA_HOSTS),
      (err: unknown) => err instanceof OfficialSourcePolicyError && err.code === 'CREDENTIALS_IN_URL',
    );
    assert.throws(
      () => assertAllowedOfficialUrl('https://opendata.eselpoint.gov.cz:8443/sparql', OFFICIAL_ESBIRKA_OPENDATA_HOSTS),
      (err: unknown) => err instanceof OfficialSourcePolicyError && err.code === 'DISALLOWED_PORT',
    );
    assert.throws(
      () => assertAllowedOfficialUrl('https://127.0.0.1/sparql', ['127.0.0.1']),
      (err: unknown) => err instanceof OfficialSourcePolicyError && err.code === 'PRIVATE_ADDRESS',
    );
  });

  it('rejects redirects to non-allowlisted hosts, SPA HTML responses, and oversized payloads', async () => {
    // 1. Disallowed redirect target
    const redirectMock: typeof fetch = async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'https://untrusted.example/malicious.json' },
      });

    await assert.rejects(
      () =>
        fetchOfficialResourceBounded('https://opendata.eselpoint.gov.cz/sparql', {
          allowedHosts: OFFICIAL_ESBIRKA_OPENDATA_HOSTS,
          fetchImpl: redirectMock,
        }),
      (err: unknown) => err instanceof OfficialSourcePolicyError && err.code === 'DISALLOWED_HOST',
    );

    // 2. SPA HTML masquerading as JSON (the real e-sbirka.gov.cz/sb/...json trap!)
    const spaHtmlMock: typeof fetch = async () =>
      new Response('<!DOCTYPE html><html><body><esel-app></esel-app></body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });

    await assert.rejects(
      () =>
        fetchOfficialResourceBounded('https://opendata.eselpoint.gov.cz/sparql', {
          allowedHosts: OFFICIAL_ESBIRKA_OPENDATA_HOSTS,
          expectedContentTypes: ['application/sparql-results+json', 'application/json'],
          fetchImpl: spaHtmlMock,
        }),
      (err: unknown) => err instanceof OfficialSourcePolicyError && err.code === 'UNEXPECTED_CONTENT_TYPE',
    );

    // 3. Oversized streaming payload cap
    const oversizeMock: typeof fetch = async () =>
      new Response('A'.repeat(2048), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });

    await assert.rejects(
      () =>
        fetchOfficialResourceBounded('https://opendata.eselpoint.gov.cz/sparql', {
          allowedHosts: OFFICIAL_ESBIRKA_OPENDATA_HOSTS,
          maxBytes: 1024,
          expectedContentTypes: ['application/json'],
          fetchImpl: oversizeMock,
        }),
      (err: unknown) => err instanceof OfficialSourcePolicyError && err.code === 'PAYLOAD_TOO_LARGE',
    );
  });

  it('rejects corrupted gzip, gzip bombs, active HTML markup, and outbound case-context leakage', () => {
    // Corrupted gzip
    assert.throws(
      () => gunzipBounded(Buffer.from('not-a-gzip-stream')),
      (err: unknown) => err instanceof OfficialSourcePolicyError && err.code === 'CORRUPTED_GZIP',
    );

    // Gzip bomb (highly compressible zeroes exceeding maxOutputBytes)
    const bomb = gzipSync(Buffer.alloc(200_000, 0x41));
    assert.throws(
      () => gunzipBounded(bomb, { maxOutputBytes: 4096 }),
      (err: unknown) => err instanceof OfficialSourcePolicyError && err.code === 'DECOMPRESSION_LIMIT_EXCEEDED',
    );

    // Dangerous active HTML inside legislative fragment (raw AND entity-encoded!)
    assert.throws(
      () => sanitizeEsbirkaFragmentText('<var>(1)</var><script>fetch("https://evil")</script>'),
      (err: unknown) => err instanceof EsbirkaParseError && err.code === 'DANGEROUS_HTML',
    );
    assert.throws(
      () => sanitizeEsbirkaFragmentText('<var>(1)</var>&lt;script&gt;alert(1)&lt;/script&gt;'),
      (err: unknown) => err instanceof EsbirkaParseError && err.code === 'DANGEROUS_HTML',
    );
    assert.throws(
      () => sanitizeEsbirkaFragmentText('&#60;iframe src="x"&#62;'),
      (err: unknown) => err instanceof EsbirkaParseError && err.code === 'DANGEROUS_HTML',
    );

    // Date overflow guard (9999-12-31 cannot become year 10000)
    assert.throws(
      () => inclusiveEndToExclusiveEffectiveTo('9999-12-31'),
      (err: unknown) => err instanceof EsbirkaParseError && err.code === 'INVALID_DATE',
    );

    // Zero outbound case context / SPARQL injection guard
    assert.throws(
      () => assertCanonicalActIdentifiers(['Suspect Jan Novak stole 15000 CZK']),
      (err: unknown) => err instanceof OfficialSourcePolicyError && err.code === 'OUTBOUND_CASE_CONTEXT_FORBIDDEN',
    );
    assert.throws(
      () => assertCanonicalActIdentifiers(['40/2009} UNION { ?s ?p ?o']),
      (err: unknown) => err instanceof OfficialSourcePolicyError && err.code === 'OUTBOUND_CASE_CONTEXT_FORBIDDEN',
    );
  });

  it('fails closed on silent SPARQL row-cap truncation and oversized local dump files', async () => {
    // 1. SPARQL hitting row cap (maxProvisions=1 -> limit=20) must fail closed instead of promoting cut-off statute
    const fakeFullBindings = Array.from({ length: 20 }, (_, idx) => ({
      akt: { type: 'uri', value: 'https://opendata.eselpoint.gov.cz/esel-esb/eli/cz/sb/2009/40' },
      citaceAktu: { type: 'literal', value: '40/2009 Sb.' },
      ver: { type: 'uri', value: 'https://opendata.eselpoint.gov.cz/esel-esb/eli/cz/sb/2009/40/2025-01-01' },
      od: { type: 'literal', value: '2025-01-01' },
      zf: { type: 'uri', value: `https://opendata.eselpoint.gov.cz/esel-esb/eli/cz/sb/2009/40/2025-01-01/dokument/norma/par_${idx + 1}` },
      text: { type: 'literal', value: 'Ukázkový text ustanovení delší než dvacet znaků.' },
    }));
    const truncatedMock: typeof fetch = async () =>
      new Response(
        JSON.stringify({ head: { vars: ['akt', 'ver', 'zf'] }, results: { bindings: fakeFullBindings } }),
        { status: 200, headers: { 'content-type': 'application/sparql-results+json' } },
      );
    const sparqlAdapter = new EsbirkaSparqlAdapter({ fetchImpl: truncatedMock });
    await assert.rejects(
      () => sparqlAdapter.fetchNormalizedBatch({ acts: ['40/2009'], maxProvisions: 1 }),
      (err: unknown) => err instanceof OfficialSourcePolicyError && err.code === 'PAYLOAD_TOO_LARGE',
    );

    // 2. Oversized uncompressed local JSON dump rejected BEFORE loading full file
    const dir = await mkdtemp(path.join(tmpdir(), 'cyris-ai04-cap-'));
    try {
      const bigJson = path.join(dir, 'oversize.json');
      await writeFile(bigJson, ' '.repeat(2048), 'utf8');
      const dumpAdapter = new EsbirkaOpenDataDumpAdapter({
        localBundlePath: bigJson,
        maxDecompressedBytes: 1024,
      });
      await assert.rejects(
        () => dumpAdapter.fetchNormalizedBatch({ acts: ['2/1993'] }),
        (err: unknown) => err instanceof OfficialSourcePolicyError && err.code === 'PAYLOAD_TOO_LARGE',
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('fails closed on unconfigured REST API key and keeps Judikatura / EUR-Lex gated in distinct collections', async () => {
    const rest = new EsbirkaRestApiAdapter();
    const restStatus = await rest.checkAvailability();
    assert.equal(restStatus.available, false);
    assert.ok(restStatus.message.includes('esel-api-access-key'));
    await assert.rejects(() => rest.fetchNormalizedBatch({ acts: ['40/2009'] }));

    const judikatura = new CzechJudikaturaProvider();
    assert.equal(judikatura.collection, 'CZ_JUDIKATURA');
    assert.equal((await judikatura.checkAvailability()).available, false);

    const eurLex = new EurLexProvider();
    assert.equal(eurLex.collection, 'EUR_LEX');
    assert.equal((await eurLex.checkAvailability()).available, false);
  });
});

describe('Staging Store — Idempotency, Validation, Crash-Resume & Atomic Rollback', () => {
  it('promotes validated corpus, handles idempotent replay, rejects corruption/overlap, and rolls back atomically', async () => {
    const fixture = await loadJsonFixture('esbirka-sparql-real-samples.json');
    const parsed = parseEsbirkaSparqlResponse(fixture['sparql'], {
      capturedAt: '2026-12-01T13:00:00.000Z',
    });

    const dir = await mkdtemp(path.join(tmpdir(), 'cyris-ai04-stage-'));
    try {
      const store = new LegalCorpusStagingStore(dir);

      // 1. First promotion succeeds
      const first = await store.stageValidateAndPromote({
        collection: 'CZ_STATUTE',
        channel: 'ESBIRKA_SPARQL',
        sourceEndpoint: 'https://opendata.eselpoint.gov.cz/sparql',
        rawSha256: 'a'.repeat(64),
        provisions: parsed.provisions.slice(0, 3),
      });
      assert.equal(first.status, 'PROMOTED');
      assert.ok(first.snapshotId);

      // 2. Identical replay is an idempotent no-op (UNCHANGED)
      const replay = await store.stageValidateAndPromote({
        collection: 'CZ_STATUTE',
        channel: 'ESBIRKA_SPARQL',
        sourceEndpoint: 'https://opendata.eselpoint.gov.cz/sparql',
        rawSha256: 'a'.repeat(64),
        provisions: parsed.provisions.slice(0, 3),
      });
      assert.equal(replay.status, 'UNCHANGED');
      assert.equal(replay.snapshotId, first.snapshotId);

      // 3. Tampered SHA-256 or overlapping version intervals are REJECTED without affecting active pointer
      const tampered = parsed.provisions.slice(0, 2).map((p, idx) =>
        idx === 0 ? { ...p, text: `${p.text} TAMPERED` } : p,
      );
      const rejectedTamper = await store.stageValidateAndPromote({
        collection: 'CZ_STATUTE',
        channel: 'ESBIRKA_SPARQL',
        sourceEndpoint: 'https://opendata.eselpoint.gov.cz/sparql',
        rawSha256: 'b'.repeat(64),
        provisions: tampered,
      });
      assert.equal(rejectedTamper.status, 'REJECTED');
      assert.ok(rejectedTamper.validationErrors.some((e) => e.includes('SHA-256 integrity mismatch')));

      // Overlapping interval test
      const overlapCandidate = [
        parsed.provisions[0]!,
        {
          ...parsed.provisions[0]!,
          id: 'overlap-test-id-00000001',
          effectiveFrom: '2015-01-01',
          effectiveTo: null,
        },
      ];
      const overlapValidation = validateCorpusProvisions(overlapCandidate);
      assert.equal(overlapValidation.valid, false);
      assert.ok(overlapValidation.errors.some((e) => e.includes('Overlapping effective intervals')));

      // Active snapshot is still intact!
      assert.equal((await store.getActiveManifest())?.snapshotId, first.snapshotId);

      // 4. Promote v2 (full set) then atomically rollback to v1
      const second = await store.stageValidateAndPromote({
        collection: 'CZ_STATUTE',
        channel: 'ESBIRKA_SPARQL',
        sourceEndpoint: 'https://opendata.eselpoint.gov.cz/sparql',
        rawSha256: 'c'.repeat(64),
        provisions: parsed.provisions,
      });
      assert.equal(second.status, 'PROMOTED');
      assert.equal((await store.getActiveProvisions()).length, parsed.provisions.length);

      const rb = await store.rollbackToPrevious();
      assert.equal(rb.rolledBackFrom, second.snapshotId);
      assert.equal(rb.activeSnapshotId, first.snapshotId);
      assert.equal((await store.getActiveProvisions()).length, 3);

      // 5. Health check reports staleness & missing core statutes honestly
      const health = await store.inspectHealth({
        maxAgeHours: 24,
        now: new Date(Date.now() + 48 * 3_600_000),
      });
      assert.equal(health.integrityVerified, true);
      assert.equal(health.stale, true);
      assert.ok(health.missingCoreStatutes.includes('141/1961'));
      assert.equal(health.healthy, false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('recovers cleanly from mid-sync interruption via checkpoint without refetching completed acts', async () => {
    const fixture = await loadJsonFixture('esbirka-sparql-real-samples.json');
    const parsed = parseEsbirkaSparqlResponse(fixture['sparql'], {
      capturedAt: '2026-12-01T13:00:00.000Z',
    });

    const fetchCalls: string[] = [];
    let failSecondAct = true;

    const flakyProvider: LegalCorpusSourceProvider = {
      channel: 'ESBIRKA_SPARQL',
      collection: 'CZ_STATUTE',
      allowedHosts: OFFICIAL_ESBIRKA_OPENDATA_HOSTS,
      async checkAvailability(): Promise<SourceAvailabilityStatus> {
        return {
          channel: 'ESBIRKA_SPARQL',
          collection: 'CZ_STATUTE',
          available: true,
          checkedAt: new Date().toISOString(),
          latencyMs: 1,
          endpoint: 'https://opendata.eselpoint.gov.cz/sparql',
          message: 'ok',
        };
      },
      async fetchNormalizedBatch(req): Promise<RawFetchedCorpusBatch> {
        const act = req.acts[0]!;
        fetchCalls.push(act);
        if (act === '40/2009' && failSecondAct) {
          throw new Error('Simulated upstream 503 network interruption');
        }
        return {
          channel: 'ESBIRKA_SPARQL',
          collection: 'CZ_STATUTE',
          fetchedAt: new Date().toISOString(),
          endpoint: 'https://opendata.eselpoint.gov.cz/sparql',
          rawSha256: 'd'.repeat(64),
          rawByteLength: 1000,
          provisions: parsed.provisions.filter((p) => p.act === act),
          warnings: [],
        };
      },
    };

    const dir = await mkdtemp(path.join(tmpdir(), 'cyris-ai04-resume-'));
    try {
      const store = new LegalCorpusStagingStore(dir);

      // Run 1: 2/1993 succeeds and checkpoints; 40/2009 fails mid-sync
      const run1 = await store.runResumableSync({
        jobId: 'sync-job-001',
        provider: flakyProvider,
        acts: ['2/1993', '40/2009'],
      });
      assert.equal(run1.checkpoint.status, 'FAILED');
      assert.deepEqual(run1.checkpoint.completedActs, ['2/1993']);
      assert.equal(run1.promotion, null);
      assert.equal(await store.getActiveManifest(), null); // Nothing half-baked promoted!

      // Run 2: network recovers -> resumes from checkpoint, skips 2/1993, fetches only 40/2009, promotes atomically!
      failSecondAct = false;
      const run2 = await store.runResumableSync({
        jobId: 'sync-job-001',
        provider: flakyProvider,
        acts: ['2/1993', '40/2009'],
      });
      assert.equal(run2.checkpoint.status, 'COMPLETED');
      assert.equal(run2.promotion?.status, 'PROMOTED');
      assert.deepEqual(fetchCalls, ['2/1993', '40/2009', '40/2009']); // 2/1993 NOT fetched twice!
      const active = await store.getActiveProvisions();
      assert.ok(active.some((p) => p.act === '2/1993'));
      assert.ok(active.some((p) => p.act === '40/2009'));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('wires EsbirkaSparqlAdapter end-to-end against mocked official HTTP transport with real fixture payload', async () => {
    const fixture = await loadJsonFixture('esbirka-sparql-real-samples.json');
    const seenUrls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const urlStr = String(input);
      seenUrls.push(urlStr);
      assert.ok(urlStr.startsWith('https://opendata.eselpoint.gov.cz/sparql?query='));
      if (urlStr.endsWith('LIMIT%201')) {
        return new Response(
          JSON.stringify({
            head: { vars: ['o'] },
            results: { bindings: [{ o: { type: 'literal', value: '2/1993 Sb.' } }] },
          }),
          { status: 200, headers: { 'content-type': 'application/sparql-results+json' } },
        );
      }
      return new Response(JSON.stringify(fixture['sparql']), {
        status: 200,
        headers: { 'content-type': 'application/sparql-results+json' },
      });
    };

    const adapter = new EsbirkaSparqlAdapter({ fetchImpl: mockFetch });
    const status = await adapter.checkAvailability();
    assert.equal(status.available, true);

    const batch = await adapter.fetchNormalizedBatch({ acts: ['40/2009'] });
    assert.equal(batch.channel, 'ESBIRKA_SPARQL');
    assert.ok(batch.provisions.length >= 6);
    assert.ok(seenUrls.some((u) => u.includes('eli%2Fcz%2Fsb%2F2009%2F40')));
  });
});
