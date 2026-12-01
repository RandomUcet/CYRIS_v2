# AG-AI01 — DGX Spark Scenario Data Generation Throughput

- **Scope:** P0 diagnosis, backend/AI throughput optimization, reproducible local benchmark (108 / 500 / 1,000 records), and physical DGX Spark verification runbook.
- **Base commit:** `integration/26-complete-candidate` @ `62d937d4378568b3b7aa7757ab9ee6163f2c542a`
- **Branch:** `antigravity/26-ai01-spark-throughput`

---

## 1. Root-Cause Diagnosis (~30 min / 108 Records)

The historical `SMALL` preset (`40 persons + 6 organisations + 12 locations + 20 vehicles + 25 devices + 5 weapons = 108 records`) in `DETAILED` mode suffered from seven compounding bottlenecks:

1. **Fixed 12-record page size + strictly serial 1-page-per-tick dispatch** (`scenario-data.service.ts`, `scenario-generation.service.ts`): 108 records required **12 sequential LLM calls** (500 records: 45 calls; 1,000 records: 85 calls).
2. **3-second polling dead time between every page** (`setInterval(..., 3000)`): each completed page returned to `QUEUED` and slept up to 3,000 ms before the next tick (~33 s idle wait for 108 records; ~132 s for 500; ~252 s for 1,000).
3. **Global serial execution & per-user lock** (`ai-admission.service.ts`, `scenario-generation.service.ts`): even when `CYRIS_AI_MAX_CONCURRENT >= 3`, independent entity kinds (`organisations`, `vehicles`, `devices`, and disjoint `persons` slices) could not run in bounded parallel because `user:<userId>` serialized every call to concurrency 1.
4. **No `response_format: json_object` in `DETAILED` mode & 30 KB JSON cap**: bare JSON arrays increased malformed/fenced output failures and retries; larger pages risked hitting the 30,000-char parser limit.
5. **Whole-page discard on single duplicate name or count mismatch**: 1 repeated person name or 1 malformed item threw away all 12 generated records (~60–90 s of Spark inference) and triggered full retries.
6. **Repeated DB/crypto/JSONB overhead per 12 records**: every page re-queried `events`, `existingNames(eventId)` across all event persons, decrypted `API_KEY` from `integration_secrets`, and rewrote the entire growing `rows` + `draftLinks` JSONB blob (`O(N²)` WAL/TOAST write amplification).
7. **No adaptive shrink on `TRUNCATED`/`TIMEOUT`**: oversized prompts retried blindly at the same page size or failed the job instead of stepping down cleanly.

Meanwhile, `publish()` (chunked bulk inserts + outbox emission) takes only **~45–256 ms** for 108–1,000 records and was **not** the bottleneck.

---

## 2. Implemented P0 Optimizations

- **Dependency-stage wave planner** ([`scenario-generation-planner.ts`](../../apps/api/src/modules/scenario-data/scenario-generation-planner.ts)):
  - Groups generation into 4 dependency-respecting stages:
    - Stage 0: `locations`
    - Stage 1: `organisations`, `vehicles`, `devices` (mutually independent once locations exist)
    - Stage 2: `persons` (disjoint slices with pre-allocated non-overlapping `suggestedNames` + reserve pool)
    - Stage 3: `weapons`
  - Balanced chunking (`splitBalancedChunks`) up to `24–25` for compact entities and `20` for `persons`, avoiding 1-record tail calls and cutting total inference calls by **42–45%**.
  - Adaptive `maxTokens` scaled per kind/count (900–4,096) and self-healing `shrinkAdaptivePageSize` (halving down to floor `6`) on `TRUNCATED`/`TIMEOUT` (bounded to 1 shrink retry per task).
- **Bounded parallel wave execution (`advanceWave`)** ([`scenario-data.service.ts`](../../apps/api/src/modules/scenario-data/scenario-data.service.ts)):
  - Concurrency is strictly bounded by `min(CYRIS_SCENARIO_MAX_CONCURRENT_PAGES [1..4, default 3], AIAdmissionService.regularCapacity)` where `regularCapacity = max(1, CYRIS_AI_MAX_CONCURRENT - 1)`.
  - Preserves global concurrency caps, EXCON `support` lane reservation & preemption, backpressure (`429 CAPACITY`), live actor ACL re-verification before every commit, pause/resume boundaries, and idempotency.
  - Uses `responseFormat: 'json_object'` (`{"records":[...]}` with raw-array backward compatibility), `96,000`-char JSON cap, per-record schema validation with partial salvage, deterministic duplicate-name repair from pre-allocated reserve pool (zero digits), and **one fenced JSONB checkpoint per wave** (cutting DB write time by **94–96%**).
- **Immediate wave continuation** ([`scenario-generation.service.ts`](../../apps/api/src/modules/scenario-data/scenario-generation.service.ts), [`scenario-data.controller.ts`](../../apps/api/src/modules/scenario-data/scenario-data.controller.ts)):
  - Schedules next wave via `scheduleImmediateTick()` (default `10 ms` yield) on `startDraft()`, `enqueue()`, and after each completed wave while keeping the 3-second `setInterval` strictly as a crash/multi-replica heartbeat.
  - Persists internal phase metrics (`queueWaitMs`, `admissionMs`, `inferenceMs`, `validationMs`, `dbWriteMs`, `inferenceCalls`, `waves`, `retries`, `salvagedPages`, `repairedNames`, `peakConcurrency`) on `GenerationJob` (redacted from public `generationView()`, zero prompt/secret persistence).
- **3-tier AI admission fairness & secret-decrypt caching** ([`ai-admission.service.ts`](../../apps/api/src/modules/ai/ai-admission.service.ts), [`ai-gateway.service.ts`](../../apps/api/src/modules/ai/ai-gateway.service.ts)):
  - Priority hierarchy in atomic Redis Lua: **`support`** (`SUPPORT_REPLY`, `SUPPORT_HANDOVER`) > **`regular`** (interactive: `LEGAL_RESEARCH`, `WRITING_ASSIST`, `CASE_SUMMARY`, `CATCH_ME_UP`, `TIMELINE_EXPLAIN`, `EXERCISE_ADVISOR`) > **`background`** (`SCENARIO_DATA`).
  - Dynamic interactive headroom reservation: idle cluster lets `SCENARIO_DATA` burst up to full `regularCapacity = max(1, limit - 1)`; when any interactive `regular` call arrives, Redis sets a 15 s `interactive-active-until` window that reserves 1 dedicated interactive slot (in addition to the permanent EXCON `support` slot) and lets `regular` waiters preempt queued `background` waiters.
  - Live-pressure-aware wave sizing: `advanceWave()` inspects `detailedAdmissionSnapshot()` before each wave and scales down concurrency automatically under interactive/support load (`1` slot if interactive/support waiters exist; `regularCapacity - 1` under recent interactive pressure).
  - Adaptive Redis wait polling (`40 ms` for first 500 ms, then `120 ms`, down from fixed `200 ms`) cuts contended admission handoff latency by up to 5×.
  - Scoped `allowParallelBatchSlot` opt-in honored **only** for server-dispatched `SCENARIO_DATA` requests with explicit per-slot `exclusiveScope` (`scenario-draft:<id>:slot-<k>`), keeping global cap, `regularLimit`, support priority, and per-slot uniqueness intact.
  - Versioned provider cache keyed by `(integrationId, updatedAtMs)` with 15 s TTL: still checks `integrations.enabled = true` on every call (0 ms stale-disable window) while avoiding repeated `integration_secrets` decryptions.

### Optional Tuning Variables (All Bounded with Safe Defaults)

| Variable | Default | Clamped Range | Purpose |
|---|---:|---|---|
| `CYRIS_AI_MAX_CONCURRENT` | `2` (set `4` for 3-slot Spark waves) | existing config | Total AI slots (`regularCapacity = max(1, limit - 1)`) |
| `CYRIS_SCENARIO_MAX_CONCURRENT_PAGES` | `3` | `1..4` | Max concurrent pages per wave (capped by `regularCapacity`) |
| `CYRIS_SCENARIO_MAX_PAGE_SIZE` | `25` | `6..25` | Max records per page before per-kind / adaptive cap |
| `CYRIS_SCENARIO_INTER_WAVE_DELAY_MS` | `10` | `0..500` | Event-loop yield between waves |

---

## 3. Reproducible Benchmark Results (Local Synthetic Controlled Provider)

> **HONESTY BOUNDARY:** All numbers below were measured locally against an isolated PostgreSQL 16 + Redis 7 instance and a local HTTP OpenAI-compatible mock Spark server (`scenario-throughput.benchmark.ts`) exercising the **full real production stack** (`OpenAICompatibleProvider -> AIGatewayService -> Redis AIAdmissionService -> ScenarioDataService -> ScenarioGenerationService -> PostgreSQL`).
> **Physical DGX Spark hardware verification remains OPEN / UNVERIFIED.**

**Controlled provider parameters:** `TTFT = 40 ms`, `perRecord = 10 ms` (+8% contention per concurrent in-flight request), `CYRIS_AI_MAX_CONCURRENT = 4` (`regularLimit = 3`), baseline poll delay scaled to `300 ms` (`1/10` of real `3,000 ms` production interval; real 3,000 ms extra poll penalty noted separately).

### Clean Runs (108 / 500 / 1,000 Records, 0% Faults)

| Scale | Mode | Wall-Clock (excl. poll) | Throughput (rec/min) | Calls | Waves / JSONB Writes | p50 / p95 Call | Queue | Admission | Inference (sum) | Validation | DB Write | Publish DB | Peak Conc. | Peak RSS | Errors |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **108** | Baseline (`62d937d`) | 5,361 ms *(2,050 ms)*¹ | 1,209 | 12 | 12 | 160 / 161 ms | 3,311 ms | — | 1,571 ms | — | 479 ms | 138 ms | 1 | 149 MB | 0 |
| **108** | **AG-AI01 DETAILED** | **1,094 ms** (**4.9×**, **1.9×** excl. poll) | **5,923** | **7 (-42%)** | **4 (-67%)** | 241 / 337 ms | 49 ms | 9 ms | 1,475 ms | 3 ms | **20 ms (-96%)** | 87 ms | 3 | 150 MB | 0 |
| **108** | AG-AI01 FAST | 76 ms | 85,263 | 1 | 1 | 51 / 51 ms | 2 ms | 1 ms | 53 ms | 0 ms | 3 ms | 45 ms | 1 | 151 MB | 0 |
| **500** | Baseline (`62d937d`) | 22,047 ms *(8,798 ms)*² | 1,361 | 45 | 45 | 161 / 162 ms | 13,249 ms | — | 6,857 ms | — | 1,941 ms | 179 ms | 1 | 142 MB | 0 |
| **500** | **AG-AI01 DETAILED** | **3,503 ms** (**6.3×**, **2.5×** excl. poll) | **8,564** | **25 (-44%)** | **10 (-78%)** | 260 / 314 ms | 154 ms | 50 ms | 6,522 ms | 12 ms | **114 ms (-94%)** | 184 ms | 3 | 148 MB | 0 |
| **500** | AG-AI01 FAST | 81 ms | 370,370 | 1 | 1 | 51 / 51 ms | 3 ms | 1 ms | 52 ms | 0 ms | 8 ms | 116 ms | 1 | 153 MB | 0 |
| **1,000** | Baseline (`62d937d`) | 43,057 ms *(17,766 ms)*³ | 1,394 | 85 | 85 | 161 / 162 ms | 25,291 ms | — | 13,495 ms | — | 4,271 ms | 256 ms | 1 | 145 MB | 0 |
| **1,000** | **AG-AI01 DETAILED** | **6,219 ms** (**6.9×**, **2.9×** excl. poll) | **9,648** | **47 (-45%)** | **17 (-80%)** | 278 / 313 ms | 267 ms | 82 ms | 12,921 ms | 20 ms | **257 ms (-94%)** | 251 ms | 3 | 146 MB | 0 |
| **1,000** | AG-AI01 FAST | 94 ms | 638,298 | 1 | 1 | 51 / 51 ms | 2 ms | 1 ms | 52 ms | 0 ms | 17 ms | 228 ms | 1 | 147 MB | 0 |

*Real production 3,000 ms poll interval adds an additional ¹`+29.7 s` (108), ²`+118.8 s` (500), ³`+226.8 s` (1,000) to Baseline beyond the scaled 300 ms benchmark.*

### Fault-Injection Run (`BENCH_FAULTS=true`, 108 Records: 1 `TRUNCATED` + Duplicate Person Names)

- **AG-AI01 DETAILED** self-healed automatically with **0 failed drafts**: `wallMs = 1,404 ms`, `publishMs = 54 ms`, `calls = 9`, `waves = 5`, `retries = 1` (adaptive shrink `20 -> 10`), `repairedNames = 1`, `errors = 0`.

### Mixed-Workload Admission Fairness (`BENCH_MIXED=true`, `CYRIS_AI_MAX_CONCURRENT=4`)

Simultaneous **108-record `SCENARIO_DATA` (`DETAILED`)** + **6 interactive `LEGAL_RESEARCH`** + **2 EXCON `SUPPORT_REPLY`** calls through `AIGatewayService` + Redis `AIAdmissionService` + PostgreSQL:

| Workload | Requests / Records | Errors (429 / Other) | p50 Admission Wait | p95 / Max Admission Wait | Outcome |
|---|---:|---:|---:|---:|---|
| `SCENARIO_DATA` (`background`) | 108 records | 0 | — | — | `COMPLETED` (`1,412 ms` total mixed wall-clock) |
| `LEGAL_RESEARCH` (`regular`) | 6 calls | **0** | **1 ms** | **3 ms / 3 ms** | Zero starvation during active generation |
| `SUPPORT_REPLY` (`support`) | 2 calls | **0** | **1 ms** | **1 ms / 1 ms** | Immediate reserved-lane execution |

### Reproduce Locally

```bash
cd apps/api
CYRIS_TEST_DATABASE_ISOLATED=true \
CYRIS_TEST_DATABASE_URL="postgresql://cyris:cyris_dev_secret_change_in_prod@127.0.0.1:5432/cyris_w3_ai01" \
CYRIS_TEST_REDIS_URL="redis://127.0.0.1:6379" \
DATABASE_URL="$CYRIS_TEST_DATABASE_URL" POSTGRES_DB=cyris_w3_ai01 POSTGRES_USER=cyris \
POSTGRES_PASSWORD=cyris_dev_secret_change_in_prod TYPESENSE_API_KEY=dev-typesense-key \
S3_ACCESS_KEY=minioadmin S3_SECRET_KEY=minioadmin \
CYRIS_MASTER_KEY="0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef" \
TSX_TSCONFIG_PATH="$PWD/tsconfig.json" \
  pnpm exec tsx src/modules/scenario-data/scenario-throughput.benchmark.ts
```

---

## 4. Physical DGX Spark Verification Runbook (Zero Production Impact)

Execute **only** in a dedicated staging/disposable exercise (`slug: spark-perf-verify-*`), **never** against a live CzechCybertron production event:

1. **Pre-flight checks:**
   - Confirm staging API runs with `CYRIS_AI_MAX_CONCURRENT=4` (keeps 1 slot permanently reserved for EXCON `support` lane, giving `regularCapacity=3`), `CYRIS_SCENARIO_MAX_CONCURRENT_PAGES=3`, `CYRIS_SCENARIO_MAX_PAGE_SIZE=25`.
   - Verify DGX Spark inference runtime (vLLM / NIM / llama.cpp / Ollama) has continuous batching enabled (`--max-num-seqs >= 4` or equivalent) and KV-cache headroom for 3–4 concurrent 4K-token requests.
   - Verify `GET /api/intelligence/status` reports `OPERATIONAL` for `DGX_SPARK`.
2. **Stage 1 — SMALL (108 records, `DETAILED` & `FAST`):**
   - Create disposable exercise `spark-perf-verify-108`.
   - Start `DETAILED` draft via `POST /api/events/:eventId/scenario-data/spark-drafts` with `preset: "SMALL"` and unique `requestId`.
   - Record wall-clock completion time, `ai_runs` rows (`operation_type = 'SCENARIO_DATA'`, `duration_ms`, `usage_metadata->'admissionMs'`, `usage_metadata->'providerMs'`, `error_category`), and `scenario_data_batches.configuration->'generationJob'->'metrics'`.
   - Check `/quality` preflight (`0` duplicate names, `0` broken references), run `POST .../publish`, record publish latency, then immediately run `POST .../cleanup`.
3. **Stage 2 — Concurrency & EXCON Fairness Probe:**
   - While a `500`-record `DETAILED` draft is `RUNNING`, send a `SUPPORT_REPLY` request from an EXCON test user and confirm it completes without starvation (support lane reserved + preempts queued regular slots).
   - Trigger `POST .../pause` mid-run, verify draft reaches `PAUSED` cleanly after the active wave, then resume via `POST .../queue` and confirm zero duplicate records/names.
4. **Stage 3 — Scale-Up (500 & 1,000 records):**
   - Repeat with `500` and `1,000` custom counts (test both `DETAILED` and `FAST`).
   - If physical Spark exhibits >10% `TRUNCATED` or `TIMEOUT` at `maxPageSize=25`, verify `adaptivePageSize` self-heals automatically; if GPU memory/KV pressure occurs at concurrency 3, step down `CYRIS_SCENARIO_MAX_CONCURRENT_PAGES=2` and re-measure.
5. **Cleanup:**
   - Run `POST .../cleanup` on all test batches and archive/delete the disposable `spark-perf-verify-*` exercise.
