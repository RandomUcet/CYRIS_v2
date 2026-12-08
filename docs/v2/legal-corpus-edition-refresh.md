# Official edition discovery for legal corpus refresh

The e-Sbírka adapter can inspect a single act across an explicit calendar window before fetching statutory text. It requests consolidated edition headers, checks the response against a separate official count, and matches each version identifier to its act and effective date. It rejects foreign, duplicate, overlapping and incomplete results. The window allows up to 64 headers and 128 KiB of response data. Source date ends are inclusive and convert to exclusive dates for CYRIS.

`readOfficialEditionHeaders` retrieves existing edition metadata from a pinned, immutable PostgreSQL snapshot without reading provision text. The refresh planner compares those headers against the official window. It schedules missing editions and any predecessor whose official interval changed. It also checks the text of the target edition when its header matches, because the header response carries no statutory text checksum. If a previously known edition cannot be confirmed in the requested window, the plan asks for investigation and keeps all existing editions. The body fetch checks the edition and its dates against the discovered header before returning a candidate batch.

## Evidence from 6 December 2026

| Act and edition | Exclusive end | Normalized provisions |
| --- | --- | ---: |
| `141/1961`, edition effective 1 January 2026 | 1 November 2026 | 574 |
| `141/1961`, edition effective 1 November 2026 | 1 January 2027 | 574 |

The public source returned both headers for 31 October through 6 December in 1,039 combined raw bytes. Retrieval fetched each exact edition and the existing corpus validator accepted the combined 1,148 provisions with adjacent, non-overlapping intervals. A fixture carrying an open end for the January edition produced a planned closure using the official 1 November boundary. The edition fixture represents stale stored metadata. A separate read against the isolated 5,353-provision PostgreSQL snapshot found one missing historical edition and one current edition to verify. The active snapshot ID, date coverage and provision count stayed the same. [Official source](https://opendata.eselpoint.gov.cz/sparql)

Run the bounded discovery and validator from the repository root with the locked dependencies installed. This check reads only the official source and prints counts and dates.

```bash
node --import tsx --input-type=module - <<'JS'
import assert from 'node:assert/strict';
import { EsbirkaSparqlAdapter } from './packages/db/src/legal-corpus/esbirka-adapters.ts';
import { planOfficialEditionRefresh } from './packages/db/src/legal-corpus/edition-refresh.ts';
import { validateCorpusProvisions } from './packages/db/src/legal-corpus/staging-store.ts';

const adapter = new EsbirkaSparqlAdapter();
const window = await adapter.discoverEditionWindow({ act: '141/1961', from: '2026-10-31', through: '2026-12-06' });
assert.equal(window.editions.length, 2);
assert.equal(window.editions[0].effectiveTo, window.editions[1].effectiveFrom);
const plan = planOfficialEditionRefresh(window, []);
const provisions = [];
for (const { edition } of plan.candidates) {
  const batch = await adapter.fetchVerifiedEdition(edition);
  console.log(edition.effectiveFrom, edition.effectiveTo, batch.provisions.length);
  provisions.push(...batch.provisions);
}
const result = validateCorpusProvisions(provisions);
assert.ok(result.valid, result.errors.join('\n'));
console.log(provisions.length);
JS
```

## Integration boundary

The planning and body fetch APIs perform reads. Scheduled refresh serves the dated snapshot and repairs its search index. Edition staging pins the exact base activation and official header digest. The repository can activate a complete one-act staging plan while retaining unaffected versions, the verified day and the original snapshot as the rollback target. Full historical coverage requires all-act verification for the additional dates. [Dated first import](legal-corpus-dated-bootstrap.md) · [Durable edition staging](legal-corpus-edition-staging.md) · [Same-date activation](legal-corpus-edition-promotion.md)
