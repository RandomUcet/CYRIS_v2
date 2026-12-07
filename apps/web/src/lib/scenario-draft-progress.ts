type Draft = { id: string; eventId: string; status: string; prepared?: number };
export function draftProgress(prepared: number, expected: number) {
  const safeExpected = Number.isSafeInteger(expected) && expected > 0 ? expected : 0;
  const safePrepared = Number.isSafeInteger(prepared) ? Math.max(0, Math.min(prepared, safeExpected)) : 0;
  return { prepared: safePrepared, expected: safeExpected, percent: safeExpected ? Math.floor(safePrepared / safeExpected * 100) : 0 };
}
export function assertDraftAdvance(previous: Draft, next: Draft): boolean {
  return next.id === previous.id && next.eventId === previous.eventId && next.status === 'DRAFT' &&
    typeof next.prepared === 'number' && Number.isSafeInteger(next.prepared) && next.prepared > (previous.prepared ?? 0);
}
export function formatElapsed(seconds: number): string {
  const elapsed = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  return Math.floor(elapsed / 60) + ':' + String(elapsed % 60).padStart(2, '0');
}

/** Detailed requests cannot span record categories; each page holds up to 12. */
export function plannedInferenceCalls(counts: readonly number[], strategy: 'FAST' | 'DETAILED'): number {
  if (!counts.length || counts.some(n => !Number.isSafeInteger(n) || n < 0) || !counts.some(n => n > 0)) return 0;
  return strategy === 'FAST' ? 1 : counts.reduce((sum, n) => sum + Math.ceil(n / 12), 0);
}

/** Ignore brief network hiccups without mistaking stale progress for a stopped job. */
export function createDraftPollHealth() {
  let consecutiveFailures = 0;
  return {
    recordFailure: () => ++consecutiveFailures === 3,
    recordSuccess: () => { consecutiveFailures = 0; },
  };
}

/** Active background jobs remain stored as drafts until publication. */
export function scenarioBatchHistoryStatus(batch: { status: string; generation?: { state: string } | null }) {
  if (batch.status === 'DRAFT' && (batch.generation?.state === 'QUEUED' || batch.generation?.state === 'RUNNING')) {
    return 'GENERATING';
  }
  return batch.status;
}

/** Match the operator's query against existing history fields, never changing stored content. */
export function scenarioHistoryMatches(
  batch: { identifier: string; brief?: string | null; source?: string | null; seed?: number | null },
  query: string,
): boolean {
  const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ł/g, 'l');
  const words = fold(query).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const fields = [batch.identifier, batch.brief, batch.source, batch.seed].map(value => fold(String(value ?? '')));
  return words.every(word => fields.some(field => field.includes(word)));
}
