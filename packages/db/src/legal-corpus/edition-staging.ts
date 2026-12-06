import type { OfficialEditionCandidate, OfficialEditionHeader } from './edition-refresh.js';
import { DEFAULT_MAX_RESPONSE_BYTES } from './official-http.js';
import { validateCorpusProvisions } from './staging-store.js';
import type { NormalizedLegalProvision, RawFetchedCorpusBatch } from './types.js';

export const MAX_STAGED_EDITIONS_PER_PLAN = 4;
export const MAX_STAGED_EDITION_BYTES = 12 * 1024 * 1024;
export const MAX_STAGED_PLAN_BYTES = 32 * 1024 * 1024;
const MAX_STAGED_EDITION_PROVISIONS = 10_000;
const SHA256 = /^[a-f0-9]{64}$/;

export interface EditionStagingKey extends OfficialEditionHeader {
  readonly reason: OfficialEditionCandidate['reason'];
  readonly rawSha256: string | null;
  readonly normalizedSha256: string | null;
  readonly provisionCount: number | null;
  readonly verifiedAt: string | null;
}

export interface EditionStagingCheckpoint {
  readonly id: string;
  readonly baseSnapshotId: string;
  readonly baseActivationId: string;
  readonly act: string;
  readonly from: string;
  readonly through: string;
  readonly headerSha256: string;
  readonly editions: readonly EditionStagingKey[];
  readonly complete: boolean;
  readonly baseIsActive: boolean;
}

export function validateStagedEditionBody(batch: RawFetchedCorpusBatch) {
  const { channel, collection, rawSha256, rawByteLength, warnings } = batch;
  if (channel !== 'ESBIRKA_SPARQL' || collection !== 'CZ_STATUTE' || !SHA256.test(rawSha256) ||
      !Number.isSafeInteger(rawByteLength) || rawByteLength < 1 || rawByteLength > DEFAULT_MAX_RESPONSE_BYTES || warnings.length > 0) {
    throw new Error('Edition staging requires a complete official e-Sbírka batch without parser warnings');
  }
  if (batch.provisions.length < 1 || batch.provisions.length > MAX_STAGED_EDITION_PROVISIONS) {
    throw new Error('Edition provision count is outside the staging limit');
  }

  let payloadBytes = 2 + batch.provisions.length - 1;
  const provisions: NormalizedLegalProvision[] = [];
  for (const provision of batch.provisions) {
    const encoded = JSON.stringify(provision);
    payloadBytes += Buffer.byteLength(encoded);
    if (payloadBytes > MAX_STAGED_EDITION_BYTES) throw new Error('Edition exceeds the staging byte limit');
    provisions.push(JSON.parse(encoded) as NormalizedLegalProvision);
  }
  const validation = validateCorpusProvisions(provisions);
  if (!validation.valid) throw new Error('Edition provisions failed corpus validation');

  const edition = provisions[0]!;
  const { act, versionUri, effectiveFrom, effectiveTo } = edition;
  if (provisions.some(provision => provision.collection !== collection || provision.sourceChannel !== channel ||
      provision.versionType !== 'KONSOL' || provision.act !== act || provision.versionUri !== versionUri ||
      provision.effectiveFrom !== effectiveFrom || provision.effectiveTo !== effectiveTo)) {
    throw new Error('A staged batch must describe one official edition with one effective interval');
  }
  return { act, versionUri, effectiveFrom, effectiveTo, rawSha256, normalizedSha256: validation.normalizedSha256, payloadBytes, provisions };
}
