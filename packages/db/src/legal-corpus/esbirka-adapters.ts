import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import {
  assertAllowedOfficialUrl,
  assertCanonicalActIdentifiers,
  fetchOfficialResourceBounded,
  gunzipBounded,
  OFFICIAL_CZ_JUDIKATURA_HOSTS,
  OFFICIAL_ESBIRKA_OPENDATA_HOSTS,
  OFFICIAL_ESBIRKA_REST_HOSTS,
  OFFICIAL_EUR_LEX_HOSTS,
  OfficialSourcePolicyError,
} from './official-http.js';
import {
  EsbirkaParseError,
  inclusiveEndToExclusiveEffectiveTo,
  parseEsbirkaOpenDataDumpBundle,
  parseEsbirkaSparqlResponse,
} from './esbirka-parser.js';
import { MAX_OFFICIAL_EDITION_HEADERS, type OfficialEditionHeader, type OfficialEditionWindow } from './edition-refresh.js';
import type {
  FetchActsRequest,
  LegalCorpusSourceProvider,
  RawFetchedCorpusBatch,
  SourceAvailabilityStatus,
} from './types.js';
import { LegalDateSchema } from './types.js';

export const DEFAULT_ESBIRKA_SPARQL_ENDPOINT =
  'https://opendata.eselpoint.gov.cz/sparql';
export const DEFAULT_ESBIRKA_OPENDATA_BASE =
  'https://opendata.eselpoint.gov.cz/datove-sady-esbirka';
export const DEFAULT_ESBIRKA_REST_BASE = 'https://api.e-sbirka.gov.cz';

const SPARQL_PAGE_ROWS = 1500;
const MAX_SCOPED_SPARQL_ROWS = 15_000;
const MAX_EDITION_WINDOW_BYTES = 128 * 1024;
const SPARQL_ACT_IRI = 'https://opendata.eselpoint.gov.cz/esel-esb/eli/cz/sb';
const SPARQL_JSON_TYPES = ['application/sparql-results+json', 'application/json'];
const KONSOL_IRI = 'https://opendata.eselpoint.gov.cz/esel-esb/cis-esb-typ-znění/položka/KONSOL';

interface SparqlBinding {
  readonly [column: string]: { readonly value?: unknown } | undefined;
}

interface EsbirkaSparqlFetchRequest extends FetchActsRequest {
  /** Calendar date on which the requested official edition must be in effect. */
  readonly effectiveOn?: string;
  readonly signal?: AbortSignal;
}

function sparqlBindings(input: unknown): readonly SparqlBinding[] {
  const document = input as { head?: { vars?: unknown }; results?: { bindings?: unknown } } | null;
  if (!Array.isArray(document?.head?.vars) || !Array.isArray(document.results?.bindings)) {
    throw new EsbirkaParseError('INVALID_SCHEMA', 'Invalid e-Sbírka SPARQL result envelope');
  }
  return document.results.bindings;
}

function sparqlCount(input: unknown): number {
  const counts = sparqlBindings(input);
  const rawCount = counts[0]?.count?.value;
  const count = counts.length === 1 && typeof rawCount === 'string' && /^\d+$/.test(rawCount)
    ? Number(rawCount) : NaN;
  if (!Number.isSafeInteger(count)) {
    throw new EsbirkaParseError('INVALID_SCHEMA', 'Invalid e-Sbírka SPARQL count response');
  }
  return count;
}

function esbirkaActIri(act: string): string {
  const [number, year] = act.split('/');
  return `${SPARQL_ACT_IRI}/${year}/${number}`;
}

function editionWindowQuery(actIri: string, from: string, through: string, count?: number): string {
  return [
    'PREFIX esb: <https://slovník.gov.cz/datový/sbírka/pojem/>',
    count === undefined ? 'SELECT (COUNT(*) AS ?count) WHERE {' : 'SELECT ?ver ?od ?do WHERE {',
    `  <${actIri}> esb:má-znění ?ver .`,
    '  ?ver esb:účinnost-znění-od ?od .',
    `  ?ver esb:má-typ-znění-právního-aktu <${KONSOL_IRI}> .`,
    '  OPTIONAL { ?ver esb:účinnost-znění-do ?do }',
    '  FILTER(!STRENDS(STR(?ver), "/0000-00-00"))',
    `  FILTER(STR(?od) <= "${through}" && (!BOUND(?do) || STR(?do) >= "${from}"))`,
    count === undefined ? '}' : `} ORDER BY STR(?od) STR(?ver) LIMIT ${count + 1}`,
  ].join('\n');
}

function parseEditionHeaders(
  rows: readonly SparqlBinding[],
  act: string,
  actIri: string,
  from: string,
  through: string,
): readonly OfficialEditionHeader[] {
  const editions: OfficialEditionHeader[] = [];
  const path = actIri.slice(actIri.indexOf('/eli/'));
  for (const row of rows) {
    const start = LegalDateSchema.safeParse(row?.od?.value);
    const end = row?.do === undefined ? null : LegalDateSchema.safeParse(row?.do?.value);
    if (!start.success || row?.ver?.value !== `${actIri}/${start.data}` || (end !== null && !end.success)) {
      throw new EsbirkaParseError('INVALID_SCHEMA', 'Official edition header has an invalid date or foreign identifier');
    }
    const effectiveTo = inclusiveEndToExclusiveEffectiveTo(end?.data);
    if (start.data > through || (effectiveTo !== null && (effectiveTo <= start.data || effectiveTo <= from))) {
      throw new EsbirkaParseError('INVALID_DATE', 'Official edition does not intersect the requested date window');
    }
    const previous = editions.at(-1);
    if (previous && (previous.effectiveTo === null || previous.effectiveTo > start.data)) {
      throw new EsbirkaParseError('OVERLAPPING_VERSIONS', 'Official edition intervals overlap or are out of order');
    }
    editions.push({ act, versionUri: `${path}/${start.data}`, effectiveFrom: start.data, effectiveTo });
  }
  return editions;
}

export interface EsbirkaSparqlAdapterOptions {
  readonly endpoint?: string;
  readonly timeoutMs?: number;
  readonly maxResponseBytes?: number;
  readonly fetchImpl?: typeof fetch;
}

/**
 * Builds a strictly parameterized SPARQL query using ONLY validated canonical
 * Czech act ELI IRIs (never free-text user queries or case data).
 */
export function buildSafeEsbirkaSparqlQuery(
  acts: readonly string[],
  versionDates?: readonly string[],
  limit = 1500,
): string {
  const checked = assertCanonicalActIdentifiers(acts, versionDates);
  if (!Number.isFinite(limit) || limit < 1) {
    throw new OfficialSourcePolicyError(
      'PAYLOAD_TOO_LARGE',
      `Invalid SPARQL query limit: ${String(limit)}`,
    );
  }
  const boundedLimit = Math.min(5000, Math.floor(limit));

  return sparqlQuery(checked, `ORDER BY ?akt ?ver ?poradi LIMIT ${boundedLimit}`);
}

function sparqlQuery(
  checked: ReturnType<typeof assertCanonicalActIdentifiers>,
  orderAndLimit: string,
  scope?: { effectiveOn?: string; after?: string; count?: boolean },
): string {
  const actValues = checked.acts.map((act) => `<${esbirkaActIri(act)}>`).join(' ');

  const versionFilters = ['  FILTER(!STRENDS(STR(?ver), "/0000-00-00"))'];
  if (checked.versionDates.length > 0) {
    const dates = checked.versionDates.map((date) => `"${date}"`).join(', ');
    versionFilters.push(`  FILTER(STR(?od) IN (${dates}))`);
  }
  if (scope?.effectiveOn) {
    // The source supplies an inclusive end date. ISO date strings are lexically ordered.
    const date = `"${scope.effectiveOn}"`;
    versionFilters.push(`  FILTER(STR(?od) <= ${date} && (!BOUND(?do) || STR(?do) >= ${date}))`);
  }

  return [
    'PREFIX esb: <https://slovník.gov.cz/datový/sbírka/pojem/>',
    scope?.count
      ? 'SELECT (COUNT(*) AS ?count) WHERE {'
      : 'SELECT ?akt ?citaceAktu ?ver ?od ?do ?typZneni ?zf ?citace ?hier ?poradi ?url ?typFrag ?text WHERE {',
    `  VALUES ?akt { ${actValues} }`,
    '  ?akt esb:citace-právního-aktu ?citaceAktu .',
    '  ?akt esb:má-znění ?ver .',
    '  OPTIONAL { ?ver esb:účinnost-znění-od ?od }',
    '  OPTIONAL { ?ver esb:účinnost-znění-do ?do }',
    '  OPTIONAL { ?ver esb:má-typ-znění-právního-aktu ?typZneni }',
    ...versionFilters,
    '  ?ver esb:má-fragment-znění ?zf .',
    '  OPTIONAL { ?zf esb:citace-označení-fragmentu-znění-právního-aktu ?citace }',
    '  OPTIONAL { ?zf esb:hierarchie-fragmentu-znění-právního-aktu ?hier }',
    '  OPTIONAL { ?zf esb:pořadí-fragmentu-znění-právního-aktu ?poradi }',
    '  OPTIONAL { ?zf esb:url-fragmentu-znění ?url }',
    '  ?zf esb:obsahuje-fragment ?f .',
    '  OPTIONAL { ?f esb:má-typ-fragmentu ?typFrag }',
    '  OPTIONAL { ?f esb:text-fragmentu ?text }',
    ...(scope?.after ? [`  FILTER(STR(?zf) > ${JSON.stringify(scope.after)})`] : []),
    `} ${orderAndLimit}`.trimEnd(),
  ].join('\n');
}

/**
 * Targeted official e-Sbírka Open Data SPARQL adapter (MV ČR).
 * Public, zero API-key requirement, ideal for bounded incremental sync of
 * specific Czech statutes and historical consolidated versions.
 */
export class EsbirkaSparqlAdapter implements LegalCorpusSourceProvider {
  readonly channel = 'ESBIRKA_SPARQL' as const;
  readonly collection = 'CZ_STATUTE' as const;
  readonly allowedHosts = OFFICIAL_ESBIRKA_OPENDATA_HOSTS;

  private readonly endpoint: string;
  private readonly timeoutMs: number;
  private readonly maxResponseBytes: number;
  private readonly fetchImpl?: typeof fetch;

  constructor(options?: EsbirkaSparqlAdapterOptions) {
    this.endpoint = options?.endpoint ?? DEFAULT_ESBIRKA_SPARQL_ENDPOINT;
    assertAllowedOfficialUrl(this.endpoint, this.allowedHosts);
    this.timeoutMs = options?.timeoutMs ?? 20_000;
    this.maxResponseBytes = options?.maxResponseBytes ?? 20 * 1024 * 1024;
    this.fetchImpl = options?.fetchImpl;
  }

  async checkAvailability(): Promise<SourceAvailabilityStatus> {
    const checkedAt = new Date().toISOString();
    const started = Date.now();
    const probeQuery =
      'SELECT ?o WHERE { <https://opendata.eselpoint.gov.cz/esel-esb/eli/cz/sb/1993/2> <https://slovník.gov.cz/datový/sbírka/pojem/citace-právního-aktu> ?o } LIMIT 1';
    const url = `${this.endpoint}?query=${encodeURIComponent(probeQuery)}`;

    try {
      const res = await fetchOfficialResourceBounded(url, {
        allowedHosts: this.allowedHosts,
        headers: { Accept: 'application/sparql-results+json' },
        timeoutMs: Math.min(this.timeoutMs, 10_000),
        maxBytes: 64 * 1024,
        expectedContentTypes: ['application/sparql-results+json', 'application/json'],
        fetchImpl: this.fetchImpl,
      });

      return {
        channel: this.channel,
        collection: this.collection,
        available: true,
        checkedAt,
        latencyMs: Date.now() - started,
        endpoint: this.endpoint,
        message: 'Official MV ČR e-Sbírka SPARQL endpoint reachable and returned valid JSON',
        upstreamLastModified: res.lastModified ?? undefined,
      };
    } catch (error) {
      return {
        channel: this.channel,
        collection: this.collection,
        available: false,
        checkedAt,
        latencyMs: Date.now() - started,
        endpoint: this.endpoint,
        message:
          error instanceof Error ? error.message : 'SPARQL availability probe failed',
      };
    }
  }

  async fetchNormalizedBatch(
    request: EsbirkaSparqlFetchRequest,
  ): Promise<RawFetchedCorpusBatch> {
    const checked = assertCanonicalActIdentifiers(
      request.acts,
      request.versionDates,
    );
    if (
      request.maxProvisions !== undefined &&
      (!Number.isInteger(request.maxProvisions) || request.maxProvisions < 1)
    ) {
      throw new OfficialSourcePolicyError(
        'PAYLOAD_TOO_LARGE',
        `Invalid maxProvisions: ${String(request.maxProvisions)}`,
      );
    }
    if (request.effectiveOn !== undefined && !LegalDateSchema.safeParse(request.effectiveOn).success) {
      throw new OfficialSourcePolicyError(
        'OUTBOUND_CASE_CONTEXT_FORBIDDEN',
        'Effective date must be a canonical calendar date',
      );
    }
    if (request.effectiveOn !== undefined && checked.acts.length !== 1) {
      throw new OfficialSourcePolicyError('PAYLOAD_TOO_LARGE', 'Effective-date retrieval requires exactly one act');
    }
    if (request.effectiveOn !== undefined || (checked.versionDates.length > 0 && checked.acts.length === 1)) {
      return this.fetchScopedEditions(checked, request);
    }
    const queryLimit = request.maxProvisions
      ? Math.min(5000, request.maxProvisions * 20)
      : SPARQL_PAGE_ROWS;
    const query = buildSafeEsbirkaSparqlQuery(
      checked.acts,
      checked.versionDates,
      queryLimit,
    );
    const { decoded, sha256, byteLength } = await this.fetchSparqlJson(query, this.maxResponseBytes, request.signal);

    // Fail closed if SPARQL hit the row cap so truncated mid-paragraph statutes are never silently promoted!
    if (sparqlBindings(decoded).length >= queryLimit) {
      throw new OfficialSourcePolicyError(
        'PAYLOAD_TOO_LARGE',
        `SPARQL result reached row cap (${queryLimit}); refusing potentially truncated statute batch fail-closed. Narrow by versionDates or use daily Open Data dump ingestion.`,
      );
    }

    const fetchedAt = new Date().toISOString();
    const parsed = parseEsbirkaSparqlResponse(decoded, { capturedAt: fetchedAt });
    const provisions = request.maxProvisions
      ? parsed.provisions.slice(0, request.maxProvisions)
      : parsed.provisions;

    return {
      channel: this.channel,
      collection: this.collection,
      fetchedAt,
      endpoint: this.endpoint,
      rawSha256: sha256,
      rawByteLength: byteLength,
      provisions,
      warnings: parsed.warnings,
    };
  }

  /** Fetch only consolidated edition headers intersecting two inclusive calendar dates. */
  async discoverEditionWindow(input: {
    readonly act: string;
    readonly from: string;
    readonly through: string;
    readonly signal?: AbortSignal;
  }): Promise<OfficialEditionWindow> {
    const { from, through } = input;
    const checked = assertCanonicalActIdentifiers([input.act], [from, through]);
    const act = checked.acts[0]!;
    if (from > through) throw new EsbirkaParseError('INVALID_DATE', 'Edition window starts after its end date');
    const actIri = esbirkaActIri(act);
    const maxBytes = Math.min(MAX_EDITION_WINDOW_BYTES, this.maxResponseBytes);
    const timeout = AbortSignal.timeout(Math.min(40_000, this.timeoutMs * 3));
    const signal = input.signal ? AbortSignal.any([input.signal, timeout]) : timeout;
    const counted = await this.fetchSparqlJson(editionWindowQuery(actIri, from, through), Math.min(64 * 1024, maxBytes), signal);
    const count = sparqlCount(counted.decoded);
    if (count > MAX_OFFICIAL_EDITION_HEADERS) {
      throw new OfficialSourcePolicyError('PAYLOAD_TOO_LARGE', 'Official edition window exceeds the bounded header count');
    }
    const body = await this.fetchSparqlJson(editionWindowQuery(actIri, from, through, count), maxBytes - counted.byteLength, signal);
    const rows = sparqlBindings(body.decoded);
    if (rows.length !== count) {
      throw new EsbirkaParseError('INVALID_SCHEMA', 'Official edition headers did not match their reported count');
    }
    return {
      act, from, through, editions: parseEditionHeaders(rows, act, actIri, from, through),
      fetchedAt: new Date().toISOString(),
      rawSha256: createHash('sha256').update(counted.sha256).update(body.sha256).digest('hex'),
      rawByteLength: counted.byteLength + body.byteLength,
    };
  }

  /** Retrieve the exact body of a discovered edition and reject intervening metadata drift. */
  async fetchVerifiedEdition(edition: OfficialEditionHeader, signal?: AbortSignal): Promise<RawFetchedCorpusBatch> {
    const batch = await this.fetchNormalizedBatch({ acts: [edition.act], versionDates: [edition.effectiveFrom], signal });
    if (batch.provisions.some(provision => provision.act !== edition.act || provision.versionUri !== edition.versionUri ||
        provision.effectiveFrom !== edition.effectiveFrom || provision.effectiveTo !== edition.effectiveTo ||
        provision.versionType !== 'KONSOL')) {
      throw new EsbirkaParseError('INVALID_SCHEMA', 'Retrieved statutory text does not match the discovered official edition');
    }
    return batch;
  }

  private async fetchSparqlJson(query: string, maxBytes: number, signal?: AbortSignal) {
    const response = await fetchOfficialResourceBounded(`${this.endpoint}?query=${encodeURIComponent(query)}`, {
      allowedHosts: this.allowedHosts,
      headers: { Accept: 'application/sparql-results+json' },
      timeoutMs: this.timeoutMs,
      maxBytes,
      expectedContentTypes: SPARQL_JSON_TYPES,
      fetchImpl: this.fetchImpl,
      signal,
    });
    try {
      const decoded: unknown = JSON.parse(response.body.toString('utf8'));
      return { decoded, sha256: response.sha256, byteLength: response.body.byteLength };
    } catch {
      throw new EsbirkaParseError('INVALID_JSON', 'Corrupted JSON from e-Sbírka SPARQL endpoint');
    }
  }

  private async fetchScopedEditions(
    checked: ReturnType<typeof assertCanonicalActIdentifiers>,
    request: EsbirkaSparqlFetchRequest,
  ): Promise<RawFetchedCorpusBatch> {
    const timeout = AbortSignal.timeout(Math.min(90_000, this.timeoutMs * 5));
    const signal = request.signal ? AbortSignal.any([request.signal, timeout]) : timeout;
    const { effectiveOn } = request;
    const counted = await this.fetchSparqlJson(
      sparqlQuery(checked, '', { effectiveOn, count: true }),
      Math.min(64 * 1024, this.maxResponseBytes),
      signal,
    );
    const count = sparqlCount(counted.decoded);
    if (count === 0) {
      throw new EsbirkaParseError('INVALID_SCHEMA', 'No complete official edition count was returned');
    }
    if (count > MAX_SCOPED_SPARQL_ROWS) {
      throw new OfficialSourcePolicyError('PAYLOAD_TOO_LARGE', 'Official edition exceeds the bounded SPARQL retrieval limit');
    }

    const actIri = esbirkaActIri(checked.acts[0]!);
    const bindings: SparqlBinding[] = [];
    const editions = new Set<string>();
    const rawHash = createHash('sha256').update(counted.sha256);
    let rawByteLength = counted.byteLength;
    let after: string | undefined;
    while (bindings.length < count) {
      const limit = Math.min(SPARQL_PAGE_ROWS, count - bindings.length);
      const requestedRows = bindings.length + limit === count ? limit + 1 : limit;
      const page = await this.fetchSparqlJson(
        sparqlQuery(checked, `ORDER BY STR(?zf) LIMIT ${requestedRows}`, { effectiveOn, after }),
        this.maxResponseBytes - rawByteLength,
        signal,
      );
      const pageBindings = sparqlBindings(page.decoded);
      if (pageBindings.length !== limit) {
        throw new EsbirkaParseError('INVALID_SCHEMA', 'Official edition page did not match its reported fragment count');
      }
      for (const row of pageBindings) {
        const key = row?.zf?.value;
        const version = row?.ver?.value;
        const date = row?.od?.value;
        if (typeof key !== 'string' || typeof version !== 'string' || typeof date !== 'string' ||
            row.akt?.value !== actIri || version !== `${actIri}/${date}` || !LegalDateSchema.safeParse(date).success ||
            !key.startsWith(`${version}/`) || key.length > 512 ||
            !/^https:\/\/[a-z0-9._~%:/-]+$/i.test(key) || (after !== undefined && key <= after)) {
          throw new EsbirkaParseError('INVALID_SCHEMA', 'Official edition contains a missing, foreign, or repeated fragment');
        }
        editions.add(date);
        after = key;
      }
      bindings.push(...pageBindings);
      rawHash.update(page.sha256);
      rawByteLength += page.byteLength;
    }

    if ((effectiveOn && editions.size !== 1) ||
        checked.versionDates.some((date) => !editions.has(date))) {
      throw new EsbirkaParseError('INVALID_SCHEMA', 'Official editions did not match the requested date scope');
    }
    const fetchedAt = new Date().toISOString();
    const parsed = parseEsbirkaSparqlResponse({ head: { vars: [] }, results: { bindings } }, { capturedAt: fetchedAt });
    const { provisions } = parsed;
    const parsedEditions = new Set(provisions.map((provision) => provision.versionUri));
    const editionPath = actIri.slice(actIri.indexOf('/eli/'));
    if (parsedEditions.size !== editions.size || provisions.some((provision) =>
      provision.act !== checked.acts[0] || !editions.has(provision.effectiveFrom) ||
      provision.versionUri !== `${editionPath}/${provision.effectiveFrom}` ||
      (effectiveOn && (provision.effectiveFrom > effectiveOn ||
        (provision.effectiveTo !== null && provision.effectiveTo <= effectiveOn))))) {
      throw new EsbirkaParseError('INVALID_SCHEMA', 'Parsed legislation did not preserve the requested editions');
    }
    if (request.maxProvisions !== undefined && provisions.length > request.maxProvisions) {
      throw new OfficialSourcePolicyError('PAYLOAD_TOO_LARGE', 'Official edition exceeds the requested provision limit');
    }
    return {
      channel: this.channel,
      collection: this.collection,
      fetchedAt,
      endpoint: this.endpoint,
      rawSha256: rawHash.digest('hex'),
      rawByteLength,
      provisions,
      warnings: parsed.warnings,
    };
  }
}

export interface EsbirkaOpenDataDumpAdapterOptions {
  /** Base HTTPS URL of daily dumps (default https://opendata.eselpoint.gov.cz/datove-sady-esbirka). */
  readonly baseUrl?: string;
  /** Optional local pre-downloaded bundle JSON or .json.gz path for air-gapped exercise mirrors. */
  readonly localBundlePath?: string;
  readonly maxDecompressedBytes?: number;
  readonly fetchImpl?: typeof fetch;
}

/**
 * Official e-Sbírka daily Open Data dump adapter (`datove-sady-esbirka/*.json.gz`)
 * supporting both live HTTPS freshness verification and offline air-gapped bundle ingestion.
 */
export class EsbirkaOpenDataDumpAdapter implements LegalCorpusSourceProvider {
  readonly channel = 'ESBIRKA_OPENDATA_DUMP' as const;
  readonly collection = 'CZ_STATUTE' as const;
  readonly allowedHosts = OFFICIAL_ESBIRKA_OPENDATA_HOSTS;

  private readonly baseUrl: string;
  private readonly localBundlePath?: string;
  private readonly maxDecompressedBytes: number;
  private readonly fetchImpl?: typeof fetch;

  constructor(options?: EsbirkaOpenDataDumpAdapterOptions) {
    this.baseUrl = (options?.baseUrl ?? DEFAULT_ESBIRKA_OPENDATA_BASE).replace(
      /\/+$/,
      '',
    );
    assertAllowedOfficialUrl(this.baseUrl, this.allowedHosts);
    this.localBundlePath = options?.localBundlePath;
    this.maxDecompressedBytes = options?.maxDecompressedBytes ?? 64 * 1024 * 1024;
    this.fetchImpl = options?.fetchImpl;
  }

  async checkAvailability(): Promise<SourceAvailabilityStatus> {
    const checkedAt = new Date().toISOString();
    const started = Date.now();
    const indexUrl = `${this.baseUrl}/`;

    try {
      const res = await fetchOfficialResourceBounded(indexUrl, {
        allowedHosts: this.allowedHosts,
        timeoutMs: 10_000,
        maxBytes: 256 * 1024,
        expectedContentTypes: ['text/html', 'application/json'],
        fetchImpl: this.fetchImpl,
      });

      const bodyStr = res.body.toString('utf8');
      const hasCoreDumps =
        bodyStr.includes('001PravniAktZneni.json.gz') &&
        bodyStr.includes('002PravniAkt.json.gz') &&
        bodyStr.includes('004PravniAktFragment.json.gz');

      return {
        channel: this.channel,
        collection: this.collection,
        available: hasCoreDumps,
        checkedAt,
        latencyMs: Date.now() - started,
        endpoint: indexUrl,
        message: hasCoreDumps
          ? 'Official e-Sbírka daily Open Data dump index verified (001/002/004 datasets present)'
          : 'Open Data index reachable but expected 001/002/004 dataset links were not found',
        upstreamLastModified: res.lastModified ?? undefined,
      };
    } catch (error) {
      return {
        channel: this.channel,
        collection: this.collection,
        available: false,
        checkedAt,
        latencyMs: Date.now() - started,
        endpoint: indexUrl,
        message:
          error instanceof Error ? error.message : 'Open Data dump probe failed',
      };
    }
  }

  async fetchNormalizedBatch(
    request: FetchActsRequest,
  ): Promise<RawFetchedCorpusBatch> {
    const checked = assertCanonicalActIdentifiers(
      request.acts,
      request.versionDates,
    );

    if (!this.localBundlePath) {
      throw new OfficialSourcePolicyError(
        'PAYLOAD_TOO_LARGE',
        'Direct live download of full 1.8 GB daily Open Data dumps (003+004) inside an API request is intentionally disabled; stage dumps via scheduled worker or pass localBundlePath for air-gapped mirror ingestion.',
      );
    }

    if (
      request.maxProvisions !== undefined &&
      (!Number.isInteger(request.maxProvisions) || request.maxProvisions < 1)
    ) {
      throw new OfficialSourcePolicyError(
        'PAYLOAD_TOO_LARGE',
        `Invalid maxProvisions: ${String(request.maxProvisions)}`,
      );
    }

    const fileStats = await stat(this.localBundlePath);
    if (fileStats.size > this.maxDecompressedBytes) {
      throw new OfficialSourcePolicyError(
        'PAYLOAD_TOO_LARGE',
        `Local Open Data bundle (${fileStats.size} bytes) exceeds bounded cap (${this.maxDecompressedBytes} bytes)`,
      );
    }

    const rawBytes = await readFile(this.localBundlePath);
    const rawSha256 = createHash('sha256').update(rawBytes).digest('hex');

    const isGzipped =
      this.localBundlePath.toLowerCase().endsWith('.gz') ||
      (rawBytes.byteLength >= 2 && rawBytes[0] === 0x1f && rawBytes[1] === 0x8b);

    const jsonBuffer = isGzipped
      ? gunzipBounded(rawBytes, { maxOutputBytes: this.maxDecompressedBytes })
      : rawBytes;

    let decoded: unknown;
    try {
      decoded = JSON.parse(jsonBuffer.toString('utf8'));
    } catch (err) {
      throw new EsbirkaParseError(
        'INVALID_JSON',
        `Corrupted JSON in Open Data dump bundle: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    const fetchedAt = new Date().toISOString();
    const parsed = parseEsbirkaOpenDataDumpBundle(decoded, {
      capturedAt: fetchedAt,
      filterActs: checked.acts,
    });
    const provisions = request.maxProvisions
      ? parsed.provisions.slice(0, request.maxProvisions)
      : parsed.provisions;

    return {
      channel: this.channel,
      collection: this.collection,
      fetchedAt,
      endpoint: `file://${this.localBundlePath}`,
      rawSha256,
      rawByteLength: rawBytes.byteLength,
      provisions,
      warnings: parsed.warnings,
    };
  }
}

export interface EsbirkaRestApiAdapterOptions {
  readonly baseUrl?: string;
  /** MV ČR issued `esel-api-access-key` (requested via Datová schránka 6bnaawp). */
  readonly apiKey?: string;
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
}

/**
 * Official authenticated MV ČR e-Sbírka REST API adapter (`https://api.e-sbirka.gov.cz/`).
 * Fails closed with an explicit credential diagnostic when `esel-api-access-key` is not configured.
 */
export class EsbirkaRestApiAdapter implements LegalCorpusSourceProvider {
  readonly channel = 'ESBIRKA_REST_API' as const;
  readonly collection = 'CZ_STATUTE' as const;
  readonly allowedHosts = OFFICIAL_ESBIRKA_REST_HOSTS;

  private readonly baseUrl: string;
  private readonly apiKey?: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl?: typeof fetch;

  constructor(options?: EsbirkaRestApiAdapterOptions) {
    this.baseUrl = (options?.baseUrl ?? DEFAULT_ESBIRKA_REST_BASE).replace(
      /\/+$/,
      '',
    );
    assertAllowedOfficialUrl(this.baseUrl, this.allowedHosts);
    this.apiKey = options?.apiKey?.trim() || undefined;
    this.timeoutMs = options?.timeoutMs ?? 15_000;
    this.fetchImpl = options?.fetchImpl;
  }

  async checkAvailability(): Promise<SourceAvailabilityStatus> {
    const checkedAt = new Date().toISOString();
    if (!this.apiKey) {
      return {
        channel: this.channel,
        collection: this.collection,
        available: false,
        checkedAt,
        latencyMs: 0,
        endpoint: this.baseUrl,
        message:
          'esel-api-access-key is not configured; request an MV ČR REST API key via Datová schránka (6bnaawp) or use the public ESBIRKA_SPARQL / ESBIRKA_OPENDATA_DUMP adapters',
      };
    }

    const started = Date.now();
    try {
      await fetchOfficialResourceBounded(`${this.baseUrl}/`, {
        allowedHosts: this.allowedHosts,
        headers: {
          'esel-api-access-key': this.apiKey,
          Accept: 'application/json',
        },
        timeoutMs: Math.min(this.timeoutMs, 10_000),
        maxBytes: 128 * 1024,
        expectedContentTypes: ['application/json'],
        fetchImpl: this.fetchImpl,
      });
      return {
        channel: this.channel,
        collection: this.collection,
        available: true,
        checkedAt,
        latencyMs: Date.now() - started,
        endpoint: this.baseUrl,
        message: 'Authenticated MV ČR e-Sbírka REST API reachable',
      };
    } catch (error) {
      return {
        channel: this.channel,
        collection: this.collection,
        available: false,
        checkedAt,
        latencyMs: Date.now() - started,
        endpoint: this.baseUrl,
        message:
          error instanceof Error ? error.message : 'REST API availability check failed',
      };
    }
  }

  async fetchNormalizedBatch(
    request: FetchActsRequest,
  ): Promise<RawFetchedCorpusBatch> {
    assertCanonicalActIdentifiers(request.acts, request.versionDates);
    if (!this.apiKey) {
      throw new OfficialSourcePolicyError(
        'HTTP_STATUS_ERROR',
        'Cannot query api.e-sbirka.gov.cz without esel-api-access-key; fail-closed',
      );
    }
    throw new OfficialSourcePolicyError(
      'HTTP_STATUS_ERROR',
      'Live authenticated api.e-sbirka.gov.cz OpenAPI schema binding requires an active MV ČR esel-api-access-key; use EsbirkaSparqlAdapter or EsbirkaOpenDataDumpAdapter for verified public ingestion.',
    );
  }
}

/**
 * Extensible provider contract for Czech Court Decisions (Judikatura: NS, NSS, ÚS).
 * Kept in its own distinct `CZ_JUDIKATURA` collection so judicial holdings are never
 * conflated with binding statutory text (`CZ_STATUTE`).
 */
export class CzechJudikaturaProvider implements LegalCorpusSourceProvider {
  readonly channel = 'CZ_COURTS_OPEN_DATA' as const;
  readonly collection = 'CZ_JUDIKATURA' as const;
  readonly allowedHosts = OFFICIAL_CZ_JUDIKATURA_HOSTS;

  async checkAvailability(): Promise<SourceAvailabilityStatus> {
    return {
      channel: this.channel,
      collection: this.collection,
      available: false,
      checkedAt: new Date().toISOString(),
      latencyMs: 0,
      endpoint: 'https://rozhodnuti.justice.cz',
      message:
        'Extension contract ready (distinct CZ_JUDIKATURA collection); live NS/NSS/ÚS Open Data connector pending Lead activation milestone',
    };
  }

  async fetchNormalizedBatch(): Promise<RawFetchedCorpusBatch> {
    throw new OfficialSourcePolicyError(
      'HTTP_STATUS_ERROR',
      'CZ_JUDIKATURA ingestion adapter is intentionally gated until Lead approves the judikatura schema and court open-data fixtures',
    );
  }
}

/**
 * Extensible provider contract for EU Law (EUR-Lex / Publications Office CELLAR SPARQL & ELI).
 * Kept in its own distinct `EUR_LEX` collection so EU regulations/directives are cited
 * accurately by CELEX/ELI without overwriting Czech statutory provisions.
 */
export class EurLexProvider implements LegalCorpusSourceProvider {
  readonly channel = 'EUR_LEX_CELLAR' as const;
  readonly collection = 'EUR_LEX' as const;
  readonly allowedHosts = OFFICIAL_EUR_LEX_HOSTS;

  async checkAvailability(): Promise<SourceAvailabilityStatus> {
    return {
      channel: this.channel,
      collection: this.collection,
      available: false,
      checkedAt: new Date().toISOString(),
      latencyMs: 0,
      endpoint: 'https://publications.europa.eu/webapi/rdf/sparql',
      message:
        'Extension contract ready (distinct EUR_LEX collection); live CELLAR SPARQL/ELI connector pending Lead activation milestone',
    };
  }

  async fetchNormalizedBatch(): Promise<RawFetchedCorpusBatch> {
    throw new OfficialSourcePolicyError(
      'HTTP_STATUS_ERROR',
      'EUR_LEX ingestion adapter is intentionally gated until Lead approves CELEX/ELI corpus storage tables',
    );
  }
}
