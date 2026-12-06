import {
  isEffectiveOnDecisionDate,
  type HybridLegalCorpusSearchService,
  type NormalizedLegalProvision,
  type PostgresLegalCorpusRepository,
} from '@cyris/db';

/**
 * Origin discriminator ensuring global official Czech legislation (`legal_corpus_provisions`)
 * is NEVER conflated with exercise-private curated/fictional organizer material (`legal_library`)
 * and NEVER duplicated per operation.
 */
export type LegalSourceOrigin =
  | 'OFFICIAL_GLOBAL_CORPUS'
  | 'EXERCISE_CURATED_OVERRIDE';

export interface ResolvedLegalContextSource {
  readonly id: string;
  readonly origin: LegalSourceOrigin;
  readonly snapshotId: string | null;
  readonly act: string;
  readonly provision: string;
  readonly heading: string;
  readonly text: string;
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
  readonly sourceUrl: string;
  readonly sha256: string;
}

export interface EventPrivateLegalExcerpt {
  readonly id: string;
  readonly act: string;
  readonly provision: string;
  readonly heading: string;
  readonly text: string;
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
  readonly sourceUrl: string;
  readonly sha256: string;
}

export interface CombinedLegalRetrievalResult {
  readonly decisionDate: string;
  readonly searchEngine: 'TYPESENSE' | 'POSTGRES_FALLBACK';
  readonly degradedReason: string | null;
  readonly globalSnapshotId: string | null;
  readonly officialScopeDate?: string;
  readonly sources: readonly ResolvedLegalContextSource[];
  readonly totalContextChars: number;
  readonly failClosedReason: string | null;
}

/**
 * Exact integration bridge contract for Lead to wire into PR #119 `LegalLibraryService.retrieve()`
 * once PR #119 and PR #127/Phase 2 are merged.
 *
 * Rules enforced:
 * 1. Global official statutes are read directly from the single shared active PostgreSQL/Typesense
 *    corpus snapshot — ZERO rows are copied into event-scoped `legal_library`.
 * 2. Event-private organizer material (`eventOverrides`) is clearly labelled
 *    `EXERCISE_CURATED_OVERRIDE` and never overwrites or mutates global corpus snapshots.
 * 3. Bounded to PR #119's exact Spark context budget (max 5 sources, max 30,000 chars).
 * 4. Fails closed when neither global official law nor event-private excerpts match `decisionDate`.
 */
export async function resolveCombinedLegalSourcesForOperation(input: {
  readonly searchService: Pick<HybridLegalCorpusSearchService, 'search'>;
  readonly question: string;
  readonly decisionDate: string;
  readonly eventPrivateExcerpts?: readonly EventPrivateLegalExcerpt[];
  readonly maxSources?: number;
  readonly maxContextChars?: number;
}): Promise<CombinedLegalRetrievalResult> {
  const maxSources = Math.max(1, Math.min(5, input.maxSources ?? 5));
  const maxContextChars = Math.max(
    500,
    Math.min(30_000, input.maxContextChars ?? 30_000),
  );

  const globalRes = await input.searchService.search({
    question: input.question,
    decisionDate: input.decisionDate,
    collection: 'CZ_STATUTE',
    maxResults: maxSources,
    maxContextChars,
  });

  const combined: ResolvedLegalContextSource[] = [];
  const seenKeys = new Set<string>();
  let totalChars = 0;

  // 1. Official legislation has precedence; private excerpts are not authoritative.
  for (const prov of globalRes.provisions) {
    if (combined.length >= maxSources) break;
    if (!globalRes.snapshotId || !isEffectiveOnDecisionDate(prov, input.decisionDate)) continue;
    if (totalChars + prov.text.length > maxContextChars) continue;
    const key = `${prov.act}|${prov.provision}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    combined.push(mapGlobalToResolved(prov, globalRes.snapshotId));
    totalChars += prov.text.length;
  }


  // 2. Supplement with event-private material; never shadow an official provision.
  for (const priv of input.eventPrivateExcerpts ?? []) {
    if (combined.length >= maxSources) break;
    if (
      !isEffectiveOnDecisionDate(
        {
          effectiveFrom: priv.effectiveFrom,
          effectiveTo: priv.effectiveTo,
          repealed: false,
          repealDate: null,
        },
        input.decisionDate,
      )
    ) {
      continue;
    }
    if (totalChars + priv.text.length > maxContextChars) continue;
    const key = `${priv.act}|${priv.provision}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    combined.push({
      ...priv,
      origin: 'EXERCISE_CURATED_OVERRIDE',
      snapshotId: null,
    });
    totalChars += priv.text.length;
  }

  return {
    decisionDate: input.decisionDate,
    searchEngine: globalRes.engine,
    degradedReason: globalRes.degradedReason,
    globalSnapshotId: globalRes.snapshotId,
    ...(globalRes.scopeDate?{officialScopeDate:globalRes.scopeDate}:{}),
    sources: combined,
    totalContextChars: totalChars,
    failClosedReason:
      combined.length === 0
        ? globalRes.failClosedReason ??
          `No matching official or exercise legal sources effective on ${input.decisionDate}`
        : null,
  };
}

function mapGlobalToResolved(
  prov: NormalizedLegalProvision,
  snapshotId: string | null,
): ResolvedLegalContextSource {
  return {
    id: prov.id,
    origin: 'OFFICIAL_GLOBAL_CORPUS',
    snapshotId,
    act: prov.act,
    provision: prov.provision,
    heading: prov.heading,
    text: prov.text,
    effectiveFrom: prov.effectiveFrom,
    effectiveTo: prov.effectiveTo,
    sourceUrl: prov.sourceUrl,
    sha256: prov.sha256,
  };
}

export type LegalCorpusDiagnosticsReader = Pick<
  PostgresLegalCorpusRepository,
  'getDiagnostics' | 'pauseSync' | 'resumeSync' | 'rollbackActiveSnapshot'
>;
