# CYRIS AI-04 — Official Czech Legal Corpus, Automated Sync & DGX Spark Legal Grounding

**Status:** Implemented & verified in isolated environment (branch `antigravity/26-ai04-legal-corpus`, base `main` `a18c4af6f7ed2e2251118ba7066b261e6ef46df4`).  
**Overlap with PR #119, #122, #124 and shared files:** **Zero.** All code lives in the isolated module `apps/api/src/modules/legal-corpus/` with zero modifications to `apps/api/src/modules/court/*`, `packages/contracts/*`, `packages/db/migrations/*`, `apps/web/src/lib/*`, `apps/api/src/app.module.ts`, or `.github/workflows/*`.  
**Physical DGX Spark Hardware Acceptance:** **OPEN / NOT VERIFIED** (no physical DGX Spark hardware was reachable in this isolated engineering environment; all RAG retrieval, prompt-injection fencing, and post-generation anti-hallucination controls are verified deterministically offline).

---

## 1. Empirically Verified Official e-Sbírka Sources & Format Findings

Verified live against official Ministry of the Interior of the Czech Republic (MV ČR) endpoints on **2026-12-01**:

### 1.1 Official Channels Verified Live

| Channel | Official Endpoint | Auth | Verified Response / Format | Best Use in CYRIS |
| :--- | :--- | :--- | :--- | :--- |
| **Open Data SPARQL** | `https://opendata.eselpoint.gov.cz/sparql` | Public (none) | `HTTP 200 application/sparql-results+json`, vocabulary `https://slovník.gov.cz/datový/sbírka/pojem/` | Targeted incremental sync of specific Czech acts and historical versions without downloading 1.8 GB |
| **Open Data Daily Dumps** | `https://opendata.eselpoint.gov.cz/datove-sady-esbirka/*.json.gz` | Public (none) | Refreshed daily ~03:00–05:30 CET: `002PravniAkt.json.gz` (5.2 MB, 46,116 acts), `001PravniAktZneni.json.gz` (172 MB), `003PravniAktZneniFragment.json.gz` (1.2 GB), `004PravniAktFragment.json.gz` (509 MB), `006PravniAktMetadata.json.gz` (5.7 MB), `007PravniAktKonsolidacniVazba.json.gz` (19 MB) | Full offline / air-gapped exercise mirror & bulk scheduled worker ingestion |
| **Open Data Linked JSON-LD** | `https://opendata.eselpoint.gov.cz/esel-esb/eli/cz/sb/{year}/{number}[/{YYYY-MM-DD}]` | Public (none) | `HTTP 200 application/ld+json` listing all `má-znění` versions and `má-fragment-znění` IRIs | Lightweight act version discovery & provenance inspection |
| **Authenticated REST API** | `https://api.e-sbirka.gov.cz/` | `esel-api-access-key` header (requested from MV ČR via Datová schránka `6bnaawp`) | Verified `HTTP 401` JSON `{"chyby":[{"kod":"NEPLATNY_API_KLIC","popis":"Nezaslán API klíč."}]}` when key omitted | Optional future sync channel once Lead provisions an MV ČR key |

### 1.2 Critical Empirical Findings That Prevented Silent Production Bugs

1. **`www.e-sbirka.gov.cz` returns DNS NXDOMAIN.** Canonical portal citation URLs MUST use `https://e-sbirka.gov.cz` (no `www`), matching PR #119's `OfficialLegalUrlSchema`.
2. **`https://e-sbirka.gov.cz/sb/2009/40/2025-01-01.json` returns `HTTP 200 text/html` (Angular SPA shell `<esel-app>`), NOT JSON.** Adapters MUST enforce strict `Content-Type` allowlisting (`application/sparql-results+json`, `application/json`, `application/ld+json`) so SPA HTML is rejected fail-closed.
3. **e-Sbírka effective end dates are INCLUSIVE, whereas CYRIS `legal_library.effective_to` is EXCLUSIVE:**
   - Verified live on `2/1993 Sb.` (Charter of Fundamental Rights and Freedoms): version `1999-01-01` has `účinnost-znění-do = 2021-09-30`, and the succeeding version starts `2021-10-01`.
   - Verified live on `40/2009 Sb.` (Criminal Code): version `2025-01-01` has `účinnost-znění-do = 2025-02-10`, and the succeeding version starts `2025-02-11`.
   - **Fix implemented in `inclusiveEndToExclusiveEffectiveTo()`:** adds exactly +1 UTC calendar day (e.g. `2021-09-30 → 2021-10-01`, `2025-02-10 → 2025-02-11`) while preserving the original inclusive date in `sourceInclusiveEffectiveTo` for auditability. Without this conversion, every statute would suffer a 1-day blackout gap on the day before every amendment.
4. **Promulgated baseline `0000-00-00` (`VYHLZNE`) vs Consolidated versions (`KONSOL`):**
   - e-Sbírka publishes both `VYHLZNE` (`/0000-00-00`) and dated `KONSOL` time-versions. Our parser deterministically skips `VYHLZNE` when consolidated `KONSOL` versions exist for the act so overlapping effective intervals are never created.
5. **Inline legislative HTML & citation whitespace artifacts:**
   - Verified real fragment texts include `<var>§ 205</var>`, `<var>(1)</var>`, and `<a data-odkaz-id="36752317" href="#" class="int_odkaz">odstavci 1</a>`, and real Charter citations contain double spaces (`"Příloha  Čl. 6"`).
   - `sanitizeEsbirkaFragmentText()` extracts internal `data-odkaz-id` cross-references, rejects forbidden active HTML (`<script>`, `<iframe>`, `<object>`, `<embed>`, `<svg>`, etc.) fail-closed, strips safe legislative markup, decodes entities, and collapses whitespace cleanly.

### 1.3 Legal Terms, License & Caveats

- **License / Regime:** MV ČR e-Sbírka open data is published under Czech public sector open-data rules (Act No. 106/1999 Coll. / NKOD CC0 / Public Domain — no exclusive copyright or sui generis database right restricting commercial or non-commercial reuse).
- **Mandatory Legal Caveat (preserved on every record in `informativeNotice`):** Consolidated time-versions (*konsolidovaná / časová znění*) from e-Sbírka Open Data are **informative**; only the officially promulgated text in the Collection of Laws and International Treaties (*Sbírka zákonů a mezinárodních smluv*) is legally binding.
- **Schema Evolution Caveat:** MV ČR/NKOD notices warn that open-data RDF/JSON schemas and fragment IDs may evolve during the e-Sbírka/e-Legislativa stabilization window. Therefore, every snapshot is schema-validated fail-closed in staging BEFORE atomic pointer promotion, and previous validated snapshots remain available for instant atomic rollback.

---

## 2. Implemented Isolated Module (`apps/api/src/modules/legal-corpus/`)

| File | Responsibility |
| :--- | :--- |
| `types.ts` | Zero-dependency strict validators & TypeScript contracts for `NormalizedLegalProvision`, `Pr119LegalSourceInput` (100% compatible with PR #119), `LegalCollectionKind` (`CZ_STATUTE`, `CZ_JUDIKATURA`, `EUR_LEX`), staging manifests, checkpoints, retrieval, and verification reports. |
| `official-http.ts` | Fail-closed official transport boundary: strict HTTPS host allowlists, manual redirect re-validation (max 3 hops), private/loopback IP/port/credential rejection, streaming byte cap, bounded gzip decompression (`gunzipBounded` with output-size + ratio bomb protection), bounded timeout/retry, and zero outbound case-context guard (`assertCanonicalActIdentifiers`). |
| `esbirka-parser.ts` | Verified real-format parsers for e-Sbírka SPARQL JSON and daily Open Data dump bundles (`001`/`003`/`004`/`006`), HTML sanitizer, inclusive→exclusive date converter, deterministic paragraph-tree assembly, bounded >12k-char provision splitting, and PR #119 bulk-import batcher (`toPr119BulkImportBatches`, <=100 items & <=400k chars). |
| `esbirka-adapters.ts` | Concrete `EsbirkaSparqlAdapter`, `EsbirkaOpenDataDumpAdapter` (live freshness check + air-gapped `.json`/`.json.gz` ingestion), `EsbirkaRestApiAdapter` (fail-closed without `esel-api-access-key`), plus distinct gated extension providers `CzechJudikaturaProvider` (`CZ_JUDIKATURA`) and `EurLexProvider` (`EUR_LEX`). |
| `staging-store.ts` | Immutable SHA-256 snapshot staging, fail-closed validation (schema, SHA-256 integrity, duplicate IDs, non-overlapping half-open intervals), idempotent replay (`UNCHANGED`), atomic pointer promotion & instant rollback (`rollbackToPrevious`), crash-resumable multi-act sync (`runResumableSync`), and freshness/coverage health diagnostics (`inspectHealth`). |
| `czech-legal-rag.ts` | Czech diacritic folding & morphological stemming, Czech citation parser (`§`, `čl.`, `odst.`, `písm.`, `N/YYYY Sb.`, canonical code aliases), mandatory decision-date (`rozhodné datum operace`) effective filtering, pre-tokenized `InMemoryCzechLegalIndex`, fail-closed zero-match handling, DGX Spark untrusted-data prompt fencing (`buildSparkLegalGroundingEnvelope`), and Typesense collection blueprint (`CYRIS_LEGAL_CORPUS_TYPESENSE_SCHEMA`). |
| `citation-verifier.ts` | Post-generation anti-hallucination verifier (`verifySparkLegalDraft`): validates source IDs, SHA-256 integrity, decision-date effectiveness, every statute/paragraph/article cited in generated prose (allowing genuine statutory cross-references inside cited excerpts), verbatim quoted excerpts, and prompt-injection echo detection. |
| `fixtures/` | Verbatim official MV ČR e-Sbírka samples captured on 2026-12-01 (`2/1993 Sb.` `Čl. 6` & `Čl. 8` 1999 vs 2021; `40/2009 Sb.` `§ 138` 2010 vs 2025 & `§ 205` 2025; `273/2008 Sb.` `§ 2` & `§ 24`; real Open Data dump slice including repealed `1/1995 Sb.`). |

---

## 3. Proposed Central Versioned Legal Corpus Architecture (For Lead Approval)

To eliminate manual per-exercise statute entry while preserving PR #119's event-private curated excerpts (`legal_library`), CYRIS should separate:

1. **Global Shared Versioned Corpus (read-only to exercises):** Populated centrally by scheduled worker sync (`apps/worker`) from official e-Sbírka snapshots, shared across all exercises/operations.
2. **Event-Private Curated Overrides (`legal_library`, existing table `0034` + PR #119):** Allows EXCON to inject fictional exercise decrees or curated excerpts for a specific operation WITHOUT polluting the central official Czech legal corpus.
3. **Retrieval Resolution Order:** Query active central corpus (`collection = 'CZ_STATUTE'`) + event-scoped `legal_library` filtered strictly by the operation's `decisionDate` (*rozhodné datum operace*), with event-scoped curated entries clearly labelled as exercise overrides.

### Proposed SQL Migration (NOT APPLIED — Pending Lead Sequence Reservation)

```sql
-- Proposed migration: 0046_global_legal_corpus.sql (DO NOT APPLY until Lead reserves sequence)
CREATE TABLE "legal_corpus_snapshots" (
  "id" varchar(64) PRIMARY KEY,
  "collection" varchar(32) NOT NULL CHECK ("collection" IN ('CZ_STATUTE', 'CZ_JUDIKATURA', 'EUR_LEX')),
  "source_channel" varchar(32) NOT NULL,
  "source_endpoint" text NOT NULL,
  "raw_sha256" varchar(64) NOT NULL,
  "normalized_sha256" varchar(64) NOT NULL,
  "provision_count" integer NOT NULL CHECK ("provision_count" > 0),
  "status" varchar(24) NOT NULL CHECK ("status" IN ('STAGED', 'VALIDATED', 'ACTIVE', 'ROLLED_BACK', 'REJECTED')),
  "warnings_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "activated_at" timestamptz
);

CREATE UNIQUE INDEX "legal_corpus_one_active_per_collection_idx"
  ON "legal_corpus_snapshots"("collection")
  WHERE "status" = 'ACTIVE';

CREATE TABLE "legal_corpus_provisions" (
  "id" varchar(64) NOT NULL,
  "snapshot_id" varchar(64) NOT NULL REFERENCES "legal_corpus_snapshots"("id") ON DELETE CASCADE,
  "collection" varchar(32) NOT NULL CHECK ("collection" IN ('CZ_STATUTE', 'CZ_JUDIKATURA', 'EUR_LEX')),
  "act" varchar(32) NOT NULL,
  "act_title" varchar(500) NOT NULL,
  "provision" varchar(100) NOT NULL,
  "heading" varchar(250) NOT NULL,
  "text" text NOT NULL CHECK (length("text") BETWEEN 20 AND 12000),
  "effective_from" date NOT NULL,
  "effective_to" date CHECK ("effective_to" IS NULL OR "effective_to" > "effective_from"),
  "source_inclusive_effective_to" date,
  "source_url" text NOT NULL,
  "eli_uri" text NOT NULL,
  "version_uri" text NOT NULL,
  "version_type" varchar(16) NOT NULL,
  "repealed" boolean NOT NULL DEFAULT false,
  "repeal_date" date,
  "cross_reference_ids" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "sha256" varchar(64) NOT NULL,
  "captured_at" timestamptz NOT NULL,
  PRIMARY KEY ("snapshot_id", "id"),
  UNIQUE ("snapshot_id", "collection", "act", "provision", "effective_from")
);

CREATE INDEX "legal_corpus_provisions_effective_idx"
  ON "legal_corpus_provisions"("snapshot_id", "collection", "effective_from", "effective_to");

CREATE INDEX "legal_corpus_provisions_act_idx"
  ON "legal_corpus_provisions"("snapshot_id", "collection", "act", "provision");
```

---

## 4. Czech Legal RAG & DGX Spark Grounding Pipeline

1. **Zero Outbound Leakage:** User legal questions, case facts, and operation context NEVER leave the local CYRIS + DGX Spark boundary. Official e-Sbírka adapters ONLY transmit canonical act numbers (`40/2009`, `2/1993`, ...) or static Open Data dataset paths.
2. **Typesense Hybrid Index (`cyris_legal_corpus_v1`):**
   - Defined in `CYRIS_LEGAL_CORPUS_TYPESENSE_SCHEMA` with Czech locale (`locale: 'cs'`), integer effective-date bounds (`effective_from_int <= YYYYMMDD && effective_to_int > YYYYMMDD`), collection facet (`CZ_STATUTE | CZ_JUDIKATURA | EUR_LEX`), and optional 1024-dim dense `embedding` field computed offline via `AIGatewayService` against DGX Spark (e.g., `BAAI/bge-m3` or `intfloat/multilingual-e5-large`).
   - Retrieval falls back gracefully to deterministic lexical + Czech citation matching (`InMemoryCzechLegalIndex` / PostgreSQL) if embeddings or Typesense are unavailable.
3. **Fail-Closed Grounding & Anti-Hallucination Controls:**
   - Zero effective provisions matching `decisionDate` → **zero LLM call** (explicit `failClosedReason`).
   - Every provision's `sha256` and `decisionDate` validity are re-checked before prompt assembly and again after generation.
   - `verifySparkLegalDraft()` parses every `§`, `čl.`, and `N/YYYY Sb.` citation in the AI prose and fails closed on hallucinated provisions, unretrieved statutes, fabricated quotes, unknown source IDs, or prompt-injection echo.

---

## 5. Verification Evidence & Isolated Performance Measurements

### 5.1 Automated Verification (Isolated Worktree `.worktrees/w3-ai04`)
- `legal-corpus.ingestion.test.ts` + `legal-corpus.rag-grounding.test.ts`: **20/20 passed** (0 failures, 0 skipped — including all 6 P1 independent security-review regression tests: citation-swallowing, chained/spelled hallucinations, cross-statute mashups, invalid `odst.`, fail-open empty drafts, silent SPARQL truncation, oversized local dump cap, and entity-encoded `<script>`/`<iframe>` markup).
- Existing `apps/api/src/modules/court/legal-library.service.test.ts`: **3/3 passed** (regression check).
- `pnpm --filter @cyris/api build` (`nest build`): **PASS (0 errors)**.
- `pnpm typecheck` (all 7 workspace packages): **PASS (0 errors)**.

### 5.2 Isolated Performance Benchmark (macOS Node v22.23.5, 500-Provision Czech Corpus)
- **One-time pre-tokenization index build (`InMemoryCzechLegalIndex`, 500 provisions):** `27.95 ms`
- **200 queries (Czech citation parsing + morphological decision-date retrieval + full post-generation anti-hallucination citation verification):**
  - **p50:** `0.85 ms`
  - **p95:** `1.50 ms`
  - **max:** `6.50 ms`
- *(Unindexed raw scan baseline prior to `InMemoryCzechLegalIndex`: p50 `29.09 ms`, p95 `31.98 ms` — >20× latency reduction.)*

---

## 6. Known Limitations & Remaining Integration Steps for Lead

1. **Physical DGX Spark Hardware Acceptance (OPEN):** End-to-end latency, embedding throughput, and Czech legal synthesis quality against the live exercise DGX Spark inference endpoint have NOT been executed here and must be verified on target hardware before production cutover.
2. **Database Migration Reservation (Pending Lead):** Reserve migration number (e.g., `0046_global_legal_corpus.sql`) and add Drizzle table definitions in `packages/db/src/schema/`.
3. **Worker Scheduled Sync Wiring (Pending Lead):** Register a periodic sync job in `apps/worker` invoking `LegalCorpusStagingStore.runResumableSync()` (using `EsbirkaSparqlAdapter` for core acts or `EsbirkaOpenDataDumpAdapter` for daily `.json.gz` mirror dumps) and syncing active snapshots into `cyris_legal_corpus_v1` in Typesense.
4. **PR #119 LegalLibraryService Bridge (Pending Lead):** After PR #119 merges, wire `LegalLibraryService.retrieve()` to query the active central corpus alongside event-private `legal_library` rows, pass `decisionDate` from operation scenario time, and wire `verifySparkLegalDraft()` alongside `validateLegalDraft()`. Note: `deterministicProvisionId()` already generates RFC 4122 UUIDv5 IDs compatible with PR #119's `LegalResearchDraftSchema`, while `quotedExcerpts` is optional in `DraftLegalPoint` and should be added to PR #119's `.strict()` `LegalResearchDraftSchema` if verbatim excerpt verification is enabled on the API contract.
5. **MV ČR REST API Key (Optional):** If authenticated `https://api.e-sbirka.gov.cz/` access is desired beyond public Open Data SPARQL + daily `.json.gz` dumps, request `esel-api-access-key` via Datová schránka `6bnaawp` and bind its OpenAPI endpoints inside `EsbirkaRestApiAdapter`.
6. **Judikatura & EUR-Lex Activation (Future Milestone):** Activate `CzechJudikaturaProvider` (`CZ_JUDIKATURA`) and `EurLexProvider` (`EUR_LEX`) with verified NS/NSS/ÚS and CELLAR fixtures once Lead schedules those collections.
