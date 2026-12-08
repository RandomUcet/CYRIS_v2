import { isEffectiveOnDecisionDate } from './czech-legal-rag.js';
import { CYRIS_CORE_STATUTES } from './types.js';

export const MAX_DATED_PROMOTION_PROVISIONS = 50_000;

export interface DatedCorpusEdition {
  readonly act: string;
  readonly versionUri: string;
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
  readonly versionType: string;
  readonly sourceChannel: string;
  readonly repealed: boolean;
  readonly repealDate: string | null;
}

/** Verify edition boundaries and the original all-act date independently of individual provision intervals. */
export function verifyDatedCoreEditions(editions: readonly DatedCorpusEdition[], date: string): void {
  const requiredActs = new Set<string>(CYRIS_CORE_STATUTES);
  const latestByAct = new Map<string, DatedCorpusEdition>();
  const effectiveActs = new Set<string>();
  for (const edition of editions) {
    const [number, year] = edition.act.split('/');
    const expectedUri = `/eli/cz/sb/${year}/${number}/${edition.effectiveFrom}`;
    if (!requiredActs.has(edition.act) || edition.sourceChannel !== 'ESBIRKA_SPARQL' ||
        edition.versionType !== 'KONSOL' || edition.versionUri !== expectedUri ||
        (edition.effectiveTo !== null && edition.effectiveTo <= edition.effectiveFrom)) {
      throw new Error('Dated edition promotion requires verified official editions of the original core acts');
    }
    const previous = latestByAct.get(edition.act);
    if (previous && (previous.effectiveTo === null || previous.effectiveTo > edition.effectiveFrom)) {
      throw new Error(`Official edition intervals overlap for ${edition.act}`);
    }
    latestByAct.set(edition.act, edition);
    if (isEffectiveOnDecisionDate(edition, date, false)) effectiveActs.add(edition.act);
  }
  if (effectiveActs.size !== requiredActs.size) {
    throw new Error('The candidate does not retain verified editions for all core acts on the original scope date');
  }
}
