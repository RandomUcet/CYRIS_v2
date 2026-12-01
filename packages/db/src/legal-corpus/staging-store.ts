import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  CYRIS_CORE_STATUTES,
  NormalizedLegalProvisionSchema,
  type CorpusHealthReport,
  type CorpusSyncCheckpoint,
  type LegalCollectionKind,
  type LegalCorpusSourceProvider,
  type LegalSourceChannel,
  type NormalizedLegalProvision,
  type StagedSnapshotManifest,
} from './types.js';

export interface SnapshotValidationResult {
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly normalizedSha256: string;
}

export interface StageAndPromoteResult {
  readonly status: 'PROMOTED' | 'UNCHANGED' | 'REJECTED';
  readonly snapshotId: string | null;
  readonly previousSnapshotId: string | null;
  readonly manifest: StagedSnapshotManifest | null;
  readonly validationErrors: readonly string[];
}

interface ActivePointerFile {
  readonly activeSnapshotId: string;
  readonly history: readonly string[];
  readonly updatedAt: string;
}

/** Exact canonical serialization shared by the batch and bounded database verifier. */
export function canonicalProvisionRecord(p:NormalizedLegalProvision){
  return {
    id:p.id,collection:p.collection,act:p.act,provision:p.provision,heading:p.heading,
    effectiveFrom:p.effectiveFrom,effectiveTo:p.effectiveTo,sourceUrl:p.sourceUrl,
    repealed:p.repealed,repealDate:p.repealDate,sha256:p.sha256,
  };
}

function canonicalProvisionDigest(provisions:readonly NormalizedLegalProvision[]):string {
  const canonical=[...provisions].sort((a,b)=>a.id.localeCompare(b.id)).map(canonicalProvisionRecord);
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

/**
 * Validates normalized corpus records fail-closed BEFORE activation:
 * - Strict Zod validation on every provision
 * - Exact SHA-256 text integrity check on every provision
 * - Duplicate ID detection
 * - Non-overlapping effective intervals per (collection, act, provision)
 */
export function validateCorpusProvisions(
  provisions: readonly NormalizedLegalProvision[],
): SnapshotValidationResult {
  const errors: string[] = [];

  if (provisions.length === 0) {
    errors.push('Corpus snapshot is empty; refusing activation fail-closed');
    return {
      valid: false,
      errors,
      normalizedSha256: canonicalProvisionDigest([]),
    };
  }

  const seenIds = new Set<string>();
  const intervalsByKey = new Map<
    string,
    Array<{ readonly effectiveFrom: string; readonly effectiveTo: string | null }>
  >();

  const validProvisions: NormalizedLegalProvision[] = [];

  for (let i = 0; i < provisions.length; i++) {
    const raw = provisions[i]!;
    const parsed = NormalizedLegalProvisionSchema.safeParse(raw);
    if (!parsed.success) {
      errors.push(`Provision[${i}] schema invalid: ${parsed.error.message}`);
      continue;
    }

    const item = parsed.data;
    validProvisions.push(item);
    if (seenIds.has(item.id)) {
      errors.push(`Duplicate provision id detected: ${item.id} (${item.act} ${item.provision})`);
    }
    seenIds.add(item.id);

    const recomputedHash = createHash('sha256').update(item.text).digest('hex');
    if (recomputedHash !== item.sha256) {
      errors.push(
        `SHA-256 integrity mismatch for ${item.act} ${item.provision} (${item.effectiveFrom}): expected ${item.sha256}, computed ${recomputedHash}`,
      );
    }

    const key = `${item.collection}|${item.act}|${item.provision}`;
    const list = intervalsByKey.get(key) ?? [];
    list.push({
      effectiveFrom: item.effectiveFrom,
      effectiveTo: item.effectiveTo,
    });
    intervalsByKey.set(key, list);
  }

  // Verify non-overlapping half-open intervals [effectiveFrom, effectiveTo)
  for (const [key, intervals] of intervalsByKey) {
    const sorted = [...intervals].sort((a, b) =>
      a.effectiveFrom.localeCompare(b.effectiveFrom),
    );
    for (let i = 0; i < sorted.length - 1; i++) {
      const curr = sorted[i]!;
      const next = sorted[i + 1]!;
      if (curr.effectiveTo === null || curr.effectiveTo > next.effectiveFrom) {
        errors.push(
          `Overlapping effective intervals for ${key}: [${curr.effectiveFrom}, ${curr.effectiveTo ?? '∞'}) overlaps [${next.effectiveFrom}, ${next.effectiveTo ?? '∞'})`,
        );
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    normalizedSha256: canonicalProvisionDigest(validProvisions),
  };
}

async function atomicWriteJson(filePath: string, data: unknown): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  await rename(tmpPath, filePath);
}

async function readJsonSafe<T>(filePath: string): Promise<T | null> {
  try {
    const content = await readFile(filePath, 'utf8');
    return JSON.parse(content) as T;
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return null;
    throw err;
  }
}

/**
 * Immutable, checksum-verified staging store for the central versioned legal corpus.
 * Supports repeatable idempotent staging, fail-closed validation, atomic activation,
 * instant atomic rollback, freshness/coverage inspection, and crash-resumable sync checkpoints.
 */
export class LegalCorpusStagingStore {
  constructor(private readonly rootDir: string) {}

  private snapshotDir(snapshotId: string): string {
    return path.join(this.rootDir, 'snapshots', snapshotId);
  }

  private pointerPath(): string {
    return path.join(this.rootDir, 'active-pointer.json');
  }

  private checkpointPath(jobId: string): string {
    const safeId = jobId.replace(/[^a-zA-Z0-9_-]/g, '_');
    return path.join(this.rootDir, 'checkpoints', `${safeId}.json`);
  }

  async getActiveManifest(): Promise<StagedSnapshotManifest | null> {
    const pointer = await readJsonSafe<ActivePointerFile>(this.pointerPath());
    if (!pointer?.activeSnapshotId) return null;
    return readJsonSafe<StagedSnapshotManifest>(
      path.join(this.snapshotDir(pointer.activeSnapshotId), 'manifest.json'),
    );
  }

  async getActiveProvisions(): Promise<readonly NormalizedLegalProvision[]> {
    const pointer = await readJsonSafe<ActivePointerFile>(this.pointerPath());
    if (!pointer?.activeSnapshotId) return [];
    const data = await readJsonSafe<NormalizedLegalProvision[]>(
      path.join(this.snapshotDir(pointer.activeSnapshotId), 'normalized.json'),
    );
    return data ?? [];
  }

  /**
   * Stages raw + normalized corpus payloads with SHA-256 checksums, validates fail-closed,
   * detects idempotent re-imports (returning UNCHANGED when normalized digest matches active),
   * and atomically switches the active pointer on success.
   */
  async stageValidateAndPromote(input: {
    readonly collection: LegalCollectionKind;
    readonly channel: LegalSourceChannel;
    readonly sourceEndpoint: string;
    readonly rawSha256: string;
    readonly provisions: readonly NormalizedLegalProvision[];
    readonly warnings?: readonly string[];
  }): Promise<StageAndPromoteResult> {
    const validation = validateCorpusProvisions(input.provisions);
    const collectionErrors = input.provisions
      .filter((p) => p && p.collection !== input.collection)
      .map(
        (p) =>
          `Provision ${p.act} ${p.provision} has collection "${p.collection}" != snapshot collection "${input.collection}"`,
      );
    const allValidationErrors = [...validation.errors, ...collectionErrors];
    const isValid = validation.valid && collectionErrors.length === 0;
    const createdAt = new Date().toISOString();
    const snapshotId = `snap_${createdAt.replace(/[:.]/g, '-')}_${validation.normalizedSha256.slice(0, 10)}`;

    const currentPointer = await readJsonSafe<ActivePointerFile>(this.pointerPath());
    const currentManifest = currentPointer?.activeSnapshotId
      ? await readJsonSafe<StagedSnapshotManifest>(
          path.join(this.snapshotDir(currentPointer.activeSnapshotId), 'manifest.json'),
        )
      : null;

    if (!isValid) {
      const rejectedManifest: StagedSnapshotManifest = {
        schemaVersion: 1,
        snapshotId,
        createdAt,
        collection: input.collection,
        channel: input.channel,
        sourceEndpoint: input.sourceEndpoint,
        rawSha256: input.rawSha256,
        normalizedSha256: validation.normalizedSha256,
        provisionCount: input.provisions.length,
        acts: [...new Set(input.provisions.map((p) => p?.act).filter((a): a is string => typeof a === 'string'))].sort(),
        earliestEffectiveFrom: null,
        latestEffectiveFrom: null,
        status: 'REJECTED',
        warnings: [...(input.warnings ?? []), ...allValidationErrors],
      };
      await atomicWriteJson(
        path.join(this.snapshotDir(snapshotId), 'manifest.json'),
        rejectedManifest,
      );
      return {
        status: 'REJECTED',
        snapshotId,
        previousSnapshotId: currentPointer?.activeSnapshotId ?? null,
        manifest: rejectedManifest,
        validationErrors: allValidationErrors,
      };
    }

    // Repeatable idempotent import: if normalized content matches currently active snapshot, no-op!
    if (
      currentManifest &&
      currentManifest.status === 'ACTIVE' &&
      currentManifest.normalizedSha256 === validation.normalizedSha256
    ) {
      return {
        status: 'UNCHANGED',
        snapshotId: currentManifest.snapshotId,
        previousSnapshotId: currentManifest.snapshotId,
        manifest: currentManifest,
        validationErrors: [],
      };
    }

    const dates = input.provisions.map((p) => p.effectiveFrom).sort();
    const acts = [...new Set(input.provisions.map((p) => p.act))].sort();
    const manifest: StagedSnapshotManifest = {
      schemaVersion: 1,
      snapshotId,
      createdAt,
      collection: input.collection,
      channel: input.channel,
      sourceEndpoint: input.sourceEndpoint,
      rawSha256: input.rawSha256,
      normalizedSha256: validation.normalizedSha256,
      provisionCount: input.provisions.length,
      acts,
      earliestEffectiveFrom: dates[0] ?? null,
      latestEffectiveFrom: dates[dates.length - 1] ?? null,
      status: 'ACTIVE',
      warnings: [...(input.warnings ?? [])],
    };

    const dir = this.snapshotDir(snapshotId);
    await atomicWriteJson(path.join(dir, 'normalized.json'), input.provisions);
    await atomicWriteJson(path.join(dir, 'manifest.json'), manifest);

    const history = [
      ...(currentPointer?.history ?? []),
      ...(currentPointer?.activeSnapshotId ? [currentPointer.activeSnapshotId] : []),
    ].slice(-10);

    await atomicWriteJson(this.pointerPath(), {
      activeSnapshotId: snapshotId,
      history,
      updatedAt: createdAt,
    } satisfies ActivePointerFile);

    return {
      status: 'PROMOTED',
      snapshotId,
      previousSnapshotId: currentPointer?.activeSnapshotId ?? null,
      manifest,
      validationErrors: [],
    };
  }

  /**
   * Atomically rolls back the active corpus pointer to the previous validated snapshot
   * if an upstream data quality defect is discovered post-promotion.
   */
  async rollbackToPrevious(): Promise<{
    readonly rolledBackFrom: string;
    readonly activeSnapshotId: string;
  }> {
    const pointer = await readJsonSafe<ActivePointerFile>(this.pointerPath());
    if (!pointer || pointer.history.length === 0) {
      throw new Error('No previous snapshot available for rollback');
    }

    const previousSnapshotId = pointer.history[pointer.history.length - 1]!;
    const prevManifest = await readJsonSafe<StagedSnapshotManifest>(
      path.join(this.snapshotDir(previousSnapshotId), 'manifest.json'),
    );
    const prevProvisions = await readJsonSafe<NormalizedLegalProvision[]>(
      path.join(this.snapshotDir(previousSnapshotId), 'normalized.json'),
    );
    if (!prevManifest || !prevProvisions) {
      throw new Error(`Rollback target snapshot ${previousSnapshotId} is missing data or manifest`);
    }
    const check = validateCorpusProvisions(prevProvisions);
    if (!check.valid || check.normalizedSha256 !== prevManifest.normalizedSha256) {
      throw new Error(
        `Rollback target snapshot ${previousSnapshotId} failed integrity verification: ${check.errors.join('; ') || 'manifest digest mismatch'}`,
      );
    }

    const rolledBackFrom = pointer.activeSnapshotId;
    const oldManifest = await readJsonSafe<StagedSnapshotManifest>(
      path.join(this.snapshotDir(rolledBackFrom), 'manifest.json'),
    );
    if (oldManifest) {
      await atomicWriteJson(
        path.join(this.snapshotDir(rolledBackFrom), 'manifest.json'),
        { ...oldManifest, status: 'ROLLED_BACK' } satisfies StagedSnapshotManifest,
      );
    }

    await atomicWriteJson(this.pointerPath(), {
      activeSnapshotId: previousSnapshotId,
      history: pointer.history.slice(0, -1),
      updatedAt: new Date().toISOString(),
    } satisfies ActivePointerFile);

    return { rolledBackFrom, activeSnapshotId: previousSnapshotId };
  }

  /**
   * Inspects active corpus freshness, SHA-256 integrity, and core Czech statute coverage.
   */
  async inspectHealth(options?: {
    readonly maxAgeHours?: number;
    readonly requiredStatutes?: readonly string[];
    readonly now?: Date;
  }): Promise<CorpusHealthReport> {
    const maxAgeHours = options?.maxAgeHours ?? 72;
    const requiredStatutes = options?.requiredStatutes ?? CYRIS_CORE_STATUTES;
    const now = options?.now ?? new Date();
    const issues: string[] = [];

    const manifest = await this.getActiveManifest();
    if (!manifest) {
      return {
        healthy: false,
        activeSnapshotId: null,
        activeSnapshotCreatedAt: null,
        ageHours: null,
        stale: true,
        provisionCount: 0,
        coveredActs: [],
        missingCoreStatutes: [...requiredStatutes],
        integrityVerified: false,
        issues: ['No active legal corpus snapshot has been promoted yet'],
      };
    }

    const provisions = await this.getActiveProvisions();
    const validation = validateCorpusProvisions(provisions);
    const digestMatchesManifest =
      validation.normalizedSha256 === manifest.normalizedSha256;
    const integrityVerified = validation.valid && digestMatchesManifest;

    if (!validation.valid) {
      issues.push(...validation.errors);
    }
    if (!digestMatchesManifest) {
      issues.push(
        `Active snapshot digest drift: manifest=${manifest.normalizedSha256}, actual=${validation.normalizedSha256}`,
      );
    }

    const ageHours =
      Math.max(0, now.getTime() - new Date(manifest.createdAt).getTime()) /
      3_600_000;
    const stale = ageHours > maxAgeHours;
    if (stale) {
      issues.push(
        `Active legal corpus is stale (${ageHours.toFixed(1)}h old > max ${maxAgeHours}h)`,
      );
    }

    const coveredSet = new Set(provisions.map((p) => p.act));
    const missingCoreStatutes = requiredStatutes.filter(
      (act) => !coveredSet.has(act),
    );
    if (missingCoreStatutes.length > 0) {
      issues.push(
        `Missing core CYRIS statutes: ${missingCoreStatutes.join(', ')}`,
      );
    }

    return {
      healthy: integrityVerified && !stale && missingCoreStatutes.length === 0,
      activeSnapshotId: manifest.snapshotId,
      activeSnapshotCreatedAt: manifest.createdAt,
      ageHours: Number(ageHours.toFixed(2)),
      stale,
      provisionCount: provisions.length,
      coveredActs: [...coveredSet].sort(),
      missingCoreStatutes,
      integrityVerified,
      issues,
    };
  }

  /**
   * Crash-resumable, bounded multi-act synchronization runner.
   * Persists per-act progress into a checkpoint file so interrupted sync jobs resume
   * cleanly without redoing already-fetched statutes and only promote once complete.
   */
  async runResumableSync(input: {
    readonly jobId: string;
    readonly provider: LegalCorpusSourceProvider;
    readonly acts: readonly string[];
    readonly versionDates?: readonly string[];
  }): Promise<{
    readonly checkpoint: CorpusSyncCheckpoint;
    readonly promotion: StageAndPromoteResult | null;
  }> {
    const ckPath = this.checkpointPath(input.jobId);
    const stagedDataPath = `${ckPath}.provisions.json`;

    const existing = await readJsonSafe<CorpusSyncCheckpoint>(ckPath);
    if (
      existing &&
      (existing.channel !== input.provider.channel ||
        JSON.stringify([...existing.requestedActs].sort()) !==
          JSON.stringify([...input.acts].sort()))
    ) {
      throw new Error(
        `Sync checkpoint "${input.jobId}" mismatch: existing channel/acts do not match resume request`,
      );
    }
    const completed = new Set<string>(existing?.completedActs ?? []);
    const failedActs: Record<string, string> = { ...(existing?.failedActs ?? {}) };
    const collected: NormalizedLegalProvision[] =
      (await readJsonSafe<NormalizedLegalProvision[]>(stagedDataPath)) ?? [];
    const warnings: string[] = [];
    const rawHashes: string[] = [];

    const startedAt = existing?.startedAt ?? new Date().toISOString();

    for (const act of input.acts) {
      if (completed.has(act)) continue;

      try {
        const batch = await input.provider.fetchNormalizedBatch({
          acts: [act],
          versionDates: input.versionDates,
        });
        rawHashes.push(batch.rawSha256);
        warnings.push(...batch.warnings);

        // Replace any stale partial entries for this act before appending
        for (let i = collected.length - 1; i >= 0; i--) {
          if (collected[i]!.act === act) collected.splice(i, 1);
        }
        collected.push(...batch.provisions);
        completed.add(act);
        delete failedActs[act];

        await atomicWriteJson(stagedDataPath, collected);
        await atomicWriteJson(ckPath, {
          jobId: input.jobId,
          channel: input.provider.channel,
          startedAt,
          updatedAt: new Date().toISOString(),
          requestedActs: [...input.acts],
          completedActs: [...completed],
          failedActs,
          stagedProvisionsCount: collected.length,
          status: 'IN_PROGRESS',
        } satisfies CorpusSyncCheckpoint);
      } catch (err) {
        failedActs[act] = err instanceof Error ? err.message : String(err);
        const failedCheckpoint: CorpusSyncCheckpoint = {
          jobId: input.jobId,
          channel: input.provider.channel,
          startedAt,
          updatedAt: new Date().toISOString(),
          requestedActs: [...input.acts],
          completedActs: [...completed],
          failedActs,
          stagedProvisionsCount: collected.length,
          status: 'FAILED',
        };
        await atomicWriteJson(ckPath, failedCheckpoint);
        return { checkpoint: failedCheckpoint, promotion: null };
      }
    }

    const combinedRawSha = createHash('sha256')
      .update(rawHashes.sort().join('|') || 'resumed')
      .digest('hex');

    const promotion = await this.stageValidateAndPromote({
      collection: input.provider.collection,
      channel: input.provider.channel,
      sourceEndpoint: input.provider.allowedHosts[0]
        ? `https://${input.provider.allowedHosts[0]}`
        : 'offline',
      rawSha256: combinedRawSha,
      provisions: collected,
      warnings,
    });

    const finalCheckpoint: CorpusSyncCheckpoint = {
      jobId: input.jobId,
      channel: input.provider.channel,
      startedAt,
      updatedAt: new Date().toISOString(),
      requestedActs: [...input.acts],
      completedActs: [...completed],
      failedActs,
      stagedProvisionsCount: collected.length,
      status: promotion.status === 'REJECTED' ? 'FAILED' : 'COMPLETED',
    };
    await atomicWriteJson(ckPath, finalCheckpoint);

    return { checkpoint: finalCheckpoint, promotion };
  }
}
