# CYRIS AG-AI04 Phase 2 — Persistent Legal Corpus & Automatic Synchronization

**Status:** Implemented, verified in isolated PostgreSQL + Typesense 27.1 environment, independently security-reviewed (**APPROVE**).  
**Stacked Branch:** `antigravity/26-ai04-persistent-corpus` (parent PR #127 `antigravity/26-ai04-legal-corpus` @ `0cdb9d660f35a22f3b700e2ef8905e505b841c20`, base `main` `a18c4af6f7ed2e2251118ba7066b261e6ef46df4`).  
**Reserved Migration Applied:** `0046_global_legal_corpus.sql` (verified highest existing migration across `main` and all active `2.6` branches is `0044_operational_lookup_indexes.sql`; slot `0045` left unclaimed for parallel domain work).  
**Physical DGX Spark Hardware Acceptance:** **OPEN / NOT VERIFIED** (no physical DGX Spark inference/embedding node was reachable in this isolated engineering environment; this PR delivers the persistent database, streaming ingestion, worker automation, Typesense indexing + PostgreSQL fallback, and PR #119 integration contract — NOT production cutover).

---

## 1. Architecture & Persistence Overview

### 1.1 Separation Between Global Official Law and Exercise-Private Material
- **Global Shared Official Corpus (`legal_corpus_*` tables in PostgreSQL):** Single shared versioned repository across the entire CYRIS instance (`CZ_STATUTE`, plus isolated collections `CZ_JUDIKATURA` and `EUR_LEX`). **Zero rows are ever copied per operation/exercise.**
- **Exercise-Private Material (`legal_library`, existing migration `0034` / PR #119):** Strictly isolated for organizer-curated excerpts or fictional exercise decrees.
- **Explicit Integration Bridge (`apps/api/src/modules/legal-corpus/pr119-bridge-contract.ts`):** `resolveCombinedLegalSourcesForOperation()` resolves event-private excerpts (`origin: 'EXERCISE_CURATED_OVERRIDE'`, checked against `decisionDate`) together with shared official global provisions (`origin: 'OFFICIAL_GLOBAL_CORPUS'`) within PR #119's exact Spark budget (max 5 sources, max 30,000 chars), without touching PR #119's `court/legal-library.service.ts`.

### 1.2 PostgreSQL Schema & Constraints (`0046_global_legal_corpus.sql`)
1. `legal_corpus_snapshots` — Immutable versioned snapshots with partial unique index `legal_corpus_one_active_per_collection_idx` (`WHERE status = 'ACTIVE'`), `parent_snapshot_id` rollback lineage, `raw_sha256` / `normalized_sha256`, and `CHECK (status NOT IN ('VALIDATED', 'ACTIVE') OR provision_count > 0)`.
2. `legal_corpus_provisions` — Versioned provisions (`PRIMARY KEY (snapshot_id, id)`, `UNIQUE (snapshot_id, collection, act, provision, effective_from)`), `CHECK (length(text) BETWEEN 20 AND 12000)`, `CHECK (effective_to IS NULL OR effective_to > effective_from)`, B-tree effective-date & act/provision indexes, and immutable GIN index `legal_corpus_provisions_fts_idx`.
3. `legal_corpus_sync_jobs` — Persistent resumable synchronization checkpoints (`requested_acts_json`, `completed_acts_json`, `failed_acts_json`, `cursor_json`, progress counts, target snapshot).
4. `legal_corpus_staged_batches` — Persistent bounded staging chunks (`bigint raw_byte_length`, `UNIQUE (job_id, act, batch_index)`) allowing crash-resumable imports without holding multi-GB exports in memory.
5. `legal_corpus_sync_state` — Per-collection operational control, PostgreSQL server-clock (`now()`) distributed lease lock preventing duplicate concurrent workers, pause/resume flags, upstream source diagnostics, and Typesense index synchronization state.

---

## 2. Streaming Multi-GB Ingestion, Worker Automation & Search Fallback

1. **True Streaming Bounded Open Data Parser (`packages/db/src/legal-corpus/streaming-json.ts`):**
   - Uses `Readable` + `createGunzip` + `StringDecoder('utf8')` with trailing `.end()` flush (safe across 1-byte chunk boundaries for multi-byte Czech diacritics `ž/č/ř/š/ě/§`).
   - Enforces backpressure via `for await`, streaming SHA-256 over full raw input, buffered 2-byte gzip magic check, decompression-ratio bomb guard (gated on `>= 1 MiB` decompressed to catch `< 64 KiB` gzip bombs), UTF-8 element byte caps, `skipItems` cursor resume, and `AbortSignal` graceful shutdown.
   - `streamEsbirkaOpenDataActCatalog()` streams official MV ČR `002PravniAkt.json.gz` (46,116 acts) for incremental full-corpus expansion beyond the 11 core Czech statutes.
2. **Automatic Worker Synchronization (`apps/worker/src/legal-corpus/legal-corpus-sync.service.ts`):**
   - Registered minimally in `apps/worker/src/worker.module.ts` and `apps/worker/src/worker.service.ts` (disabled automatically when `NODE_ENV === 'test'` or `CYRIS_LEGAL_CORPUS_AUTO_SYNC=false`).
   - Uses `DrainableWork` across all mutating entrypoints (`tick`, `runSync`, `runCatalogExpansionWave`, `rollback`), PostgreSQL server-clock distributed lease with per-act renewal + pre-promotion fencing (`LEASE_LOST`), `FOR UPDATE` serialized promotion/rollback transactions, inter-act pacing delay, and graceful `stop()` draining.
   - Two-stage lifecycle: automatic `CORE_BOOTSTRAP` (11 core Czech statutes) → incremental `FULL_CORPUS` expansion waves preserving all previously covered acts.
   - Zero outbound user/case data: only canonical Czech statute numbers (`N/YYYY`) or static official dataset paths are transmitted to allowlisted `opendata.eselpoint.gov.cz`.
3. **Zero-Downtime Typesense 27.1 Sync & Automatic PostgreSQL Fallback (`packages/db/src/legal-corpus/typesense-sync.ts`):**
   - Verified against real Typesense `27.1` (`token_separators: ['/', '-', '.']`, `repeal_date_int` preserving historically effective repealed laws).
   - Inspects per-document `import()` results fail-closed, flips PostgreSQL `search_index_status = 'READY'` + `search_index_synced_snapshot_id` **before** deleting obsolete snapshot documents, and repairs `DEGRADED`/`UNAVAILABLE` indexes automatically on subsequent worker ticks.
   - `HybridLegalCorpusSearchService.search()` uses lightweight read-only `getSearchReadiness()` on the hot path, re-reads authoritative verified text + SHA-256 from PostgreSQL by PK on Typesense hits, and seamlessly falls back to PostgreSQL GIN full-text search whenever Typesense is unavailable or degraded.
4. **Admin UI Diagnostics Model (`PostgresLegalCorpusRepository.getDiagnostics()`):**
   - Exposes `syncStatus`, `paused`/`pauseReason`, `lease`, `lastSuccessAt`/`lastAttemptAt`/`lastError`, `activeSnapshot` (ID, SHA-256s, age, staleness), `counts` (acts, provisions, versions, repealed), `importProgress` (job ID, mode, percent, staged count, failed acts), `coverage` (core + full catalog %), `sourceStatuses`, `searchIndex` status, and real `pg_total_relation_size` `storageBytes`.

---

## 3. Actual Empirical Measurements vs. Full-Corpus Extrapolations

> **Strict Separation:** Subsection 3.1 contains **actual measured values** observed on macOS Apple Silicon (Node `v22.23.5`, local Docker PostgreSQL 16 + Typesense `27.1`, isolated DB `cyris_w3_ai04_p2`). Subsection 3.2 contains **order-of-magnitude engineering estimates** for the full Czech legal corpus — NOT measured production capacity.

### 3.1 Actual Measured Results (2026-12-01)

1. **Live Official MV ČR `002PravniAkt.json.gz` Catalog Streaming (`streamEsbirkaOpenDataActCatalog`):**
   - Compressed file size: `5,496,611 bytes` (`5.24 MiB`), decompressed UTF-8 JSON: `76,150,761 bytes` (`72.62 MiB`).
   - Live download time: `1,560.3 ms`; streaming parse time: **`1,274 ms`** (`~57 MiB/s`, 93 batches × 500 items).
   - Parsed items: `46,116` total official entries (`39,705` canonical `Sb.` acts).
   - Peak heap during streaming: `118.82 MiB` (process RSS `231.86 MiB`).
2. **2,500-Provision Multi-Statute Corpus (28 acts, Real PostgreSQL + Real Typesense 27.1):**
   - PostgreSQL validation + batched insert (200 rows/batch) + atomic promotion: **`701.2 ms`** (process heap `51.66 MiB`, RSS `142.01 MiB`).
   - Real PostgreSQL disk footprint (`pg_total_relation_size` including B-tree + GIN indexes): **`17.65 MB`** (`17,645,568 bytes`: provisions+indexes `17.45 MB`, staging `131 KB`, snapshots `65 KB`).
   - Real Typesense `27.1` indexing (2,500 docs in 10 batches of 250): **`523 ms`**.
   - Real Typesense `27.1` hybrid search + PostgreSQL PK authoritative read (100 Czech queries): **p50 `11.22 ms`**, **p95 `17.35 ms`**, **max `27.99 ms`**.
   - Real PostgreSQL GIN fallback search (100 Czech queries, single combined `to_tsquery` probe): **p50 `24.53 ms`**, **p95 `211.08 ms`**, **max `225.10 ms`** (improved from pre-optimization `p95 = 1,153 ms`).

### 3.2 Extrapolated Estimates (NOT Measured — Planning Order of Magnitude Only)
- **Active Czech core + common exercise statutes (~150 acts, ~25,000–40,000 provisions across active + recent historical versions):** estimated PostgreSQL footprint ~`180–300 MB` (with GIN + B-tree indexes), Typesense index ~`5–10 s` total batched upsert.
- **Complete historical MV ČR Open Data archive (`003PravniAktZneniFragment.json.gz` 1.2 GB + `004PravniAktFragment.json.gz` 509 MB, ~46k acts / hundreds of thousands of historical versions):** estimated PostgreSQL footprint ~`6–12 GB` across full historical snapshots; MUST be ingested via scheduled streaming Open Data dump mirror rather than live per-act SPARQL queries, and snapshot retention policy should prune superseded non-parent snapshots beyond 2–3 generations.

---

## 4. Verified Acceptance Scenarios & Remaining Open Items

| Acceptance Scenario | Verification Status | Test Location |
| :--- | :--- | :--- |
| Automated core bootstrap import + idempotent replay | **PASS** (real PG) | `legal-corpus.postgres.integration.test.ts`, `legal-corpus-sync.integration.test.ts` |
| Mid-import crash & worker restart checkpoint resume | **PASS** (real PG) | `legal-corpus-sync.integration.test.ts` |
| Duplicate concurrent worker protection (distributed PG lease) | **PASS** (real PG) | `legal-corpus-sync.integration.test.ts` |
| Amendments, historical decision dates & repealed acts | **PASS** (real PG) | `legal-corpus.postgres.integration.test.ts` |
| Official e-Sbírka outage preserves active verified snapshot | **PASS** (real PG) | `legal-corpus-sync.integration.test.ts` |
| Corrupted source (SHA-256 tamper / gzip bomb / UTF-8 split) rejected | **PASS** (real PG) | `legal-corpus.postgres.integration.test.ts` |
| Atomic rollback + Typesense re-sync | **PASS** (real PG) | `legal-corpus.postgres.integration.test.ts` |
| Typesense outage & per-doc import failure → PG fallback | **PASS** (real PG + live TS 27.1 bench) | `legal-corpus.postgres.integration.test.ts` |
| Pause / resume / graceful worker `stop()` draining | **PASS** (real PG) | `legal-corpus-sync.integration.test.ts` |
| **Physical DGX Spark hardware inference & embedding acceptance** | **OPEN / NOT VERIFIED** | Requires target DGX Spark node |
| **PR #119 `LegalLibraryService` live wiring & Admin UI endpoints** | **OPEN (Lead bridge assignment)** | Contract in `apps/api/src/modules/legal-corpus/pr119-bridge-contract.ts` |
