/**
 * Distinct authoritative legal collections.
 * Statutes, court decisions (judikatura), and EU law (EUR-Lex) MUST NEVER be conflated.
 */
export type LegalCollectionKind = 'CZ_STATUTE' | 'CZ_JUDIKATURA' | 'EUR_LEX';

export type LegalSourceChannel =
  | 'ESBIRKA_SPARQL'
  | 'ESBIRKA_OPENDATA_DUMP'
  | 'ESBIRKA_REST_API'
  | 'CZ_COURTS_OPEN_DATA'
  | 'EUR_LEX_CELLAR';

export interface SafeParseSuccess<T> {
  readonly success: true;
  readonly data: T;
}

export interface SafeParseFailure {
  readonly success: false;
  readonly error: { readonly message: string };
}

export type SafeParseResult<T> = SafeParseSuccess<T> | SafeParseFailure;

export interface SchemaValidator<T> {
  safeParse(input: unknown): SafeParseResult<T>;
  parse(input: unknown): T;
}

function makeValidator<T>(
  fn: (input: unknown) => SafeParseResult<T>,
): SchemaValidator<T> {
  return {
    safeParse: fn,
    parse(input: unknown): T {
      const res = fn(input);
      if (!res.success) {
        throw new Error(res.error.message);
      }
      return res.data;
    },
  };
}

function ok<T>(data: T): SafeParseSuccess<T> {
  return { success: true, data };
}

function fail(message: string): SafeParseFailure {
  return { success: false, error: { message } };
}

const VALID_COLLECTIONS = new Set<string>([
  'CZ_STATUTE',
  'CZ_JUDIKATURA',
  'EUR_LEX',
]);

const VALID_CHANNELS = new Set<string>([
  'ESBIRKA_SPARQL',
  'ESBIRKA_OPENDATA_DUMP',
  'ESBIRKA_REST_API',
  'CZ_COURTS_OPEN_DATA',
  'EUR_LEX_CELLAR',
]);

const VALID_VERSION_TYPES = new Set<string>(['KONSOL', 'VYHLZNE', 'OTHER']);

export const LegalDateSchema = makeValidator<string>((input) => {
  if (typeof input !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input)) {
    return fail('Expected ISO YYYY-MM-DD date');
  }
  const parsed = new Date(`${input}T00:00:00Z`);
  if (
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== input ||
    input < '1900-01-01'
  ) {
    return fail(`Invalid calendar date: ${input}`);
  }
  return ok(input);
});

export const ActNumberSchema = makeValidator<string>((input) => {
  if (typeof input !== 'string') {
    return fail('Expected string Czech act number');
  }
  const trimmed = input.trim();
  if (!/^\d{1,5}\/\d{4}$/.test(trimmed)) {
    return fail('Expected Czech act number like 40/2009');
  }
  return ok(trimmed);
});

export const OfficialEsbirkaUrlSchema = makeValidator<string>((input) => {
  if (typeof input !== 'string' || input.length > 1000 || input !== input.trim()) {
    return fail('Official https://e-sbirka.gov.cz URL required');
  }
  try {
    const url = new URL(input);
    if (
      url.protocol !== 'https:' ||
      url.hostname !== 'e-sbirka.gov.cz' ||
      url.username ||
      url.password ||
      url.port
    ) {
      return fail('Official https://e-sbirka.gov.cz URL required');
    }
    return ok(input);
  } catch {
    return fail('Official https://e-sbirka.gov.cz URL required');
  }
});

/**
 * 100% compatible with PR #119 LegalSourceInputSchema in packages/contracts/src/legal-library.ts.
 */
export interface Pr119LegalSourceInput {
  readonly act: string;
  readonly provision: string;
  readonly heading: string;
  readonly text: string;
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
  readonly sourceUrl: string;
  readonly confirmedSource: true;
}

export const Pr119LegalSourceInputSchema =
  makeValidator<Pr119LegalSourceInput>((input) => {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return fail('Expected object for Pr119LegalSourceInput');
    }
    const obj = input as Record<string, unknown>;
    const allowedKeys = new Set([
      'act',
      'provision',
      'heading',
      'text',
      'effectiveFrom',
      'effectiveTo',
      'sourceUrl',
      'confirmedSource',
    ]);
    for (const k of Object.keys(obj)) {
      if (!allowedKeys.has(k)) {
        return fail(`Unexpected key "${k}" in Pr119LegalSourceInput`);
      }
    }

    const act = ActNumberSchema.safeParse(obj['act']);
    if (!act.success) return act;

    if (typeof obj['provision'] !== 'string') return fail('Invalid provision');
    const provision = obj['provision'].trim();
    if (provision.length < 1 || provision.length > 100) {
      return fail('Provision length must be 1..100');
    }

    if (typeof obj['heading'] !== 'string') return fail('Invalid heading');
    const heading = obj['heading'].trim();
    if (heading.length < 1 || heading.length > 250) {
      return fail('Heading length must be 1..250');
    }

    if (typeof obj['text'] !== 'string') return fail('Invalid text');
    const text = obj['text'].trim();
    if (text.length < 20 || text.length > 12_000) {
      return fail('Text length must be 20..12000');
    }

    const effectiveFrom = LegalDateSchema.safeParse(obj['effectiveFrom']);
    if (!effectiveFrom.success) return effectiveFrom;

    let effectiveTo: string | null = null;
    if (obj['effectiveTo'] !== null) {
      const parsedTo = LegalDateSchema.safeParse(obj['effectiveTo']);
      if (!parsedTo.success) return parsedTo;
      if (parsedTo.data <= effectiveFrom.data) {
        return fail(
          'effectiveTo must strictly follow effectiveFrom (exclusive upper bound)',
        );
      }
      effectiveTo = parsedTo.data;
    }

    const sourceUrl = OfficialEsbirkaUrlSchema.safeParse(obj['sourceUrl']);
    if (!sourceUrl.success) return sourceUrl;

    if (obj['confirmedSource'] !== true) {
      return fail('confirmedSource must be literal true');
    }

    return ok({
      act: act.data,
      provision,
      heading,
      text,
      effectiveFrom: effectiveFrom.data,
      effectiveTo,
      sourceUrl: sourceUrl.data,
      confirmedSource: true,
    });
  });

export interface Pr119LegalBulkImportPayload {
  readonly sources: readonly Pr119LegalSourceInput[];
}

export const Pr119LegalBulkImportSchema =
  makeValidator<Pr119LegalBulkImportPayload>((input) => {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return fail('Expected bulk import object');
    }
    const obj = input as Record<string, unknown>;
    if (!Array.isArray(obj['sources'])) {
      return fail('Expected sources array');
    }
    if (obj['sources'].length < 1 || obj['sources'].length > 100) {
      return fail('Bulk import batch size must be 1..100');
    }
    const sources: Pr119LegalSourceInput[] = [];
    let totalChars = 0;
    for (let i = 0; i < obj['sources'].length; i++) {
      const item = Pr119LegalSourceInputSchema.safeParse(obj['sources'][i]);
      if (!item.success) {
        return fail(`sources[${i}]: ${item.error.message}`);
      }
      sources.push(item.data);
      totalChars += item.data.text.length;
    }
    if (totalChars > 400_000) {
      return fail('Batch text limit (400,000 chars) exceeded');
    }
    return ok({ sources });
  });

/**
 * Central versioned corpus provision record shared across operations.
 * Extends the PR #119 normalized shape with ELI/version/amendment provenance.
 */
export interface NormalizedLegalProvision {
  readonly id: string;
  readonly collection: LegalCollectionKind;
  readonly act: string;
  readonly actTitle: string;
  readonly provision: string;
  readonly heading: string;
  readonly text: string;
  readonly effectiveFrom: string;
  /** Exclusive upper bound (CYRIS semantics): effective when effectiveFrom <= asOf < effectiveTo. */
  readonly effectiveTo: string | null;
  /** Original inclusive end date reported by e-Sbírka (preserved for audit/provenance). */
  readonly sourceInclusiveEffectiveTo: string | null;
  readonly sourceUrl: string;
  readonly eliUri: string;
  readonly versionUri: string;
  readonly versionType: 'KONSOL' | 'VYHLZNE' | 'OTHER';
  readonly repealed: boolean;
  readonly repealDate: string | null;
  readonly amendmentRefs: readonly string[];
  readonly crossReferenceIds: readonly string[];
  readonly hierarchyPath: string | null;
  readonly sortOrderHex: string | null;
  readonly sha256: string;
  readonly sourceChannel: LegalSourceChannel;
  readonly capturedAt: string;
  readonly informativeNotice: string;
  readonly confirmedSource: true;
}

export const NormalizedLegalProvisionSchema =
  makeValidator<NormalizedLegalProvision>((input) => {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return fail('Expected object for NormalizedLegalProvision');
    }
    const obj = input as Record<string, unknown>;

    if (typeof obj['id'] !== 'string' || obj['id'].length < 8 || obj['id'].length > 128) {
      return fail('id must be 8..128 chars');
    }
    if (typeof obj['collection'] !== 'string' || !VALID_COLLECTIONS.has(obj['collection'])) {
      return fail('Invalid collection');
    }
    const act = ActNumberSchema.safeParse(obj['act']);
    if (!act.success) return act;

    if (typeof obj['actTitle'] !== 'string' || obj['actTitle'].trim().length < 1 || obj['actTitle'].trim().length > 500) {
      return fail('actTitle must be 1..500 chars');
    }
    if (typeof obj['provision'] !== 'string' || obj['provision'].trim().length < 1 || obj['provision'].trim().length > 100) {
      return fail('provision must be 1..100 chars');
    }
    if (typeof obj['heading'] !== 'string' || obj['heading'].trim().length < 1 || obj['heading'].trim().length > 250) {
      return fail('heading must be 1..250 chars');
    }
    if (typeof obj['text'] !== 'string' || obj['text'].trim().length < 20 || obj['text'].trim().length > 12_000) {
      return fail('text must be 20..12000 chars');
    }

    const effectiveFrom = LegalDateSchema.safeParse(obj['effectiveFrom']);
    if (!effectiveFrom.success) return effectiveFrom;

    let effectiveTo: string | null = null;
    if (obj['effectiveTo'] !== null) {
      const parsedTo = LegalDateSchema.safeParse(obj['effectiveTo']);
      if (!parsedTo.success) return parsedTo;
      if (parsedTo.data <= effectiveFrom.data) {
        return fail('effectiveTo must strictly follow effectiveFrom (exclusive upper bound)');
      }
      effectiveTo = parsedTo.data;
    }

    let sourceInclusiveEffectiveTo: string | null = null;
    if (obj['sourceInclusiveEffectiveTo'] !== null) {
      const parsedInc = LegalDateSchema.safeParse(obj['sourceInclusiveEffectiveTo']);
      if (!parsedInc.success) return parsedInc;
      sourceInclusiveEffectiveTo = parsedInc.data;
    }

    const sourceUrl = OfficialEsbirkaUrlSchema.safeParse(obj['sourceUrl']);
    if (!sourceUrl.success) return sourceUrl;

    if (typeof obj['eliUri'] !== 'string' || obj['eliUri'].trim().length < 1 || obj['eliUri'].length > 500) {
      return fail('Invalid eliUri');
    }
    if (typeof obj['versionUri'] !== 'string' || obj['versionUri'].trim().length < 1 || obj['versionUri'].length > 500) {
      return fail('Invalid versionUri');
    }
    if (typeof obj['versionType'] !== 'string' || !VALID_VERSION_TYPES.has(obj['versionType'])) {
      return fail('Invalid versionType');
    }
    if (typeof obj['repealed'] !== 'boolean') {
      return fail('repealed must be boolean');
    }
    let repealDate: string | null = null;
    if (obj['repealDate'] !== null) {
      const parsedRep = LegalDateSchema.safeParse(obj['repealDate']);
      if (!parsedRep.success) return parsedRep;
      repealDate = parsedRep.data;
    }
    if (!Array.isArray(obj['amendmentRefs']) || !obj['amendmentRefs'].every((x) => typeof x === 'string')) {
      return fail('Invalid amendmentRefs');
    }
    if (!Array.isArray(obj['crossReferenceIds']) || !obj['crossReferenceIds'].every((x) => typeof x === 'string')) {
      return fail('Invalid crossReferenceIds');
    }
    if (obj['hierarchyPath'] !== null && typeof obj['hierarchyPath'] !== 'string') {
      return fail('Invalid hierarchyPath');
    }
    if (obj['sortOrderHex'] !== null && typeof obj['sortOrderHex'] !== 'string') {
      return fail('Invalid sortOrderHex');
    }
    if (typeof obj['sha256'] !== 'string' || !/^[a-f0-9]{64}$/.test(obj['sha256'])) {
      return fail('sha256 must be 64-char hex');
    }
    if (typeof obj['sourceChannel'] !== 'string' || !VALID_CHANNELS.has(obj['sourceChannel'])) {
      return fail('Invalid sourceChannel');
    }
    if (typeof obj['capturedAt'] !== 'string' || Number.isNaN(Date.parse(obj['capturedAt']))) {
      return fail('Invalid capturedAt ISO timestamp');
    }
    if (typeof obj['informativeNotice'] !== 'string' || obj['informativeNotice'].trim().length < 1) {
      return fail('Invalid informativeNotice');
    }
    if (obj['confirmedSource'] !== true) {
      return fail('confirmedSource must be literal true');
    }

    return ok({
      id: obj['id'],
      collection: obj['collection'] as LegalCollectionKind,
      act: act.data,
      actTitle: obj['actTitle'].trim(),
      provision: obj['provision'].trim(),
      heading: obj['heading'].trim(),
      text: obj['text'].trim(),
      effectiveFrom: effectiveFrom.data,
      effectiveTo,
      sourceInclusiveEffectiveTo,
      sourceUrl: sourceUrl.data,
      eliUri: obj['eliUri'].trim(),
      versionUri: obj['versionUri'].trim(),
      versionType: obj['versionType'] as 'KONSOL' | 'VYHLZNE' | 'OTHER',
      repealed: obj['repealed'],
      repealDate,
      amendmentRefs: obj['amendmentRefs'] as string[],
      crossReferenceIds: obj['crossReferenceIds'] as string[],
      hierarchyPath: obj['hierarchyPath'] as string | null,
      sortOrderHex: obj['sortOrderHex'] as string | null,
      sha256: obj['sha256'],
      sourceChannel: obj['sourceChannel'] as LegalSourceChannel,
      capturedAt: obj['capturedAt'],
      informativeNotice: obj['informativeNotice'].trim(),
      confirmedSource: true,
    });
  });

export const CYRIS_CORE_STATUTES = [
  '40/2009', // Trestní zákoník
  '141/1961', // Trestní řád
  '89/2012', // Občanský zákoník
  '99/1963', // Občanský soudní řád
  '500/2004', // Správní řád
  '273/2008', // Zákon o Policii České republiky
  '239/2000', // Zákon o integrovaném záchranném systému
  '240/2000', // Krizový zákon
  '110/1998', // Ústavní zákon o bezpečnosti České republiky
  '2/1993', // Listina základních práv a svobod
  '250/2016', // Zákon o odpovědnosti za přestupky
] as const;

export const ESBIRKA_INFORMATIVE_NOTICE =
  'Informativní konsolidované znění z otevřených dat e-Sbírky (MV ČR, CC0 / zákon č. 106/1999 Sb.); právně závazné je znění vyhlášené ve Sbírce zákonů a mezinárodních smluv.';

export interface SourceAvailabilityStatus {
  readonly channel: LegalSourceChannel;
  readonly collection: LegalCollectionKind;
  readonly available: boolean;
  readonly checkedAt: string;
  readonly latencyMs: number;
  readonly endpoint: string;
  readonly message: string;
  readonly upstreamLastModified?: string;
}

export interface FetchActsRequest {
  /** Strictly canonical Czech act identifiers (e.g. ["40/2009", "2/1993"]). Never free text! */
  readonly acts: readonly string[];
  /** Optional specific effective-version dates to fetch per act (YYYY-MM-DD). */
  readonly versionDates?: readonly string[];
  /** Optional max provisions per fetch to enforce bounded batches. */
  readonly maxProvisions?: number;
}

export interface RawFetchedCorpusBatch {
  readonly channel: LegalSourceChannel;
  readonly collection: LegalCollectionKind;
  readonly fetchedAt: string;
  readonly endpoint: string;
  readonly rawSha256: string;
  readonly rawByteLength: number;
  readonly provisions: readonly NormalizedLegalProvision[];
  readonly warnings: readonly string[];
}

export interface LegalCorpusSourceProvider {
  readonly channel: LegalSourceChannel;
  readonly collection: LegalCollectionKind;
  readonly allowedHosts: readonly string[];
  checkAvailability(): Promise<SourceAvailabilityStatus>;
  fetchNormalizedBatch(request: FetchActsRequest): Promise<RawFetchedCorpusBatch>;
}

export interface StagedSnapshotManifest {
  readonly schemaVersion: 1;
  readonly snapshotId: string;
  readonly createdAt: string;
  readonly collection: LegalCollectionKind;
  readonly channel: LegalSourceChannel;
  readonly sourceEndpoint: string;
  readonly rawSha256: string;
  readonly normalizedSha256: string;
  readonly provisionCount: number;
  readonly acts: readonly string[];
  readonly earliestEffectiveFrom: string | null;
  readonly latestEffectiveFrom: string | null;
  readonly status: 'STAGED' | 'VALIDATED' | 'ACTIVE' | 'ROLLED_BACK' | 'REJECTED';
  readonly warnings: readonly string[];
}

export interface CorpusSyncCheckpoint {
  readonly jobId: string;
  readonly channel: LegalSourceChannel;
  readonly startedAt: string;
  readonly updatedAt: string;
  readonly requestedActs: readonly string[];
  readonly completedActs: readonly string[];
  readonly failedActs: Record<string, string>;
  readonly stagedProvisionsCount: number;
  readonly status: 'IN_PROGRESS' | 'COMPLETED' | 'FAILED';
}

export interface CorpusHealthReport {
  readonly healthy: boolean;
  readonly activeSnapshotId: string | null;
  readonly activeSnapshotCreatedAt: string | null;
  readonly ageHours: number | null;
  readonly stale: boolean;
  readonly provisionCount: number;
  readonly coveredActs: readonly string[];
  readonly missingCoreStatutes: readonly string[];
  readonly integrityVerified: boolean;
  readonly issues: readonly string[];
}

export interface ParsedCzechCitation {
  readonly raw: string;
  readonly act: string | null;
  readonly provisionKind: 'PARAGRAF' | 'CLANEK' | null;
  readonly provisionNumber: string | null;
  readonly subsection: string | null;
  readonly letter: string | null;
}

export interface LegalRetrievalQuery {
  readonly question: string;
  /** Mandatory scenario/operation decision date (rozhodné datum operace), never implicitly "today". */
  readonly decisionDate: string;
  readonly collection?: LegalCollectionKind;
  readonly maxResults?: number;
  readonly maxContextChars?: number;
  readonly includeRepealed?: boolean;
}

export interface LegalRetrievalMatch {
  readonly provision: NormalizedLegalProvision;
  readonly score: number;
  readonly matchedCitations: readonly string[];
  readonly matchedTerms: readonly string[];
}

export interface LegalRetrievalResult {
  readonly decisionDate: string;
  readonly collection: LegalCollectionKind;
  readonly parsedCitations: readonly ParsedCzechCitation[];
  readonly queryTerms: readonly string[];
  readonly matches: readonly LegalRetrievalMatch[];
  readonly totalContextChars: number;
  readonly failClosedReason: string | null;
}

export interface SparkGroundingEnvelope {
  readonly decisionDate: string;
  readonly systemPrompt: string;
  readonly userPayloadJson: string;
  readonly allowedSourceIds: readonly string[];
  readonly sources: readonly NormalizedLegalProvision[];
  readonly totalContextChars: number;
}

export interface DraftLegalPoint {
  readonly analysis: string;
  readonly sourceIds: readonly string[];
  readonly quotedExcerpts?: readonly string[];
}

export interface DraftLegalResearchOutput {
  readonly points: readonly DraftLegalPoint[];
  readonly missingFacts: readonly string[];
  readonly limitations: readonly string[];
}

export interface CitationVerificationViolation {
  readonly code:
    | 'UNKNOWN_SOURCE_ID'
    | 'UNGROUNDED_STATUTE_CITATION'
    | 'PROVISION_NOT_IN_RETRIEVED_SOURCES'
    | 'SUBSECTION_NOT_IN_SOURCE'
    | 'INACTIVE_FOR_DECISION_DATE'
    | 'QUOTE_MISMATCH'
    | 'INTEGRITY_HASH_MISMATCH'
    | 'PROMPT_INJECTION_ECHO'
    | 'EMPTY_CITATIONS'
    | 'EMPTY_POINTS'
    | 'EMPTY_LIMITATIONS'
    | 'EMPTY_RETRIEVED_SOURCES'
    | 'BLANK_ANALYSIS';
  readonly pointIndex: number;
  readonly detail: string;
}

export interface CitationVerificationReport {
  readonly valid: boolean;
  readonly decisionDate: string;
  readonly checkedPoints: number;
  readonly citedSourceIds: readonly string[];
  readonly violations: readonly CitationVerificationViolation[];
}
