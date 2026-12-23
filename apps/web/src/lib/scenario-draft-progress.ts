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

/**
 * Conservative ETA estimate strictly gated on at least 2 completed server waves
 * and actual positive progress. Returns null during FAST mode, startup, or
 * wave 0/1 so the UI never displays fabricated remaining times.
 */
export function estimateRemainingSeconds(input: {
  activeJob: boolean;
  strategy?: 'FAST' | 'DETAILED';
  prepared: number;
  expected: number;
  completedWaves?: number;
  metrics?: { inferenceMs?: number; validationMs?: number; dbWriteMs?: number; queueWaitMs?: number; admissionMs?: number; waves?: number; peakConcurrency?: number };
}): number | null {
  if (!input.activeJob || input.strategy === 'FAST') return null;
  const waves = input.completedWaves ?? input.metrics?.waves ?? 0;
  if (waves < 2 || input.prepared <= 0 || input.prepared >= input.expected) return null;
  const m = input.metrics;
  if (!m) return null;
  const concurrency = Math.max(1, m.peakConcurrency ?? 1);
  // Approximate wall work from parallelized inference plus serial overhead
  const estElapsedMs =
    ((m.inferenceMs ?? 0) + (m.admissionMs ?? 0)) / concurrency +
    (m.validationMs ?? 0) +
    (m.dbWriteMs ?? 0) +
    (m.queueWaitMs ?? 0);
  if (!Number.isFinite(estElapsedMs) || estElapsedMs <= 0) return null;
  const msPerRecord = estElapsedMs / input.prepared;
  const remaining = Math.round(((input.expected - input.prepared) * msPerRecord) / 1000);
  return Number.isFinite(remaining) && remaining > 0 ? remaining : null;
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
