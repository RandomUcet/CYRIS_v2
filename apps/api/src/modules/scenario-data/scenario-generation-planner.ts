import { BadGatewayException, ConflictException } from '@nestjs/common';
import { ScenarioLinkSlots, type ScenarioDataCounts } from '@cyris/contracts';
import { parseModelJson } from '../ai/structured-output.js';
import { fullName, nameKey, rowSchemas, type Kind, type World } from './world.js';

export type DraftLink = {
  source: Kind;
  index: number;
  target: Kind;
  targetIndex: number;
  relation: string;
};

export type CandidateLink = {
  target: Kind;
  targetIndex: number;
  relation: string;
  label: string;
};

export type ScenarioGenerationMetrics = {
  queueWaitMs: number;
  admissionMs: number;
  inferenceMs: number;
  validationMs: number;
  dbWriteMs: number;
  inferenceCalls: number;
  waves: number;
  retries: number;
  salvagedPages: number;
  repairedNames: number;
  peakConcurrency: number;
};

export type ScenarioPageTask = {
  kind: Kind;
  start: number;
  count: number;
  slotIndex: number;
};

export type ScenarioTuning = {
  maxPageSize: number;
  maxConcurrentPages: number;
  interWaveDelayMs: number;
};

/**
 * Dependency-ordered stages matching relatedKinds:
 * - Stage 0: locations (no link targets)
 * - Stage 1: organisations, vehicles, devices (depend only on locations)
 * - Stage 2: persons (depend on organisations, devices, vehicles)
 * - Stage 3: weapons (depend on persons)
 */
export const DEPENDENCY_STAGES: readonly (readonly Kind[])[] = [
  ['locations'],
  ['organisations', 'vehicles', 'devices'],
  ['persons'],
  ['weapons'],
] as const;

export const DEFAULT_KIND_PAGE_SIZES: Record<Kind, number> = {
  locations: 24,
  organisations: 24,
  vehicles: 25,
  devices: 25,
  persons: 20,
  weapons: 25,
};

export const MIN_ADAPTIVE_PAGE_SIZE = 6;
export const MAX_ADAPTIVE_PAGE_SIZE = 25;
export const MAX_WAVE_CONCURRENCY = 4;
export const MAX_MODEL_JSON_CHARS = 96_000;

function parseBoundedInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

export function readScenarioTuning(env: NodeJS.ProcessEnv = process.env): ScenarioTuning {
  return {
    maxPageSize: parseBoundedInt(
      env.CYRIS_SCENARIO_MAX_PAGE_SIZE,
      MAX_ADAPTIVE_PAGE_SIZE,
      MIN_ADAPTIVE_PAGE_SIZE,
      MAX_ADAPTIVE_PAGE_SIZE,
    ),
    maxConcurrentPages: parseBoundedInt(
      env.CYRIS_SCENARIO_MAX_CONCURRENT_PAGES,
      3,
      1,
      MAX_WAVE_CONCURRENCY,
    ),
    interWaveDelayMs: parseBoundedInt(env.CYRIS_SCENARIO_INTER_WAVE_DELAY_MS, 10, 0, 500),
  };
}

/**
 * Always stays strictly within both configured scenario concurrency and the
 * cluster's regular-lane capacity (which already reserves EXCON support lane headroom).
 */
export function resolveWaveConcurrency(regularLaneCapacity: number, configuredMaxPages: number): number {
  const safeRegular = Number.isFinite(regularLaneCapacity) ? Math.max(1, Math.floor(regularLaneCapacity)) : 1;
  const safeConfigured = Number.isFinite(configuredMaxPages) ? Math.max(1, Math.floor(configuredMaxPages)) : 1;
  return Math.max(1, Math.min(safeRegular, safeConfigured, MAX_WAVE_CONCURRENCY));
}

export function shrinkAdaptivePageSize(currentCap: number): number {
  const safe = Number.isFinite(currentCap) ? Math.floor(currentCap) : MAX_ADAPTIVE_PAGE_SIZE;
  return Math.max(MIN_ADAPTIVE_PAGE_SIZE, Math.floor(safe / 2));
}

export function adaptiveMaxTokens(kind: Kind, count: number): number {
  const perRecord = kind === 'persons' ? 175 : 145;
  return Math.min(4096, Math.max(900, count * perRecord + 380));
}

/**
 * Splits a remaining count into balanced chunks <= maxChunk so we avoid
 * wasteful 1-record tail calls and spread work evenly across concurrent slots.
 */
export function splitBalancedChunks(remaining: number, maxChunk: number): number[] {
  if (remaining <= 0) return [];
  const cap = Math.max(1, Math.floor(maxChunk));
  const pageCount = Math.ceil(remaining / cap);
  const base = Math.floor(remaining / pageCount);
  const extra = remaining % pageCount;
  return Array.from({ length: pageCount }, (_, i) => base + (i < extra ? 1 : 0));
}

/**
 * Plans the next bounded wave of independent page tasks within the first
 * incomplete dependency stage. Every task in a returned wave has a disjoint
 * (kind, start..start+count) slice and depends only on already-completed stages.
 */
export function planNextStageWave(
  counts: ScenarioDataCounts,
  rows: World,
  options: {
    maxConcurrency: number;
    maxPageSize: number;
    adaptivePageSize?: number;
  },
): ScenarioPageTask[] {
  const stage = DEPENDENCY_STAGES.find((kindsInStage) =>
    kindsInStage.some((kind) => rows[kind].length < counts[kind]),
  );
  if (!stage) return [];

  const concurrency = Math.max(1, Math.min(MAX_WAVE_CONCURRENCY, Math.floor(options.maxConcurrency)));
  const globalCap = Math.max(
    MIN_ADAPTIVE_PAGE_SIZE,
    Math.min(
      MAX_ADAPTIVE_PAGE_SIZE,
      Math.floor(options.maxPageSize),
      Math.floor(options.adaptivePageSize ?? MAX_ADAPTIVE_PAGE_SIZE),
    ),
  );

  // Build per-kind queues of balanced chunks for all remaining kinds in this stage.
  const perKindQueues: Array<{ kind: Kind; nextStart: number; chunks: number[] }> = [];
  for (const kind of stage) {
    const start = rows[kind].length;
    const remaining = counts[kind] - start;
    if (remaining <= 0) continue;
    const kindCap = Math.min(DEFAULT_KIND_PAGE_SIZES[kind], globalCap);
    perKindQueues.push({
      kind,
      nextStart: start,
      chunks: splitBalancedChunks(remaining, kindCap),
    });
  }

  // Round-robin across incomplete kinds in the stage so heterogeneous stages
  // (e.g. organisations + vehicles + devices) execute concurrently in a single wave.
  const tasks: ScenarioPageTask[] = [];
  let madeProgress = true;
  while (tasks.length < concurrency && madeProgress) {
    madeProgress = false;
    for (const queue of perKindQueues) {
      if (tasks.length >= concurrency) break;
      const chunk = queue.chunks.shift();
      if (chunk === undefined) continue;
      tasks.push({
        kind: queue.kind,
        start: queue.nextStart,
        count: chunk,
        slotIndex: tasks.length,
      });
      queue.nextStart += chunk;
      madeProgress = true;
    }
  }

  return tasks;
}

export function emptyMetrics(): ScenarioGenerationMetrics {
  return {
    queueWaitMs: 0,
    admissionMs: 0,
    inferenceMs: 0,
    validationMs: 0,
    dbWriteMs: 0,
    inferenceCalls: 0,
    waves: 0,
    retries: 0,
    salvagedPages: 0,
    repairedNames: 0,
    peakConcurrency: 0,
  };
}

export function mergeMetrics(
  base: ScenarioGenerationMetrics | undefined,
  delta: Partial<ScenarioGenerationMetrics>,
): ScenarioGenerationMetrics {
  const prev = base ?? emptyMetrics();
  return {
    queueWaitMs: prev.queueWaitMs + (delta.queueWaitMs ?? 0),
    admissionMs: prev.admissionMs + (delta.admissionMs ?? 0),
    inferenceMs: prev.inferenceMs + (delta.inferenceMs ?? 0),
    validationMs: prev.validationMs + (delta.validationMs ?? 0),
    dbWriteMs: prev.dbWriteMs + (delta.dbWriteMs ?? 0),
    inferenceCalls: prev.inferenceCalls + (delta.inferenceCalls ?? 0),
    waves: prev.waves + (delta.waves ?? 0),
    retries: prev.retries + (delta.retries ?? 0),
    salvagedPages: prev.salvagedPages + (delta.salvagedPages ?? 0),
    repairedNames: prev.repairedNames + (delta.repairedNames ?? 0),
    peakConcurrency: Math.max(prev.peakConcurrency, delta.peakConcurrency ?? 0),
  };
}

export type ParsedScenarioPage<K extends Kind = Kind> = {
  records: World[K];
  links: DraftLink[];
  salvaged: boolean;
  repairedNames: number;
};

/**
 * Accepts either a JSON object wrapper `{ records: [...] }` (preferred with
 * `response_format: json_object`) or a legacy raw JSON array `[...]`.
 * Validates records individually so one malformed entry or duplicate name
 * never discards an entire 12–25 record Spark inference.
 */
export function parseAndSalvageScenarioPage<K extends Kind>(params: {
  output: string;
  kind: K;
  expectedCount: number;
  start: number;
  targets: CandidateLink[];
  taken: Set<string>;
  reservePersons?: Array<{ givenName: string; familyName: string }>;
  strictLinks?: boolean;
}): ParsedScenarioPage<K> {
  const { output, kind, expectedCount, start, targets, taken, reservePersons = [], strictLinks = false } = params;

  let raw: unknown;
  try {
    raw = parseModelJson(output, MAX_MODEL_JSON_CHARS);
  } catch {
    throw new BadGatewayException('Spark returned incomplete JSON. Resume this draft to retry the page.');
  }

  let items: unknown[] | null = null;
  if (Array.isArray(raw)) {
    items = raw;
  } else if (raw && typeof raw === 'object' && Array.isArray((raw as { records?: unknown }).records)) {
    items = (raw as { records: unknown[] }).records;
  }

  if (!items || items.length === 0) {
    throw new BadGatewayException('Spark returned incomplete records. Resume this draft to retry the page.');
  }

  const recordSchema = rowSchemas[kind].extend({ links: ScenarioLinkSlots });
  const records: Array<World[K][number]> = [];
  const links: DraftLink[] = [];
  let repairedNames = 0;
  let reserveCursor = 0;

  const takeReserveName = (): { givenName: string; familyName: string } | null => {
    while (reserveCursor < reservePersons.length) {
      const candidate = reservePersons[reserveCursor++]!;
      const key = nameKey(fullName(candidate));
      if (!taken.has(key)) {
        return candidate;
      }
    }
    return null;
  };

  for (const rawItem of items) {
    if (records.length >= expectedCount) break;
    const validated = recordSchema.safeParse(rawItem);
    if (!validated.success) continue;

    const { links: slotList, ...record } = validated.data as Record<string, unknown> & { links: number[] };

    if (kind === 'persons') {
      const person = record as World['persons'][number];
      let key = nameKey(fullName(person));
      if (taken.has(key)) {
        const replacement = takeReserveName();
        if (!replacement) {
          if (records.length === 0) {
            throw new ConflictException('Spark repeated a name. Resume the draft to request a new page.');
          }
          continue;
        }
        person.givenName = replacement.givenName;
        person.familyName = replacement.familyName;
        key = nameKey(fullName(person));
        repairedNames++;
      }
      taken.add(key);
    }

    const recordIndex = start + records.length;
    for (const slot of new Set(slotList)) {
      const target = targets[slot];
      if (!target) {
        if (strictLinks) {
          throw new BadGatewayException('Spark referenced an unknown record. Resume to retry this page.');
        }
        continue;
      }
      links.push({
        source: kind,
        index: recordIndex,
        target: target.target,
        targetIndex: target.targetIndex,
        relation: target.relation,
      });
    }

    records.push(record as World[K][number]);
  }

  if (records.length === 0) {
    throw new BadGatewayException('Spark returned incomplete records. Resume this draft to retry the page.');
  }

  return {
    records: records as World[K],
    links,
    salvaged: records.length < expectedCount || items.length !== expectedCount,
    repairedNames,
  };
}
