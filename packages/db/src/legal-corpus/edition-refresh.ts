export const MAX_OFFICIAL_EDITION_HEADERS = 64;

export interface OfficialEditionHeader {
  readonly act: string;
  readonly versionUri: string;
  readonly effectiveFrom: string;
  /** Exclusive end, derived from the official inclusive e-Sbírka end date. */
  readonly effectiveTo: string | null;
}

export interface OfficialEditionWindow {
  readonly act: string;
  readonly from: string;
  readonly through: string;
  readonly editions: readonly OfficialEditionHeader[];
  readonly fetchedAt: string;
  readonly rawSha256: string;
  readonly rawByteLength: number;
}

export interface OfficialEditionCandidate {
  readonly edition: OfficialEditionHeader;
  readonly reason: 'MISSING_EDITION' | 'INTERVAL_CHANGED' | 'CHECK_CONTENT';
}

export interface OfficialEditionRefreshPlan {
  readonly status: 'READY' | 'NO_VERIFIED_EDITION' | 'KNOWN_EDITION_UNCONFIRMED';
  readonly candidates: readonly OfficialEditionCandidate[];
  readonly unconfirmedEditionUris: readonly string[];
}

/** Plan only. Until a candidate is fetched and verified, existing snapshot rows remain authoritative. */
export function planOfficialEditionRefresh(
  window: OfficialEditionWindow,
  known: readonly OfficialEditionHeader[],
): OfficialEditionRefreshPlan {
  const knownByUri = new Map(known.map(edition => [edition.versionUri, edition]));
  if (knownByUri.size !== known.length || known.some(edition => edition.act !== window.act)) {
    throw new Error('Stored edition metadata must describe distinct editions of the requested act');
  }

  const officialUris = new Set(window.editions.map(edition => edition.versionUri));
  const unconfirmedEditionUris = known.filter(edition =>
    edition.effectiveFrom <= window.through &&
    (edition.effectiveTo === null || edition.effectiveTo > window.from) &&
    !officialUris.has(edition.versionUri),
  ).map(edition => edition.versionUri).sort();
  if (unconfirmedEditionUris.length) {
    // An edition missing from this result is not proof of withdrawal or repeal.
    return { status: 'KNOWN_EDITION_UNCONFIRMED', candidates: [], unconfirmedEditionUris };
  }

  const target = window.editions.find(edition =>
    edition.effectiveFrom <= window.through && (edition.effectiveTo === null || edition.effectiveTo > window.through),
  );
  if (!target) return { status: 'NO_VERIFIED_EDITION', candidates: [], unconfirmedEditionUris: [] };

  const candidates: OfficialEditionCandidate[] = [];
  for (const edition of window.editions) {
    const stored = knownByUri.get(edition.versionUri);
    if (!stored) candidates.push({ edition, reason: 'MISSING_EDITION' });
    else if (stored.effectiveFrom !== edition.effectiveFrom || stored.effectiveTo !== edition.effectiveTo) {
      candidates.push({ edition, reason: 'INTERVAL_CHANGED' });
    } else if (edition.versionUri === target.versionUri) {
      // The public edition headers do not expose a checksum of the statutory text.
      candidates.push({ edition, reason: 'CHECK_CONTENT' });
    }
  }
  return { status: 'READY', candidates, unconfirmedEditionUris: [] };
}
