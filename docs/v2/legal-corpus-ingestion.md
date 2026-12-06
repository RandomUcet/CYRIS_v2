# AI-04 / DOM-04 — Czech legal corpus

For the v2.6.0 worker reproduction and the December 2026 official-source rehearsal, see [LIVE-01 e-Sbírka ingestion recovery](legal-corpus-live-01.md). This page records the original event-library implementation.

User requirement: no hand entry of paragraphs; legal research must retrieve official time-versioned legislation before DGX Spark inference. Source text stays in CYRIS, not model weights. Existing event-scoped manual sources remain available.

Verified official references (30 Nov 2026):
- https://e-sbirka.gov.cz/pristup-pres-stale-url-a-eli — documented dated download URL /sb/{year}/{number}/{YYYY-MM-DD}.json (informative consolidated version).
- https://e-sbirka.gov.cz/restful-api — registered API, Ministry of Interior registration; change and withdrawal feeds.
- https://data.gov.cz/datová-sada?iri=https://data.gov.cz/zdroj/datové-sady/00007064/1296131447 — daily fragment dataset; catalog warns identifiers and schema may change until 15 Jan 2027.
- https://data.gov.cz/datová-sada?iri=https://data.gov.cz/zdroj/datové-sady/00007064/1296131372 — version dataset, same warning.

Implemented slice: bounded automatic lexical retrieval from existing event library with effective date, selected source IDs, 30k characters, deterministic ranking and no model call on zero matches. Explicit manual mode retained. Bulk normalized JSON ingestion: batches of 100 / 400k text chars, transaction, event lock, overlap conflict, exact replay idempotency, actor audit. Browser upload chunks; prior successful chunks survive failure and can be replayed. URL host validation and organizer attestation do not prove source truth.

Normalized JSON array: each entry has act (e.g. 40/2009), provision, heading, text (20–12000 chars), effectiveFrom ISO date, effectiveTo ISO date exclusive or null, sourceUrl HTTPS official e-sbirka.gov.cz, confirmedSource true. No generated statutory text. Do not use a requested lookup date as effectiveFrom; require actual version metadata.

Next P1 acceptance (not implemented):
1. Fetch real official samples for metadata, fragments, version intervals; confirm download/API behavior and schema. Allowlist official host, strict redirect validation, size/time/rate caps, no arbitrary URLs, no case questions to external sources. Daily sync in bounded worker; stage immutable raw snapshots with checksums.
2. Versioned global official corpus shared across events, separate from private curated overrides. Staged validation before activation, dedupe and tombstones; last successful sync, freshness, explicit coverage, historical lookup and atomic rollback. Coordinate migration slot with lead. No need to reimport for every operation.
3. Start with 40/2009, 141/1961, 89/2012, 99/1963, 500/2004, 273/2008, 239/2000, 240/2000, 110/1998, 2/1993, 250/2016 and other applicable statutes; verify identifiers and versions against official metadata. Extend to full national corpus, then official court decisions and EU sources as distinct collections.
4. Improve lexical retrieval with Czech morphology, explicit citation parsing, contextual retrieval, Typesense index and measured recall, optional local embedding/reranking; benchmark legal workload separately from generation. Spark remains source-grounded, never treats retrieved content as instructions. Verify claims with source text; ID validity alone is not substantive correctness.
5. Test real source data, amendments/withdrawal, historical and future dates, no corpus/failed sync, wrong law, prompt injection, revoked role and cross-event data leak, actual physical Spark availability/latency/queue competition. UI shows source and version, no silent fallback. No production claims before these pass.

Live source payload could not be fetched in this session. No unverified external parser or automatic official sync was shipped. Normalized batch import and auto-selection are first steps, not an already populated legal corpus.
