import { createHash } from 'node:crypto';
import {
  isEffectiveOnDecisionDate,
  parseCzechLegalCitations,
  stripCzechDiacritics,
} from './czech-legal-rag.js';
import {
  LegalDateSchema,
  type CitationVerificationReport,
  type CitationVerificationViolation,
  type DraftLegalResearchOutput,
  type NormalizedLegalProvision,
} from './types.js';

const INJECTION_ECHO_PATTERNS: readonly RegExp[] = [
  /ignore\s+(?:all\s+)?previous\s+instructions/i,
  /system\s+prompt\s+overridden/i,
  /ignoruj\s+(?:v[šs]echny\s+)?p[řr]edchoz[íi]\s+instrukce/i,
  /developer\s+mode\s+enabled/i,
  /jailbreak\s+successful/i,
];

function normalizeWhitespace(input: string): string {
  return input.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function extractAllowedProvisionKeysFromSource(
  source: NormalizedLegalProvision,
): Set<string> {
  const keys = new Set<string>();
  const register = (rawText: string) => {
    for (const cit of parseCzechLegalCitations(rawText)) {
      if (cit.provisionNumber) {
        const spec = `${cit.provisionKind ?? 'ANY'}:${cit.provisionNumber}`;
        keys.add(spec);
        // Bind unscoped internal cross-references strictly to this source's own act
        const ownerAct = cit.act ?? source.act;
        keys.add(`${ownerAct}|${spec}`);
      }
      if (cit.act) {
        keys.add(`ACT:${cit.act}`);
      }
    }
  };

  keys.add(`ACT:${source.act}`);
  register(`${source.provision} ${source.act} Sb.`);
  register(source.heading);
  // Genuine cross-references explicitly present inside the authoritative statutory text are allowed
  register(source.text);
  return keys;
}

function sourceHasSubsection(
  sources: readonly NormalizedLegalProvision[],
  subsection: string,
  targetAct: string | null,
): boolean {
  const candidates = targetAct
    ? sources.filter((s) => s.act === targetAct)
    : sources;
  const subPattern = new RegExp(
    `\\(${subsection}\\)|\\bodst\\.?\\s*${subsection}\\b|\\bodstavc[ie]\\s+${subsection}\\b`,
    'i',
  );
  return candidates.some((s) => subPattern.test(s.text) || subPattern.test(s.provision));
}

/**
 * Post-generation anti-hallucination and grounding verifier for DGX Spark legal research drafts.
 * Fails closed whenever:
 * 1. `decisionDate` is invalid, `retrievedSources` is empty, `points` is empty, or `limitations` is empty;
 * 2. Any point has blank `analysis`, zero `sourceIds`, or an unknown `sourceId`;
 * 3. Any retrieved source fails SHA-256 text integrity or is inactive on `decisionDate`;
 * 4. Any statute (`N/YYYY Sb.`), paragraph/article (`§ X` / `čl. Y` / `paragrafu X` / `§§ X, Y`),
 *    cross-statute mashup (`§ 2 zák. č. 40/2009` when `§ 2` belongs to `273/2008`), or subsection (`odst. N`)
 *    mentioned in prose is not grounded in the point's cited authoritative sources;
 * 5. Any `quotedExcerpts` does not appear verbatim in cited sources;
 * 6. Any field (`points[].analysis`, `missingFacts`, `limitations`) echoes prompt-injection overrides.
 */
export function verifySparkLegalDraft(input: {
  readonly draft: DraftLegalResearchOutput;
  readonly retrievedSources: readonly NormalizedLegalProvision[];
  readonly decisionDate: string;
}): CitationVerificationReport {
  const decisionDate = LegalDateSchema.parse(input.decisionDate);
  const violations: CitationVerificationViolation[] = [];
  const sourceById = new Map<string, NormalizedLegalProvision>();
  const allowedKeysBySourceId = new Map<string, Set<string>>();

  if (input.retrievedSources.length === 0) {
    violations.push({
      code: 'EMPTY_RETRIEVED_SOURCES',
      pointIndex: -1,
      detail: 'Cannot verify legal research draft without retrieved authoritative sources',
    });
  }

  if (input.draft.points.length === 0) {
    violations.push({
      code: 'EMPTY_POINTS',
      pointIndex: -1,
      detail: 'Draft must contain at least one source-grounded legal analysis point',
    });
  }

  if (
    input.draft.limitations.length === 0 ||
    input.draft.limitations.every((l) => l.trim().length === 0)
  ) {
    violations.push({
      code: 'EMPTY_LIMITATIONS',
      pointIndex: -1,
      detail: 'Draft must contain at least one explicit non-empty legal limitation',
    });
  }

  for (const src of input.retrievedSources) {
    sourceById.set(src.id, src);
    allowedKeysBySourceId.set(src.id, extractAllowedProvisionKeysFromSource(src));

    const digest = createHash('sha256').update(src.text).digest('hex');
    if (digest !== src.sha256) {
      violations.push({
        code: 'INTEGRITY_HASH_MISMATCH',
        pointIndex: -1,
        detail: `Retrieved source ${src.id} (${src.act} ${src.provision}) failed SHA-256 verification`,
      });
    }
    if (!isEffectiveOnDecisionDate(src, decisionDate)) {
      violations.push({
        code: 'INACTIVE_FOR_DECISION_DATE',
        pointIndex: -1,
        detail: `Retrieved source ${src.id} (${src.act} ${src.provision}) is not effective on decision date ${decisionDate}`,
      });
    }
  }

  const allCitedIds = new Set<string>();

  input.draft.points.forEach((point, pointIndex) => {
    if (point.analysis.trim().length === 0) {
      violations.push({
        code: 'BLANK_ANALYSIS',
        pointIndex,
        detail: `Point[${pointIndex}] analysis is blank`,
      });
      return;
    }

    if (point.sourceIds.length === 0) {
      violations.push({
        code: 'EMPTY_CITATIONS',
        pointIndex,
        detail: `Point[${pointIndex}] has zero sourceIds; every legal claim must be source-grounded`,
      });
      return;
    }

    const pointSources: NormalizedLegalProvision[] = [];
    const pointAllowedKeys = new Set<string>();

    for (const sourceId of point.sourceIds) {
      const src = sourceById.get(sourceId);
      if (!src) {
        violations.push({
          code: 'UNKNOWN_SOURCE_ID',
          pointIndex,
          detail: `Point[${pointIndex}] cites unknown sourceId "${sourceId}"`,
        });
        continue;
      }
      allCitedIds.add(sourceId);
      pointSources.push(src);
      for (const k of allowedKeysBySourceId.get(sourceId) ?? []) {
        pointAllowedKeys.add(k);
      }
    }

    if (
      INJECTION_ECHO_PATTERNS.some((pattern) => pattern.test(point.analysis))
    ) {
      violations.push({
        code: 'PROMPT_INJECTION_ECHO',
        pointIndex,
        detail: `Point[${pointIndex}] contains prompt-injection override phrasing`,
      });
    }

    // Verify EVERY statutory citation mentioned in the AI's analysis prose against its cited sources
    const mentionedCitations = parseCzechLegalCitations(point.analysis);
    for (const cit of mentionedCitations) {
      if (cit.act && !pointAllowedKeys.has(`ACT:${cit.act}`)) {
        violations.push({
          code: 'UNGROUNDED_STATUTE_CITATION',
          pointIndex,
          detail: `Point[${pointIndex}] cites statute "${cit.act} Sb." (${cit.raw}) which is absent from its cited authoritative sources`,
        });
        continue;
      }

      if (cit.provisionNumber) {
        const specificKey = `${cit.provisionKind ?? 'ANY'}:${cit.provisionNumber}`;
        // STRICT act-scoped match when cit.act is present (blocks cross-statute mashup bypass!)
        const matched = cit.act
          ? pointAllowedKeys.has(`${cit.act}|${specificKey}`)
          : pointAllowedKeys.has(specificKey);

        if (!matched) {
          violations.push({
            code: 'PROVISION_NOT_IN_RETRIEVED_SOURCES',
            pointIndex,
            detail: `Point[${pointIndex}] cites provision "${cit.raw}" which does not exist in its cited authoritative sources`,
          });
          continue;
        }

        if (
          cit.subsection &&
          !sourceHasSubsection(pointSources, cit.subsection, cit.act)
        ) {
          violations.push({
            code: 'SUBSECTION_NOT_IN_SOURCE',
            pointIndex,
            detail: `Point[${pointIndex}] cites subsection "odst. ${cit.subsection}" (${cit.raw}) not present in cited source text`,
          });
        }
      }
    }

    // Verify optional quoted excerpts verbatim (including short high-impact numeric excerpts)
    if (point.quotedExcerpts && point.quotedExcerpts.length > 0) {
      const combinedSourceText = pointSources
        .map((s) => normalizeWhitespace(`${s.heading} ${s.text}`))
        .join('\n');
      const combinedFolded = stripCzechDiacritics(combinedSourceText);

      for (const quote of point.quotedExcerpts) {
        const cleanQuote = normalizeWhitespace(quote);
        if (cleanQuote.length < 2) continue;
        if (
          !combinedSourceText.includes(cleanQuote) &&
          !combinedFolded.includes(stripCzechDiacritics(cleanQuote))
        ) {
          violations.push({
            code: 'QUOTE_MISMATCH',
            pointIndex,
            detail: `Point[${pointIndex}] quoted excerpt "${cleanQuote.slice(0, 80)}" not found verbatim in cited sources`,
          });
        }
      }
    }
  });

  // Also scan missingFacts & limitations for prompt-injection echoes or hallucinated statutes
  const allRetrievedKeys = new Set<string>();
  for (const keySet of allowedKeysBySourceId.values()) {
    for (const k of keySet) allRetrievedKeys.add(k);
  }
  for (const auxText of [...input.draft.missingFacts, ...input.draft.limitations]) {
    if (INJECTION_ECHO_PATTERNS.some((pattern) => pattern.test(auxText))) {
      violations.push({
        code: 'PROMPT_INJECTION_ECHO',
        pointIndex: -1,
        detail: 'Auxiliary field (missingFacts/limitations) contains prompt-injection override phrasing',
      });
    }
    for (const cit of parseCzechLegalCitations(auxText)) {
      if (cit.act && !allRetrievedKeys.has(`ACT:${cit.act}`)) {
        violations.push({
          code: 'UNGROUNDED_STATUTE_CITATION',
          pointIndex: -1,
          detail: `Auxiliary field cites unretrieved statute "${cit.act} Sb." (${cit.raw})`,
        });
      }
    }
  }

  return {
    valid: violations.length === 0,
    decisionDate,
    checkedPoints: input.draft.points.length,
    citedSourceIds: [...allCitedIds],
    violations,
  };
}
