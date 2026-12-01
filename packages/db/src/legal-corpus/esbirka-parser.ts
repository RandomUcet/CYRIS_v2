import { createHash } from 'node:crypto';
import {
  ActNumberSchema,
  ESBIRKA_INFORMATIVE_NOTICE,
  LegalDateSchema,
  NormalizedLegalProvisionSchema,
  Pr119LegalBulkImportSchema,
  Pr119LegalSourceInputSchema,
  type LegalSourceChannel,
  type NormalizedLegalProvision,
  type Pr119LegalBulkImportPayload,
  type Pr119LegalSourceInput,
} from './types.js';

const FORBIDDEN_ACTIVE_HTML_RE =
  /<\s*(script|iframe|object|embed|style|svg|math|form|meta|link|img|base|template)\b|\bon[a-z]{2,20}\s*=|javascript\s*:/i;

function isSafeUnicodeScalar(codePoint: number): boolean {
  if (!Number.isFinite(codePoint) || codePoint <= 0 || codePoint > 0x10ffff) {
    return false;
  }
  // Reject UTF-16 surrogates (0xD800..0xDFFF)
  if (codePoint >= 0xd800 && codePoint <= 0xdfff) return false;
  // Reject C0/C1 control characters except \t (0x09) and \n (0x0A)
  if ((codePoint < 0x20 && codePoint !== 0x09 && codePoint !== 0x0a) || (codePoint >= 0x7f && codePoint <= 0x9f)) {
    return false;
  }
  // Reject Unicode bidi override / isolate characters
  if (
    (codePoint >= 0x202a && codePoint <= 0x202e) ||
    (codePoint >= 0x2066 && codePoint <= 0x2069)
  ) {
    return false;
  }
  return true;
}

const HTML_ENTITY_MAP: Record<string, string> = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&ndash;': '–',
  '&mdash;': '—',
  '&sect;': '§',
};

export class EsbirkaParseError extends Error {
  constructor(
    public readonly code:
      | 'INVALID_JSON'
      | 'INVALID_SCHEMA'
      | 'DANGEROUS_HTML'
      | 'INVALID_DATE'
      | 'INVALID_CITATION'
      | 'EMPTY_PROVISION_TEXT'
      | 'OVERLAPPING_VERSIONS',
    message: string,
  ) {
    super(message);
    this.name = 'EsbirkaParseError';
  }
}

export interface SanitizedFragmentResult {
  readonly text: string;
  readonly crossReferenceIds: readonly string[];
}

/**
 * Sanitizes official e-Sbírka legislative fragment HTML (e.g. `<var>§ 205</var>`,
 * `<a data-odkaz-id="36752317" href="#" class="int_odkaz">odstavci 1</a>`) into
 * clean plain statutory text while extracting internal cross-reference IDs.
 * Fails closed if active/dangerous tags (`<script>`, `<iframe>`, etc.) appear.
 */
export function sanitizeEsbirkaFragmentText(rawHtml: string): SanitizedFragmentResult {
  if (FORBIDDEN_ACTIVE_HTML_RE.test(rawHtml)) {
    throw new EsbirkaParseError(
      'DANGEROUS_HTML',
      'Rejected fragment containing forbidden active HTML markup',
    );
  }

  const crossRefSet = new Set<string>();
  const refMatches = rawHtml.matchAll(/data-odkaz-id\s*=\s*["']([^"']{1,64})["']/gi);
  for (const match of refMatches) {
    const id = match[1]?.trim();
    if (id) crossRefSet.add(id);
  }

  let cleaned = rawHtml
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(p|div|li|tr)\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/<[^>]*$/g, '');

  cleaned = cleaned.replace(
    /&(?:nbsp|amp|lt|gt|quot|#39|apos|ndash|mdash|sect);|&#(\d{1,6});|&#x([0-9a-fA-F]{1,5});/g,
    (entity, dec, hex) => {
      if (entity in HTML_ENTITY_MAP) return HTML_ENTITY_MAP[entity]!;
      if (dec) {
        const codePoint = Number.parseInt(dec, 10);
        return isSafeUnicodeScalar(codePoint)
          ? String.fromCodePoint(codePoint)
          : '';
      }
      if (hex) {
        const codePoint = Number.parseInt(hex, 16);
        return isSafeUnicodeScalar(codePoint)
          ? String.fromCodePoint(codePoint)
          : '';
      }
      return entity;
    },
  );

  // Re-check after entity decoding to block entity-encoded active markup (&lt;script&gt;, &#60;iframe&#62;)
  if (FORBIDDEN_ACTIVE_HTML_RE.test(cleaned)) {
    throw new EsbirkaParseError(
      'DANGEROUS_HTML',
      'Rejected fragment containing entity-encoded forbidden active HTML markup',
    );
  }

  cleaned = cleaned
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return {
    text: cleaned,
    crossReferenceIds: [...crossRefSet],
  };
}

/**
 * Converts e-Sbírka's empirically verified INCLUSIVE `účinnost-znění-do` /
 * `znění-datum-účinnosti-do` into CYRIS's EXCLUSIVE `effectiveTo` (+1 UTC day).
 * Example: 2021-09-30 (inclusive) -> 2021-10-01 (exclusive), matching the exact
 * start date of the succeeding consolidated version without a 1-day blackout gap.
 */
export function inclusiveEndToExclusiveEffectiveTo(
  inclusiveEndDate: string | null | undefined,
): string | null {
  if (!inclusiveEndDate) return null;
  const trimmed = inclusiveEndDate.trim();
  if (!trimmed) return null;
  const parsed = LegalDateSchema.safeParse(trimmed);
  if (!parsed.success) {
    throw new EsbirkaParseError(
      'INVALID_DATE',
      `Invalid e-Sbírka inclusive end date: "${inclusiveEndDate}"`,
    );
  }
  if (parsed.data >= '9999-12-31') {
    throw new EsbirkaParseError(
      'INVALID_DATE',
      `Inclusive end date "${inclusiveEndDate}" overflows ISO 4-digit year range`,
    );
  }
  const dt = new Date(`${parsed.data}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + 1);
  const nextIso = dt.toISOString().slice(0, 10);
  const validatedNext = LegalDateSchema.safeParse(nextIso);
  if (!validatedNext.success) {
    throw new EsbirkaParseError(
      'INVALID_DATE',
      `Converted exclusive end date "${nextIso}" is invalid`,
    );
  }
  return validatedNext.data;
}

/**
 * Extracts canonical Czech act identifier ("40/2009") from e-Sbírka citation ("40/2009 Sb.")
 * or ELI URI ("/eli/cz/sb/2009/40/...").
 */
export function normalizeActCitation(
  rawCitation?: string | null,
  eliOrUri?: string | null,
): string {
  if (rawCitation) {
    const match = rawCitation.trim().match(/^(\d{1,5}\/\d{4})\b/);
    if (match?.[1]) {
      const checked = ActNumberSchema.safeParse(match[1]);
      if (checked.success) return checked.data;
    }
  }
  if (eliOrUri) {
    const eliMatch = eliOrUri.match(/\/eli\/cz\/sb\/(\d{4})\/(\d{1,5})(?:\/|$)/i);
    if (eliMatch?.[1] && eliMatch?.[2]) {
      const candidate = `${eliMatch[2]}/${eliMatch[1]}`;
      const checked = ActNumberSchema.safeParse(candidate);
      if (checked.success) return checked.data;
    }
  }
  throw new EsbirkaParseError(
    'INVALID_CITATION',
    `Cannot extract canonical Czech act number from citation="${rawCitation ?? ''}" uri="${eliOrUri ?? ''}"`,
  );
}

/**
 * Collapses whitespace artifacts observed in real MV ČR data (e.g. "Příloha  Čl. 6" -> "Příloha Čl. 6").
 */
export function normalizeProvisionLabel(raw: string): string {
  return raw.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Extracts the top-level provision key (e.g. `par_205`, `cl_6`, `par_138`) from a
 * real e-Sbírka fragment IRI so paragraph headings, subsections (`odst_1`), and letters (`pism_a`)
 * assemble cleanly into one coherent provision record.
 */
export function extractTopProvisionKeyFromUri(fragmentUri: string): string | null {
  const match = fragmentUri.match(
    /\/(par_[0-9]+[a-z]{0,2}|cl_(?:[0-9]+[a-z]{0,2}|[ivxlcdm]+)|bod_[0-9]+[a-z]{0,2})(?:\/|$)/i,
  );
  if (!match?.[1]) return null;
  const annexMatch = fragmentUri.match(/\/(priloh[ay](?:_[0-9a-z]+)?)\//i);
  const provKey = match[1].toLowerCase();
  return annexMatch?.[1] ? `${annexMatch[1].toLowerCase()}/${provKey}` : provKey;
}

/**
 * Builds a strict official https://e-sbirka.gov.cz/... citation URL compatible with PR #119.
 */
export function buildOfficialEsbirkaUrl(
  act: string,
  effectiveFrom: string,
  relativeFragmentUrl?: string | null,
): string {
  if (relativeFragmentUrl && relativeFragmentUrl.startsWith('/sb/')) {
    const cleanRel = relativeFragmentUrl.replace(/\s+/g, '');
    return `https://e-sbirka.gov.cz${cleanRel}`;
  }
  const [number, year] = act.split('/');
  return `https://e-sbirka.gov.cz/sb/${year}/${number}/${effectiveFrom}`;
}

/**
 * Generates a deterministic RFC 4122 UUIDv5-shaped identifier so central-corpus IDs
 * are directly compatible with PR #119's `LegalResearchDraftSchema` UUID validation.
 */
function deterministicProvisionId(
  collection: string,
  act: string,
  provision: string,
  effectiveFrom: string,
): string {
  const hex = createHash('sha256')
    .update(`${collection}|${act}|${provision}|${effectiveFrom}`)
    .digest('hex')
    .slice(0, 32)
    .split('');
  hex[12] = '5';
  const variantNibble = (Number.parseInt(hex[16]!, 16) & 0x3) | 0x8;
  hex[16] = variantNibble.toString(16);
  const s = hex.join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20, 32)}`;
}

function normalizeEliPath(uri: string): string {
  const idx = uri.indexOf('/eli/');
  if (idx >= 0) return uri.slice(idx);
  const prefixed = uri.match(/esel-esb:(eli\/.+)$/i);
  if (prefixed?.[1]) return `/${prefixed[1]}`;
  return uri;
}

function detectVersionType(raw?: string | null): 'KONSOL' | 'VYHLZNE' | 'OTHER' {
  if (!raw) return 'KONSOL';
  if (raw.includes('KONSOL')) return 'KONSOL';
  if (raw.includes('VYHLZNE')) return 'VYHLZNE';
  return 'OTHER';
}

interface RawFragmentNode {
  readonly act: string;
  readonly actTitle: string;
  readonly versionUri: string;
  readonly effectiveFrom: string;
  readonly sourceInclusiveEffectiveTo: string | null;
  readonly versionType: 'KONSOL' | 'VYHLZNE' | 'OTHER';
  readonly repealed: boolean;
  readonly repealDate: string | null;
  readonly fragmentUri: string;
  readonly citation: string | null;
  readonly hierarchyPath: string | null;
  readonly sortOrderHex: string | null;
  readonly relativeUrl: string | null;
  readonly fragmentType: string | null;
  readonly rawText: string | null;
}

function splitBoundedProvisionText(
  baseProvision: string,
  fullText: string,
  maxChars = 11_800,
): Array<{ readonly provision: string; readonly text: string }> {
  if (fullText.length <= maxChars) {
    return [{ provision: baseProvision, text: fullText }];
  }

  const lines = fullText.split('\n');
  const chunks: string[] = [];
  let current = '';

  for (const line of lines) {
    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length <= maxChars) {
      current = candidate;
      continue;
    }
    if (current) {
      chunks.push(current);
      current = '';
    }
    if (line.length <= maxChars) {
      current = line;
    } else {
      for (let i = 0; i < line.length; i += maxChars) {
        chunks.push(line.slice(i, i + maxChars));
      }
    }
  }
  if (current) chunks.push(current);

  // Prevent a final chunk <20 chars from failing NormalizedLegalProvisionSchema
  if (chunks.length >= 2 && chunks[chunks.length - 1]!.length < 20) {
    const tail = chunks.pop()!;
    const prev = chunks.pop()!;
    if (prev.length + 1 + tail.length <= 12_000) {
      chunks.push(`${prev}\n${tail}`);
    } else {
      const borrow = 20 - tail.length;
      chunks.push(prev.slice(0, prev.length - borrow).trimEnd());
      chunks.push(`${prev.slice(prev.length - borrow)}${tail}`.trimStart());
    }
  }

  return chunks.map((text, index) => {
    const suffix = ` (část ${index + 1}/${chunks.length})`;
    const clampedBase = baseProvision.slice(0, Math.max(1, 100 - suffix.length));
    return {
      provision: `${clampedBase}${suffix}`,
      text,
    };
  });
}

function assembleProvisionsFromNodes(
  nodes: readonly RawFragmentNode[],
  options: {
    readonly channel: LegalSourceChannel;
    readonly capturedAt: string;
    readonly actTitleFallback?: Record<string, string>;
  },
): {
  readonly provisions: NormalizedLegalProvision[];
  readonly warnings: string[];
} {
  const warnings: string[] = [];
  const groups = new Map<string, RawFragmentNode[]>();
  const actsWithKonsol = new Set<string>();

  for (const node of nodes) {
    if (node.versionType === 'KONSOL') {
      actsWithKonsol.add(node.act);
    }
  }

  for (const node of nodes) {
    if (
      node.versionType === 'VYHLZNE' &&
      (node.versionUri.includes('/0000-00-00') || actsWithKonsol.has(node.act))
    ) {
      warnings.push(
        `Skipped promulgated baseline VYHLZNE version ${node.versionUri} for ${node.act} in favor of consolidated KONSOL versions`,
      );
      continue;
    }

    const topKey = extractTopProvisionKeyFromUri(node.fragmentUri);
    if (!topKey) continue;

    const groupKey = `${node.act}|${node.versionUri}|${topKey}`;
    const bucket = groups.get(groupKey);
    if (bucket) {
      bucket.push(node);
    } else {
      groups.set(groupKey, [node]);
    }
  }

  const assembled: NormalizedLegalProvision[] = [];

  for (const [, groupNodes] of groups) {
    const sorted = [...groupNodes].sort((a, b) => {
      const ordA = a.sortOrderHex ?? '';
      const ordB = b.sortOrderHex ?? '';
      if (ordA !== ordB) return ordA.localeCompare(ordB);
      return a.fragmentUri.localeCompare(b.fragmentUri);
    });

    const anchor = sorted[0]!;
    const effectiveFromCheck = LegalDateSchema.safeParse(anchor.effectiveFrom);
    if (!effectiveFromCheck.success) {
      warnings.push(
        `Skipped version with non-calendar effectiveFrom "${anchor.effectiveFrom}" (${anchor.versionUri})`,
      );
      continue;
    }

    const exclusiveEffectiveTo = inclusiveEndToExclusiveEffectiveTo(
      anchor.sourceInclusiveEffectiveTo,
    );
    if (exclusiveEffectiveTo && exclusiveEffectiveTo <= effectiveFromCheck.data) {
      throw new EsbirkaParseError(
        'INVALID_DATE',
        `Effective interval inverted for ${anchor.act} (${anchor.versionUri}): effectiveFrom=${effectiveFromCheck.data}, exclusiveEffectiveTo=${exclusiveEffectiveTo}`,
      );
    }

    const rootNode =
      sorted.find((n) =>
        /\/(par_[0-9]+[a-z]?|cl_[0-9]+[a-z]?|bod_[0-9]+[a-z]?)$/i.test(n.fragmentUri),
      ) ?? anchor;

    const headingNode = sorted.find(
      (n) =>
        n.fragmentType &&
        /Nadpis/i.test(n.fragmentType) &&
        n.rawText &&
        n.rawText.trim().length > 0,
    );

    const rawProvisionLabel =
      rootNode.citation ??
      (rootNode.rawText ? sanitizeEsbirkaFragmentText(rootNode.rawText).text : null) ??
      extractTopProvisionKeyFromUri(rootNode.fragmentUri) ??
      '§';

    const provisionLabel = normalizeProvisionLabel(rawProvisionLabel);
    const headingText = headingNode?.rawText
      ? normalizeProvisionLabel(sanitizeEsbirkaFragmentText(headingNode.rawText).text)
      : provisionLabel;

    const textLines: string[] = [];
    const allCrossRefs = new Set<string>();

    for (const node of sorted) {
      if (!node.rawText) continue;
      const sanitized = sanitizeEsbirkaFragmentText(node.rawText);
      for (const refId of sanitized.crossReferenceIds) {
        allCrossRefs.add(refId);
      }
      if (!sanitized.text) continue;
      if (node === rootNode && sorted.length > 1) {
        const cleanRoot = sanitized.text.replace(/\.$/, '').trim();
        if (cleanRoot === provisionLabel || provisionLabel.endsWith(cleanRoot)) {
          continue;
        }
      }
      if (node === headingNode) {
        continue;
      }
      textLines.push(sanitized.text);
    }

    const bodyText = textLines.join('\n').trim();
    if (bodyText.length < 20) {
      warnings.push(
        `Skipped short/empty provision ${anchor.act} ${provisionLabel} (${anchor.effectiveFrom}): length ${bodyText.length} < 20`,
      );
      continue;
    }

    const parts = splitBoundedProvisionText(provisionLabel, bodyText);
    const sourceUrl = buildOfficialEsbirkaUrl(
      anchor.act,
      effectiveFromCheck.data,
      rootNode.relativeUrl,
    );
    const actTitle =
      anchor.actTitle ||
      options.actTitleFallback?.[anchor.act] ||
      `Zákon č. ${anchor.act} Sb.`;

    for (const part of parts) {
      const sha256 = createHash('sha256').update(part.text).digest('hex');
      const record = NormalizedLegalProvisionSchema.parse({
        id: deterministicProvisionId(
          'CZ_STATUTE',
          anchor.act,
          part.provision,
          effectiveFromCheck.data,
        ),
        collection: 'CZ_STATUTE',
        act: anchor.act,
        actTitle,
        provision: part.provision,
        heading: headingText.slice(0, 250),
        text: part.text,
        effectiveFrom: effectiveFromCheck.data,
        effectiveTo: exclusiveEffectiveTo,
        sourceInclusiveEffectiveTo: anchor.sourceInclusiveEffectiveTo,
        sourceUrl,
        eliUri: normalizeEliPath(rootNode.fragmentUri),
        versionUri: normalizeEliPath(anchor.versionUri),
        versionType: anchor.versionType,
        repealed: anchor.repealed,
        repealDate: anchor.repealDate,
        amendmentRefs: [],
        crossReferenceIds: [...allCrossRefs].slice(0, 128),
        hierarchyPath: rootNode.hierarchyPath,
        sortOrderHex: rootNode.sortOrderHex,
        sha256,
        sourceChannel: options.channel,
        capturedAt: options.capturedAt,
        informativeNotice: ESBIRKA_INFORMATIVE_NOTICE,
        confirmedSource: true,
      });

      assembled.push(record);
    }
  }

  assembled.sort((a, b) => {
    if (a.act !== b.act) return a.act.localeCompare(b.act);
    if (a.effectiveFrom !== b.effectiveFrom) {
      return a.effectiveFrom.localeCompare(b.effectiveFrom);
    }
    if ((a.sortOrderHex ?? '') !== (b.sortOrderHex ?? '')) {
      return (a.sortOrderHex ?? '').localeCompare(b.sortOrderHex ?? '');
    }
    return a.provision.localeCompare(b.provision);
  });

  return { provisions: assembled, warnings };
}

export interface ParseResult {
  readonly provisions: readonly NormalizedLegalProvision[];
  readonly warnings: readonly string[];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function getSparqlString(
  row: Record<string, unknown>,
  key: string,
): string | undefined {
  const cell = asRecord(row[key]);
  return typeof cell?.['value'] === 'string' ? cell['value'] : undefined;
}

/**
 * Parses a verified real MV ČR e-Sbírka SPARQL JSON response
 * (`application/sparql-results+json` from https://opendata.eselpoint.gov.cz/sparql).
 */
export function parseEsbirkaSparqlResponse(
  rawInput: unknown,
  options?: {
    readonly capturedAt?: string;
    readonly actTitles?: Record<string, string>;
  },
): ParseResult {
  const root = asRecord(rawInput);
  const head = asRecord(root?.['head']);
  const results = asRecord(root?.['results']);
  const bindings = results?.['bindings'];

  if (!head || !Array.isArray(head['vars']) || !Array.isArray(bindings)) {
    throw new EsbirkaParseError(
      'INVALID_SCHEMA',
      'Invalid SPARQL JSON response: expected head.vars and results.bindings arrays',
    );
  }

  const capturedAt = options?.capturedAt ?? new Date().toISOString();
  const nodes: RawFragmentNode[] = [];

  for (const item of bindings) {
    const row = asRecord(item);
    if (!row) continue;

    const versionUri = getSparqlString(row, 'ver');
    const fragmentUri = getSparqlString(row, 'zf');
    if (!versionUri || !fragmentUri) continue;

    const act = normalizeActCitation(
      getSparqlString(row, 'citaceAktu'),
      getSparqlString(row, 'akt') ?? versionUri,
    );
    const effectiveFrom = getSparqlString(row, 'od') ?? '';
    const inclusiveEnd = getSparqlString(row, 'do') ?? null;
    const versionType = detectVersionType(getSparqlString(row, 'typZneni'));

    nodes.push({
      act,
      actTitle:
        getSparqlString(row, 'nazevAktu') ??
        options?.actTitles?.[act] ??
        `Zákon č. ${act} Sb.`,
      versionUri,
      effectiveFrom,
      sourceInclusiveEffectiveTo: inclusiveEnd,
      versionType,
      repealed: false,
      repealDate: null,
      fragmentUri,
      citation: getSparqlString(row, 'citace') ?? null,
      hierarchyPath: getSparqlString(row, 'hier') ?? null,
      sortOrderHex: getSparqlString(row, 'poradi') ?? null,
      relativeUrl: getSparqlString(row, 'url') ?? null,
      fragmentType: getSparqlString(row, 'typFrag') ?? null,
      rawText: getSparqlString(row, 'text') ?? null,
    });
  }

  return assembleProvisionsFromNodes(nodes, {
    channel: 'ESBIRKA_SPARQL',
    capturedAt,
    actTitleFallback: options?.actTitles,
  });
}

function getPolozkyArray(
  bundle: Record<string, unknown>,
  key: string,
  required: boolean,
): Record<string, unknown>[] {
  const section = asRecord(bundle[key]);
  const arr = section?.['položky'];
  if (!Array.isArray(arr)) {
    if (required) {
      throw new EsbirkaParseError(
        'INVALID_SCHEMA',
        `Missing required Open Data dump array "${key}.položky"`,
      );
    }
    return [];
  }
  return arr.filter((x): x is Record<string, unknown> => asRecord(x) !== null);
}

function optStr(obj: Record<string, unknown>, key: string): string | null {
  const v = obj[key];
  return typeof v === 'string' ? v : null;
}

/**
 * Parses a real MV ČR e-Sbírka daily Open Data dump bundle
 * (`001PravniAktZneni`, `003PravniAktZneniFragment`, `004PravniAktFragment`, optional `006PravniAktMetadata`)
 * using exact verified field names from https://opendata.eselpoint.gov.cz/datove-sady-esbirka/.
 */
export function parseEsbirkaOpenDataDumpBundle(
  rawBundle: unknown,
  options?: {
    readonly capturedAt?: string;
    readonly filterActs?: readonly string[];
  },
): ParseResult {
  const bundle = asRecord(rawBundle);
  if (!bundle) {
    throw new EsbirkaParseError(
      'INVALID_SCHEMA',
      'Invalid Open Data dump bundle: expected JSON object',
    );
  }

  const zneniItems = getPolozkyArray(bundle, '001PravniAktZneni', true);
  const zfItems = getPolozkyArray(bundle, '003PravniAktZneniFragment', true);
  const fragItems = getPolozkyArray(bundle, '004PravniAktFragment', true);
  const metaItems = getPolozkyArray(bundle, '006PravniAktMetadata', false);

  const capturedAt = options?.capturedAt ?? new Date().toISOString();
  const actFilter = options?.filterActs ? new Set(options.filterActs) : null;

  const repealByAct = new Map<string, string>();
  const titleByAct = new Map<string, string>();
  for (const meta of metaItems) {
    try {
      const act = normalizeActCitation(
        optStr(meta, 'akt-citace'),
        optStr(meta, 'akt-iri'),
      );
      const name = optStr(meta, 'metadata-název');
      if (name) titleByAct.set(act, name);
      const repeal = optStr(meta, 'metadata-datum-zrušení');
      if (repeal) {
        const validRepeal = LegalDateSchema.safeParse(repeal);
        if (validRepeal.success) repealByAct.set(act, validRepeal.data);
      }
    } catch {
      // Ignore non-standard metadata entries
    }
  }

  const zneniByDocId = new Map<number, Record<string, unknown>>();
  for (const zneni of zneniItems) {
    if (zneni['znění-nikdy-nebyl-účinný'] === true) continue;
    const docId = zneni['znění-dokument-id'];
    if (typeof docId === 'number' && Number.isInteger(docId)) {
      zneniByDocId.set(docId, zneni);
    }
  }

  const fragmentById = new Map<number, Record<string, unknown>>();
  for (const frag of fragItems) {
    const id = frag['fragment-id'];
    if (typeof id === 'number' && Number.isInteger(id)) {
      fragmentById.set(id, frag);
    }
  }

  const nodes: RawFragmentNode[] = [];
  for (const zf of zfItems) {
    const docId = zf['znění-dokument-id'];
    if (typeof docId !== 'number') continue;
    const zneni = zneniByDocId.get(docId);
    if (!zneni) continue;

    const act = normalizeActCitation(
      optStr(zneni, 'akt-citace'),
      optStr(zneni, 'akt-iri') ?? optStr(zneni, 'znění-eli') ?? optStr(zneni, 'iri'),
    );
    if (actFilter && !actFilter.has(act)) continue;

    const fragRef = asRecord(zf['právní-akt-fragment']);
    const fragId = fragRef?.['fragment-id'];
    const frag = typeof fragId === 'number' ? fragmentById.get(fragId) : undefined;
    const repealDate = repealByAct.get(act) ?? null;

    nodes.push({
      act,
      actTitle:
        optStr(zneni, 'akt-název-vyhlášený') ??
        titleByAct.get(act) ??
        `Zákon č. ${act} Sb.`,
      versionUri: optStr(zneni, 'znění-eli') ?? optStr(zneni, 'iri') ?? '',
      effectiveFrom: optStr(zneni, 'znění-datum-účinnosti-od') ?? '',
      sourceInclusiveEffectiveTo: optStr(zneni, 'znění-datum-účinnosti-do'),
      versionType: detectVersionType(optStr(zneni, 'cis-esb-typ-znění-položka')),
      repealed: Boolean(zneni['znění-je-zrušen'] === true || repealDate),
      repealDate,
      fragmentUri: optStr(zf, 'znění-fragment-eli') ?? optStr(zf, 'iri') ?? '',
      citation: optStr(zf, 'znění-fragment-citace'),
      hierarchyPath: optStr(zf, 'znění-fragment-hierarchie'),
      sortOrderHex: optStr(zf, 'znění-fragment-hierarchie-hex'),
      relativeUrl: optStr(zf, 'znění-fragment-url'),
      fragmentType: frag ? optStr(frag, 'cis-esb-typ-fragmentu-položka') : null,
      rawText: frag ? optStr(frag, 'fragment-text') : null,
    });
  }

  return assembleProvisionsFromNodes(nodes, {
    channel: 'ESBIRKA_OPENDATA_DUMP',
    capturedAt,
  });
}

/**
 * Projects central-corpus NormalizedLegalProvision records into strictly validated
 * PR #119 `LegalBulkImportSchema` batches (<= 100 items and <= 400,000 chars each),
 * allowing seamless import into existing event legal libraries without duplicating PR #119 code.
 */
export function toPr119BulkImportBatches(
  provisions: readonly NormalizedLegalProvision[],
): Pr119LegalBulkImportPayload[] {
  const batches: Pr119LegalBulkImportPayload[] = [];
  let current: Pr119LegalSourceInput[] = [];
  let currentChars = 0;

  for (const item of provisions) {
    const projected = Pr119LegalSourceInputSchema.parse({
      act: item.act,
      provision: item.provision,
      heading: item.heading,
      text: item.text,
      effectiveFrom: item.effectiveFrom,
      effectiveTo: item.effectiveTo,
      sourceUrl: item.sourceUrl,
      confirmedSource: true,
    });

    if (
      current.length >= 100 ||
      (current.length > 0 && currentChars + projected.text.length > 400_000)
    ) {
      batches.push(Pr119LegalBulkImportSchema.parse({ sources: current }));
      current = [];
      currentChars = 0;
    }

    current.push(projected);
    currentChars += projected.text.length;
  }

  if (current.length > 0) {
    batches.push(Pr119LegalBulkImportSchema.parse({ sources: current }));
  }

  return batches;
}
