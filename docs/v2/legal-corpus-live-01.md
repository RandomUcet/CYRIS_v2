# LIVE-01 e-Sbírka ingestion recovery

## Reproduction on 6 December 2026

The v2.6.0 worker fetches each core act with a single official SPARQL query and stops the entire job at the first response that reaches its 1,500-row safety limit. With the production query, `110/1998` returned 189 raw fragments and `141/1961`, the next sorted act, returned exactly 1,500. An independent official count found 117 editions and 351,081 fragments for `141/1961`. The official counts for `89/2012` and `99/1963` were 206,105 and 386,445 fragments. An isolated PostgreSQL run through the unscoped worker path ended `PARTIAL_FAILED` after 1 of 11 acts, with 39 staged provisions and no active snapshot. That reproduces the installed failure sequence. Logs from the installed system were unavailable. [Installed audit](https://github.com/RandomUcet/CYRIS_v2/issues/202) · [Official source](https://opendata.eselpoint.gov.cz/sparql)

## Edition retrieval and import diagnostics

The public source adapter can retrieve one act for an effective calendar date or explicit edition dates. It independently counts the selected fragments before retrieving bounded pages ordered by official fragment identifier. It assembles provisions after the final page. It rejects missing, additional, foreign and repeated fragments, invalid edition metadata, and requests that exceed the row, byte or time budget. Provision dates come from the official edition, with inclusive source end dates converted to exclusive boundaries.

The admin integration panel displays the failed act, a translated failure classification, an import reference and the last attempted sync time. Timestamps use the workspace’s locale and time zone with the date displayed once. The status route validates the diagnostic fields and omits upstream response bodies, raw error messages and queries. Headless Chromium verified the diagnostic in Czech, English, German and Polish with an isolated admin login and a fixed status response based on the reproduced failure. [Baseline at 1440 px](legal-corpus-live-01-screenshots/legal-before-cs-1440.png) · [Candidate at 1440 px](legal-corpus-live-01-screenshots/legal-after-cs-1440.png) · [Baseline at 390 px](legal-corpus-live-01-screenshots/legal-before-cs-390.png) · [Candidate at 390 px](legal-corpus-live-01-screenshots/legal-after-cs-390.png)

## Live source acceptance

For `2026-12-06` the 11 core statutes returned 5,353 normalized provisions (9,247,522 bytes of serialized provision JSON). Every act returned one edition, the existing snapshot validator passed and the parser issued zero warnings. The largest response was 18,356,555 raw bytes for `89/2012`, yielding 3,110 provisions. `141/1961` yielded 574 provisions. The lookup date selected each official edition, including the 1 November 2026 edition of `141/1961`.

A separate rehearsal supplied that date to the official adapter through the worker’s testable source interface and forced a fresh job so the 39 unscoped staged records could not be reused. The worker validated and atomically activated 11 editions in a disposable local PostgreSQL database in 46.4 seconds. The worker’s existing heap sample peaked at 110.21 MiB. Exact PostgreSQL lookup of `§ 1` of `141/1961` returned the edition effective from `2026-11-01` for `2026-12-06` and zero matches for `2026-10-31`. The rehearsal used PostgreSQL fallback with Typesense disconnected. A separate exact-edition request fetched the `2026-01-01` and `2026-11-01` editions of `141/1961` with 574 provisions each, and validation confirmed the first edition’s exclusive end matched the second edition’s start.

The following read-only check contacts the public source and prints counts. Run from the repository root after installing the locked dependencies. The command accepts no credentials, opens no database connection and persists no statute text.

```bash
node --import tsx --input-type=module - <<'JS'
import assert from 'node:assert/strict';
import { EsbirkaSparqlAdapter } from './packages/db/src/legal-corpus/esbirka-adapters.ts';
import { validateCorpusProvisions } from './packages/db/src/legal-corpus/staging-store.ts';
import { CYRIS_CORE_STATUTES } from './packages/db/src/legal-corpus/types.ts';

const adapter = new EsbirkaSparqlAdapter();
const provisions = [];
for (const act of [...CYRIS_CORE_STATUTES].sort()) {
  const batch = await adapter.fetchNormalizedBatch({ acts: [act], effectiveOn: '2026-12-06' });
  assert.equal(new Set(batch.provisions.map((provision) => provision.effectiveFrom)).size, 1);
  console.log(act, batch.provisions.length, batch.rawByteLength, batch.warnings.length);
  provisions.push(...batch.provisions);
}
const validation = validateCorpusProvisions(provisions);
assert.equal(validation.valid, true, validation.errors.join('\n'));
console.log(provisions.length, Buffer.byteLength(JSON.stringify(provisions)), validation.normalizedSha256);
JS
```

## Remaining acceptance

Automatic bootstrap and refresh still request the whole history for each act. The next implementation slice needs persisted date coverage, restart-safe staging at the edition level, bounded snapshot promotion sized for historical data, and an amendment refresh that retains previously verified editions. The installed system needs a sanitized retry record and confirmation that the selected snapshot can serve normal legal research. Historical coverage, automatic activation, Typesense and production recovery remain to be verified.
