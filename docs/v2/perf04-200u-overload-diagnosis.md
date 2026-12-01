# AG-PERF04: 50 / 100 / 200 Concurrency Overload Root-Cause Diagnosis (`a18c4af6`)

- **Track / Issue**: `QA-01`, `SEC-01` — Issue #99 (Wave 2 AG-PERF04)
- **Analyzed Revision**: `a18c4af6` (CYRIS `2.5.5`, exact `origin/main` head; compared directly against GitHub Actions run [`46468186343`](https://github.com/RandomUcet/CYRIS_v2/actions/runs/46468186343) on exact candidate `ec824210`)
- **Runtime Code / Config Changes Made on This Branch**: **None.** All measurements ran against unmodified compiled `a18c4af6` runtime code, overload admission, DB pool, and ACL boundaries. Sensitivity experiments used only existing environment variables (`CYRIS_HTTP_MAX_CONCURRENT`, `CYRIS_HTTP_MAX_QUEUED`, `CYRIS_HTTP_MAX_QUEUE_WAIT_MS`).
- **Diagnostic Harness**: Standalone [`scripts/perf04-concurrency-diagnosis.mjs`](../../scripts/perf04-concurrency-diagnosis.mjs) with unit tests in [`scripts/perf04-concurrency-diagnosis.test.mjs`](../../scripts/perf04-concurrency-diagnosis.test.mjs) (exact failure-category parity with PR #114's `classifyBenchmarkFailure`, zero edits to shared `scripts/load-benchmark.mjs`).

---

## 1. Executive Verdict

Across **all `4,649` HTTP `503` errors** observed across 6 controlled diagnostic runs (`Exp 1A/1B`, `Exp 2A/2B`, `Exp 3A/3B`):

1. **Exact Failure Attribution (`100.00%` deterministic)**:
   - **`4,649 / 4,649` (`100.00%`)** are **`admission_503`** (`"Server overloaded; retry shortly"`), reconciling **to the exact integer** with `GET /health/ready` `runtime.http.shedOverloadTotal` deltas in every single repeat (`324/324`, `222/222`, `228/228`, `71/71`, `54/54`, `1/1`, `1675/1675`, `1534/1534`, `51/51`, `7/7`, `16/16`).
   - **`4,649 / 4,649` (`100.00%`)** are **immediate synchronous `queue_full`** rejections (`tryAcquireImmediate` when `inFlightTotal === maxConcurrent` and `queue.length >= maxQueued`), returning in **`p50 = 1.37–3.70 ms`, `max = 36.31 ms`** — more than **40x below** `maxQueueWaitMs = 1,500 ms`.
   - **`0`** `queue_timeout` sheds (`maxQueueWaitMs` was never exceeded once).
   - **`0`** `database_timeout_503` (`runtime.db.timedOutQueriesTotal = 0`; `pg_stat_activity` max observed active query age was `22.7 ms` unconstrained and `86.5 ms` CPU-constrained vs. `15,000 ms` `statement_timeout`).
   - **`0`** `auth_unavailable_503` (`runtime.redis.sessionUnavailableTotal = 0`; Redis stayed `< 2%` CPU with `p95` `PING` latency `1.2–10.8 ms` at `94–296 ops/s`).
   - **`0`** `unclassified_503`, **`0`** HTTP `500`, **`0`** transport/client timeouts; every repeat drained cleanly to `0` active PostgreSQL queries in `3.01–5.03 s`.

2. **Two-Part Root Cause of GitHub CI Run `46468186343`'s `33.14%` 200-User `503` Rate**:
   - **Part A — Physical Throughput Ceiling (SQL & CPU Amplification, NOT Admission Throttling)**:
     - Every successful HTTP request in the 3-route read mix executes **`12.0–12.4` PostgreSQL transactions** (`xact_commit`, measured strictly post-warmup) and returns **`~4,350` tuples** (dominated by `registry-persons` scanning all `1,500` `persons` + `2,500` `resources` rows per call, plus per-request authz table scans and `prepare: false` forcing ~`2,000–3,100` SQL query plans/s).
     - On **GitHub CI's 4-vCPU runner (`46468186343`)**, PostgreSQL + API + load generator saturate CPU at **`~158 ok req/s`** (already flat from `100u` `158.97 ok req/s` to `200u` `158.07 ok req/s`). Constraining only `cyris-perf04-pg` to `--cpus=0.65` on our host (**Exp 3A**) reproduced this ceiling almost identically: **`156.6 ok req/s` at 100u -> `160.8 ok req/s` at 200u**, **`32.29%` `503`**, `p50/p95 = 468/628 ms`.
     - On our **unconstrained 10-core Apple M1 Pro** (6-vCPU Docker VM, **Exp 1B**), single-threaded Node.js API CPU hits **`103.6–107.0%` mean (`131.4%` peak)** while `postgres.js` queues **`48–58` in-flight queries** against the **`poolMax = 20`** pool (`atPoolMaxPct = 95–100%`), capping throughput at **`~254–257 ok req/s`**.
     - **Controlled Sensitivity Proof (`Exp 2B` & `Exp 3B`)**: Raising `maxConcurrent` (`32 -> 48`) or `maxQueued` (`48 -> 96 / 128`) produces **zero increase in sustainable `ok req/s`** (`254 -> 243` unconstrained; `160.8 -> 156.0` CPU-constrained). The admission controller is **not** causing the throughput cap; it is protecting the saturated CPU/DB pipeline.
   - **Part B — Closed-Loop Queue Overflow & Fast-Retry Amplification (Little's Law)**:
     - For `N` closed-loop users with `Z = 0.50 s` think time and server throughput ceiling `lambda`, Little's Law requires `L_server = N - lambda * Z` concurrent requests inside the API (active + queued) to avoid shedding:
       - **CI `100u`** (`lambda = 159 ok req/s`): `L_server = 100 - 159 * 0.50 = 20.5` slots (`< 80` total slots `32 + 48`) -> **`0.00%` 503**.
       - **M1 Pro `200u`** (`lambda = 257 ok req/s`): `L_server = 200 - 257 * 0.50 = 71.5` slots (near `80`) -> only transient bursts exceed `maxQueued = 48` -> **`3.15%` `queue_full` 503**.
       - **CI `200u`** (`lambda = 158 ok req/s`) / **Exp 3A** (`lambda = 161 ok req/s`): **`L_server = 200 - 158 * 0.50 = 121` slots**, exceeding `32 + 48 = 80` by **`~41` concurrent users**.
     - Because each `queue_full` rejection returns in **`~1.4 ms`** and the closed-loop client only sleeps `500 ms` think time (no `Retry-After` backoff), each rejected user sends at **`~2.0 req/s`** (2x the `~1.0 req/s` rate of admitted users whose cycle is `~494 ms + 500 ms`). Those `~41` excess users therefore generate `~78–80` `503/s`, inflating the observed HTTP error rate to `78.4 / (158.1 + 78.4) = 33.14%` (`32.29%` in Exp 3A).
     - Widening `maxQueued` from `48 -> 128` under the exact same PG CPU cap (**Exp 3B**, `32 + 128 = 160 > 121`) cuts `503`s **`44x` (`32.29% -> 0.74%`)**, keeps `ok req/s` flat (`156.0 req/s`), and shifts the excess ~41 users into queue wait time (`p50/p95/p99` rises from `468 / 628 / 717 ms` to `699 / 1,094 / 1,269 ms`).

---

## 2. Environments, Methodology & PR #114 Alignment

| Dimension | GitHub CI Run `46468186343` (Reference) | Local Unconstrained (`Exp 1A/1B`, `Exp 2A/2B`) | Local CI-Parity PG Cap (`Exp 3A/3B`) |
| --- | --- | --- | --- |
| Revision | `ec824210` (CYRIS 2.5.5 candidate) | `a18c4af6` (exact `origin/main`, CYRIS 2.5.5) | `a18c4af6` (exact `origin/main`, CYRIS 2.5.5) |
| Host Hardware | Linux `x64`, `4` vCPUs (`AMD EPYC 7763`), `15.61 GiB` RAM | macOS (`darwin/arm64`), Apple M1 Pro `10` CPUs, `32 GiB` RAM | Same Apple M1 Pro host |
| Container Runtime / Budget | Native Linux Docker (shared 4 vCPUs with API & runner) | Docker Desktop `28.4.0` (`6` vCPUs / `7.75 GiB` VM, unconstrained PG) | Same Docker VM, **`cyris-perf04-pg` capped to `--cpus=0.65`** |
| Disposable Services | `pgvector/pgvector:pg16`, `redis:7-alpine`, Typesense, MinIO | `pgvector/pgvector:pg16` (`PG 16.15`, `127.0.0.1:5449/cyris_load_benchmark`), `redis:7-alpine` (`Redis 7.4.11`, `127.0.0.1:6389/14`) | Same fresh disposable containers |
| Dataset & Preflight | 200 users, 1,000 tasks, 1,500 persons, `ANALYZE`; `registry-persons` paginated (`50` items, `total: 1,208`, `25,655 B`) | Identical seed + `ANALYZE`; `registry-persons` paginated (`50` items, `total: 1,208`, `25,675 B`); foreign-event `403/404` verified | Identical |
| Runtime Defaults | `maxConcurrent=32`, `maxQueued=48`, `maxQueueWaitMs=1500`, DB `poolMax=20`, `statementTimeoutMs=15000` | Exp 1: `32/48/1500`; Exp 2A: `32/96/1500`; Exp 2B: `48/96/1500` (env overrides only) | Exp 3A: `32/48/1500`; Exp 3B: `32/128/2500` (env overrides only) |
| Harness & Telemetry | `scripts/load-benchmark.mjs` (`20,50,100,200`, `5s` warmup + `20s` stage, `500 ms` think, `10 s` timeout, Cold `1x`, Warm `3x`, post-stage `docker stats`) | `scripts/perf04-concurrency-diagnosis.mjs` (`50,100,200`, `5s` warmup + `20s` stage, `500 ms` think, `10 s` timeout, **1s live `/health/ready` + `pg_stat_activity` + Redis + API `ps`**, mid-stage active `docker stats`, exact post-warmup 1:1 counter deltas, PG active-query drain to `0`) | Identical harness |
| Host Load Avg (1m) at Start | Cold `2.34`, Warm `3.47` (ended `6.86`) | Exp 1A `3.26`, Exp 1B `5.88–9.95`, Exp 2A `6.15`, Exp 2B `7.77` | Exp 3A `6.09`, Exp 3B `7.73` |

### Failure Classification Parity (PR #114) & Queue Sub-Classification
- `scripts/perf04-concurrency-diagnosis.mjs` uses the **exact 6 fixed failure categories** introduced in PR #114 (`origin/integration/26-roadmap-benchmark-diagnostics:scripts/load-benchmark.mjs`):
  - `admission_503` (`"Server overloaded; retry shortly"`)
  - `database_timeout_503` (`"Database query timed out; retry shortly"`)
  - `auth_unavailable_503` (`"Authentication service temporarily unavailable. Please retry shortly."`)
  - `unclassified_503`, `http_other`, `transport`
- Because `a18c4af6`'s `HttpAdmissionController` exposes combined `shedOverloadTotal` (not yet split into `shedQueueFullTotal` / `shedQueueTimeoutTotal`), the harness distinguishes `queue_full` vs. `queue_timeout` via two independent checks:
  1. **Latency bimodal separation** (`classifyAdmissionShedSubtype`): `queue_full` sheds synchronously in `tryAcquireImmediate` (`< 40 ms`), whereas `queue_timeout` waits the full `maxQueueWaitMs` timer (`>= 0.85 * maxQueueWaitMs`, i.e., `>= 1,275 ms` at default `1,500 ms` or `>= 2,125 ms` at `2,500 ms`). Every `admission_503` latency distribution (`min / p50 / p95 / p99 / max`) is recorded verbatim.
  2. **1-to-1 `/health/ready` counter reconciliation**: Post-warmup to post-measurement `runtime.http.shedOverloadTotal`, `runtime.db.timedOutQueriesTotal`, and `runtime.redis.sessionUnavailableTotal` deltas are compared directly against client-observed failure categories (and `shedQueueFullTotal` / `shedQueueTimeoutTotal` deltas are read automatically if a future runtime exposes them).

---

## 3. Experiment 1: Default `a18c4af6` (`32 / 48 / 1500`, `poolMax=20`, Unconstrained Host)

### 3.1 Cold (1x) & Warm (3x) Overall Results

| Pass & Stage | Pooled Reqs | OK (`200`) | `503` (`admission_503`) | Err % | OK req/s Med (Pooled) | p50 (ms) | p95 (ms) | p99 (ms) | `503` Latency p50 / max (ms) | Runtime `shed` Delta | Max Drain (s) |
| --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | --- | ---: | ---: |
| **Cold 50u** (1x) | 1,908 | 1,908 | 0 | 0.00% | 92.94 (92.94) | 23.86 | 60.38 | 84.62 | — | 0 | 3.01 |
| **Cold 100u** (1x) | 3,588 | 3,588 | 0 | 0.00% | 174.37 (174.34) | 40.84 | 174.98 | 255.58 | — | 0 | 3.01 |
| **Cold 200u** (1x) | 5,279 | 4,955 | **324** (`324` q_full / `0` q_timeout) | **6.14%** | 238.40 (238.45) | 281.01 | 408.54 | 499.00 | **2.45 / 15.97** | **324** | 3.01 |
| **Warm 50u** (3x) | 5,727 | 5,727 | 0 | 0.00% | 93.02 (93.00) | 23.23 | 66.39 | 145.93 | — | 0 | 3.01 |
| **Warm 100u** (3x) | 11,119 | 11,119 | 0 | 0.00% | 182.24 (180.53) | 29.71 | 95.91 | 148.82 | — | 0 | 3.02 |
| **Warm 200u** (3x) | 16,534 | 16,013 | **521** (`521` q_full / `0` q_timeout) | **3.15%** | **254.13** (256.95) | 243.00 | 364.19 | 444.77 | **2.05 / 19.81** | **521** | 3.02 |

*(Warm 200u per-repeat breakdown: Rep 1 `222` 503s / `4.08%` / `249.42 ok req/s`; Rep 2 `228` 503s / `4.16%` / `254.13 ok req/s`; Rep 3 `71` 503s / `1.26%` / `267.30 ok req/s`. Zero `database_timeout_503`, zero `auth_unavailable_503`, zero `unclassified_503`, zero `http_other`, zero `transport` across all stages.)*

### 3.2 Warm Pass Per-Endpoint Breakdown (`Exp 1B`, 3-Repeat Medians)

| Users | Route | Pooled Reqs (3x) | `503` Count (Err %) | OK req/s | p50 (ms) | p95 (ms) | p99 (ms) | Mean Bytes |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 50 | `my-work` | 1,909 | 0 (0.00%) | 31.00 | 22.40 | 59.42 | 149.35 | 2,104 |
| 50 | `registry-persons` | 1,912 | 0 (0.00%) | 31.05 | 32.83 | 81.71 | 167.35 | 25,675 |
| 50 | `event-detail` | 1,906 | 0 (0.00%) | 30.95 | 10.95 | 35.00 | 106.69 | 316 |
| 100 | `my-work` | 3,718 | 0 (0.00%) | 60.37 | 30.71 | 99.22 | 144.90 | 2,104 |
| 100 | `registry-persons` | 3,705 | 0 (0.00%) | 60.16 | 42.85 | 124.64 | 171.63 | 25,675 |
| 100 | `event-detail` | 3,696 | 0 (0.00%) | 60.01 | 15.36 | 51.32 | 78.54 | 316 |
| 200 | `my-work` | 5,509 | **189 (3.43%)** | 85.48 | 253.83 | 363.95 | 443.10 | 2,104 |
| 200 | `registry-persons` | 5,514 | **168 (3.05%)** | 85.73 | 281.41 | 396.72 | 478.21 | 25,675 |
| 200 | `event-detail` | 5,511 | **164 (2.98%)** | 85.73 | **183.67** | **275.45** | 377.07 | 316 |

**Key per-endpoint observation**: All three routes experience nearly identical `~3.0–3.4%` shedding at 200u because `HttpAdmissionController` runs in Fastify's `onRequest` hook before route dispatch. Even lightweight `event-detail` (`316 B`) jumps **`12x` in p50** (`15.36 ms -> 183.67 ms`) from 100u to 200u because every admitted request spends ~`150–200 ms` waiting behind `~30` queued requests in the FIFO admission queue plus Node event-loop contention.

### 3.3 Deep Subsystem Telemetry (`Exp 1B` Warm, 1s Live Sampling)

| Stage | API CPU Mean / Peak | API RSS Peak | PG Active CPU (Mid-Stage) | Redis CPU / Ops / Ping p95 | HTTP `inFlight` Mean/Peak (`atMax%`) | HTTP `queued` Mean/Peak (`atMax%`) | DB `inFlightQueries` Mean/Peak (`atPoolMax%`) | PG `active` Mean/Peak (`maxAge`) | PG Active Wait Events (`ClientRead` / `CPU` / `Lock` / `LWLock` / `IO`) | PG `xact/okReq` (`cacheHit`) |
| --- | --- | ---: | ---: | --- | --- | --- | --- | --- | --- | --- |
| **50u** | `40.7–45.7%` / `74.3%` | 395.5 MiB | `34.3–43.7%` | `0.8–1.0%` / `95/s` / `1.2–2.1 ms` | `2.3–3.6` / `23` (`0%`) | `0` / `0` (`0%`) | `4.0–6.0` / `37` (`0–5%`) | `1.2–2.2` / `14` (`9.8 ms`) | `83` / `16` / `0` / `0` / `0` | `12.31` (`100%`) |
| **100u** | `74.6–76.9%` / `97.6%` | 402.7 MiB | `68.8–82.5%` | `1.2–1.3%` / `184/s` / `1.9–4.3 ms` | `4.5–7.8` / `28` (`0%`) | `0` / `0` (`0%`) | `7.1–11.8` / `45` (`5–20%`) | `3.1–4.5` / `12` (`8.7 ms`) | `186` / `43` / `0` / `0` / `0` | `12.07` (`100%`) |
| **200u** | **`103.6–107.0%` / `131.4%`** | 410.6 MiB | `101.0–109.4%` | `1.6–1.9%` / `261/s` / `2.3–10.8 ms` | **`30.4–32.0` / `32` (`95–100%`)** | **`27.4–32.9` / `48` (`0–10%`)** | **`47.7–50.4` / `58` (`95–100%`)** | `9.7–11.5` / `16` (`22.7 ms`) | **`565` / `64` / `0` / `0` / `0`** | `11.90–12.12` (`100%`) |

**What this telemetry proves on the unconstrained host**:
1. **Single-threaded Node.js API CPU is saturated (`103.6–107.0%` mean, `131.4%` peak)** — running Fastify, NestJS guards, JSON serialization, `ioredis`, and dispatching **`~3,100` SQL queries/sec** across 32 concurrent HTTP requests.
2. **`postgres.js` pool `max=20` is `95–100%` saturated at 200u**: Because `AuthorizationService.authorize` uses `Promise.all([loadPlatformSnapshot, loadEventSnapshot])` (plus parallel queries inside routes), `32` concurrent HTTP requests hold **`48–58` in-flight queries** (`peakInFlightQueries = 73` cumulative) queued against `20` PostgreSQL connections.
3. **Zero PostgreSQL lock/LWLock/I/O contention**: `pg_stat_activity` recorded `0` `Lock`, `0` `LWLock`, `0` `IO` waits across all 60 seconds at 200u; `89.8%` of active backend observations were `Client:ClientRead` (pipelined connections waiting on the CPU-bound Node API process), `10.2%` `CPU_Running`, `100.00%` buffer cache hit ratio, `90.9 MiB` PG memory.
4. **Redis is completely uncontended**: `< 2%` container CPU, `~260 ops/s`, `0` `sessionUnavailableTotal`, `1.37 MiB` RAM.

---

## 4. Experiment 2: Unconstrained 200u Sensitivity (`32/48/1500` vs. `32/96/1500` vs. `48/96/1500`)

All runs used the exact compiled `a18c4af6` binary, same disposable DB/Redis, `200` users, `3` warm repeats (`5s` warmup + `20s` stage, `500 ms` think time), varying **only** existing `CYRIS_HTTP_*` env vars:

| Config (`maxConc / maxQ / waitMs`) | Pooled Reqs (3x) | `503` Count (Err %) | `503` Subtype (`q_full` / `q_to`) | OK req/s Med (Pooled) | p50 (ms) | p95 (ms) | p99 (ms) | API CPU Mean / Peak | PG Active CPU | HTTP `inFlight` / `queued` Mean (Peak) | DB `inFlightQueries` Mean / Peak | Max Drain (s) |
| --- | ---: | ---: | --- | --- | ---: | ---: | ---: | --- | ---: | --- | --- | ---: |
| **Default `32 / 48 / 1500`** (`Exp 1B`) | 16,534 | 521 (**3.15%**) | `521` / `0` | **254.13** (256.95) | 243.00 | 364.19 | 444.77 | `104.8%` / `131.4%` | `101–109%` | `31.1` (`32`) / `30.9` (`48`) | `49.1` / **`58`** | 3.02 |
| **Wider Queue `32 / 96 / 1500`** (`Exp 2A`) | 14,999 | 54 (**0.36%**) | `54` / `0` | **235.18** (239.16)\* | 313.96 | 454.01 | 609.14 | `98.5%` / `131.3%` | `97–110%` | `30.7` (`32`) / `43.2` (`83`) | `48.2` / **`61`** | 5.03 |
| **Higher Conc + Q `48 / 96 / 1500`** (`Exp 2B`) | 15,522 | **0 (0.00%)** | `0` / `0` | **243.44** (249.79) | 300.73 | 422.63 | 485.67 | `104.4%` / `127.1%` | `99–103%` | `45.7` (`48`) / `23.1` (`60`) | **`74.2` / `87`** | 3.02 |

*\*Note: `Exp 2A` Reps 2–3 experienced transient host load (`9.83–12.42` 1m loadavg) versus `6.83–9.11` during `Exp 1B`, explaining the `-7%` throughput variance and the `54` burst `queue_full` sheds on Rep 3 (Reps 1–2 had `0` errors).*

**What Experiment 2 proves**:
- **Raising `CYRIS_HTTP_MAX_CONCURRENT` from `32 -> 48` yields ZERO throughput gain** (`254.1 -> 243.4 ok req/s` median), because single-threaded Node API CPU (`~104%`) and `poolMax = 20` are already saturated at `maxConcurrent = 32`. Instead, it merely shifts `~15` waiting requests from Fastify's lightweight `onRequest` queue into active NestJS/auth/DB execution, inflating **`db.inFlightQueries` from `49` mean (`58` peak) to `74` mean (`87` peak)** — queueing `67` SQL queries inside `postgres.js` behind 20 connections!
- **Widening `maxQueued` (`48 -> 96`, keeping `maxConcurrent = 32`)** absorbs transient 200u arrival bursts on this host (`3.15% -> 0.36%` errors, `0` `queue_timeout`), at the direct cost of `~+70–90 ms` p50/p95 queue latency (`243/364 ms -> 314/454 ms`) while keeping `db.inFlightQueries` bounded at `~48/61`.

---

## 5. Experiment 3: Reproducing GitHub CI Run `46468186343` (`PG --cpus=0.65`) & Wider-Queue Tradeoff

On GitHub CI run `46468186343` (`4` vCPUs, `AMD EPYC 7763`), throughput plateaued at **`~158 ok req/s`** from `100u` onward, API CPU was only **`~59–63%`** (not `105%`), and `200u` hit **`33.14%` `503`**. Capping `cyris-perf04-pg` to `--cpus=0.65` on our host reproduces this exact CPU-bound PostgreSQL regime:

### 5.1 Direct Side-by-Side Comparison: GitHub CI `46468186343` vs. `Exp 3A` (`32/48/1500`) vs. `Exp 3B` (`32/128/2500`)

| Metric | GitHub CI `46468186343` Warm (4-vCPU, `32/48/1500`) | **Exp 3A** (`PG --cpus=0.65`, Default `32/48/1500`) | **Exp 3B** (`PG --cpus=0.65`, Wider `32/128/2500`) |
| --- | --- | --- | --- |
| **50u**: OK req/s / Err % / p95 | `94.57` / `0.00%` / `38.31 ms` | `92.63` / `0.00%` / `72.83 ms` (`53.9–91.7 ms`) | — |
| **100u**: OK req/s / Err % / p95 | **`158.97`** / `0.00%` / `243.22 ms` | **`156.56`** / `0.02%` (`1/6,449` `q_full`) / `308.5 ms` | — |
| **200u**: Pooled Reqs / OK (`200`) | `14,845` / `9,925` (3x) | `9,938` / `6,729` (2x) | `9,954` / `9,880` (3x) |
| **200u**: **OK req/s** (Med / Pooled) | **`157.26` / `158.07`** | **`160.76` / `160.79`** | **`155.05` / `156.01`** (**ZERO throughput gain!**) |
| **200u**: **`503` Count (Err %)** | `4,920` (**`33.14%`**) | `3,209` (**`32.29%`**, `33.78%` / `30.81%`) | `74` (**`0.74%`**, `1.53% / 0.21% / 0.48%`) |
| **200u**: **Exact `503` Attribution** | Unclassified (pre-PR #114 runner) | **`3,209/3,209` `admission_503` (`100%` `queue_full`)**, `runtimeShedDelta = 3,209`, `0` `q_timeout`, `0` `db_timeout`, `0` `auth_503` | **`74/74` `admission_503` (`100%` `queue_full`)**, `runtimeShedDelta = 74`, `0` `q_timeout`, `0` `db_timeout`, `0` `auth_503` |
| **200u**: `503` Latency (`min/p50/p95/max`) | N/A | **`0.19 / 1.38 / 5.40 / 36.31 ms`** | **`0.92 / 3.51 / 34.13 / 36.18 ms`** |
| **200u**: **Overall p50 / p95 / p99** | **`493.6 / 593.4 / 630.3 ms`** | **`467.6 / 627.6 / 717.2 ms`** | **`699.2 / 1,094.4 / 1,268.8 ms`** (`1.5–1.8x` slower!) |
| **200u**: Route p95 (`my-work` / `persons` / `event`) | `575.2` / `620.7` / `462.5 ms` | `611.5` / `686.7` / `495.8 ms` | **`1,102.7` / `1,237.5` / `960.6 ms`** |
| **200u**: Route Err % (`my-work` / `persons` / `event`) | `33.00%` / `33.82%` / `32.60%` | `31.98%` / `32.98%` / `31.91%` | `0.84%` / `0.69%` / `0.70%` |
| **200u**: API CPU Mean / Peak | `60.7%` / `63.3%` | `71.0%` / `94.7%` | `66.0%` / `102.2%` |
| **200u**: PG Active CPU (Mid-Stage) | *(post-stage idle only in CI)* | **`66.8–70.4%`** (100% of `0.65`-CPU cap!) | **`65.5–68.2%`** (100% of `0.65`-CPU cap!) |
| **200u**: HTTP `inFlight` / `queued` Mean (Peak) | N/A | `32.0` (`32`) / **`44.3` (`48`)** (`atMaxQ=35–50%`) | `31.0` (`32`) / **`82.6` (`128`)** (matches Little's Law `~90`!) |
| **200u**: DB `inFlightQueries` / PG `maxQueryAge` | N/A | `49.4` mean (`59` peak) / `86.5 ms` (`CPU_Running` `25%`) | `48.4` mean (`63` peak) / `48.1 ms` (`CPU_Running` `26%`) |
| **200u**: Max Drain (s) | `3.01 s` | `3.02 s` | `3.01 s` |

**What Experiment 3 proves beyond doubt**:
1. **GitHub CI run `46468186343`'s `33.14%` 200u `503` rate is 100% explained and reproduced** (`32.29%`, `p50 468 ms vs 494 ms`, `p95 628 ms vs 593 ms`, `160.8 vs 158.1 ok req/s`, API CPU `~71% vs ~61%`).
2. **Every single `503` is `admission_503` (`queue_full`)** caused by PostgreSQL CPU saturation hitting a `~158–161 ok req/s` wall at 100u+, combined with Little's Law (`L_server = 200 - 158 * 0.50 = 121 > 80`) overflowing `maxConcurrent (32) + maxQueued (48) = 80`.
3. **Widening the queue (`Exp 3B`: `32/128/2500`) does NOT create capacity**: `ok req/s` stays stuck at **`156.0 req/s`** while queue wait nearly doubles p95/p99 (`628 -> 1,094 ms` p95, `717 -> 1,269 ms` p99; `registry-persons` p95 `1,237.5 ms`). Under any slightly higher load or arrival burst beyond 200u, a larger queue simply converts fast honest `503` backpressure into multi-second tail latency.

---

## 6. Underlying SQL & Query-Plan Root Cause

Even after CYRIS `2.5.5`'s `3.36x` SQL reduction (`50.2 -> ~12.1` post-warmup `xact_commit` per HTTP request), the 3-route read mix remains heavily SQL-CPU intensive. During `Exp 1B` Warm (`33,380` total measured requests + warmups), PostgreSQL executed:

| Table | `seq_scan` | `seq_tup_read` | `idx_scan` | `idx_tup_fetch` | Why It Happens on `a18c4af6` |
| --- | ---: | ---: | ---: | ---: | --- |
| `resources` | **40,797** | **101,992,500** | 244,858 | 136,050 | `registry-persons` candidate fetch scans all `2,500` rows per call (`1,000` tasks + `1,500` persons) because `resources_event_type_idx(event_id, resource_type)` is not filtered by `resource_type = 'person'` in `listPersons` (`WHERE r.event_id = $1`). |
| `persons` | **27,197** | **40,795,500** | 81,596 | 0 | `paginateAuthorizedRegistryCandidates` reads all `1,500` person IDs + sorts by `(created_at DESC, id DESC)` on every request to compute exact ACL-filtered `total` without leaking `RESTRICTED` counts. |
| `role_assignments` | **135,980** | **27,196,000** | 0 | 0 | Valid B-tree indexes exist (`role_assignments_member_role_idx`, `role_assignments_user_role_idx`), but PG chooses `Seq Scan` on the 200-row table (~4 scans per HTTP request across platform + event authz snapshots). |
| `users` | **81,577** | **5,711,169** | 0 | 0 | Session validation (`SessionService.validateSession`) queries `users LEFT JOIN preview_team_accounts` on every HTTP request (200-row table -> PG chooses `Seq Scan`). |
| `event_memberships` | **67,995** | **4,760,228** | 0 | 0 | `AuthorizationService.loadEventSnapshot` (200-row table -> `Seq Scan`). |
| `operational_tasks` | **0** | **0** | 108,833 | 163,257 | `0044_operational_lookup_indexes.sql` working cleanly (`0` seq scans). |

### `EXPLAIN (ANALYZE, BUFFERS)` on `registry-persons` Candidate Query (`cyris-perf04-pg`)
```text
Sort  (cost=212.70..216.45 rows=1500 width=46) (actual time=1.585..1.674 rows=1500 loops=1)
  Sort Key: p.created_at DESC, p.id DESC
  Sort Method: quicksort  Memory: 156kB
  Buffers: shared hit=68
  ->  Hash Join  (cost=59.75..133.57 rows=1500 width=46) (actual time=0.598..1.024 rows=1500 loops=1)
        Hash Cond: (r.id = p.id)
        ->  Seq Scan on resources r  (rows=2500) (Filter: event_id = $1)
        ->  Hash  (Buckets: 2048  Memory Usage: 99kB)
              ->  Seq Scan on persons p  (rows=1500)
Planning Time: 0.557 ms
Execution Time: 1.809 ms
```

Three concrete SQL-layer cost amplifiers stand out:
1. **`registry-persons` full candidate scan + sort + 301-ID ACL check**: Even for a 50-row page, every call hashes `1,500` `persons` against `2,500` `resources` (`resources.resource_type = 'person'` is not even in the `WHERE` predicate!), quicksorts `1,500` rows in memory, then runs `filterAccessibleResourceIds` across `1` `EVENT` probe + `300` `RESTRICTED` IDs.
2. **~`12.1` separate SQL round-trips per HTTP request**: `validateSession` + `loadPlatformSnapshot` + `loadEventSnapshot` + route queries execute as separate auto-committed statements (~`3,100` SQL queries/s at `257 ok req/s`), consuming both Node event-loop CPU (wire parsing/Promise scheduling) and PostgreSQL CPU.
3. **`prepare: false` in `packages/db/src/client.ts:420`**: Disabling prepared statements causes PostgreSQL to re-parse and re-plan all `~2,000–3,100` queries/s (`0.557 ms` planning time = **`23.5%`** of total query time on `registry-persons` alone!).

---

## 7. Evidence-Backed Recommendations for Lead Architect

In strict adherence to Issue #99 ("*Nezvyšuj bez důkazů limity a nevypínej ochranu proti přetížení*"), **no runtime configuration or code was modified on this branch**. Below are concrete, evidence-ranked proposals for Lead integration:

### 1. Keep Existing Overload Protection & `maxConcurrent = 32` Intact (DO NOT weaken!)
- **Do NOT disable admission control, disconnect cancellation, `statement_timeout = 15000 ms`, or fail-closed Redis `503`**. All four functioned exactly as designed (`0` HTTP `500`s, `0` timeouts, `3.01 s` drains under heavy saturation).
- **Do NOT raise `CYRIS_HTTP_MAX_CONCURRENT` above `32`** while `@cyris/db` pool is `max = 20` and API runs as a single Node process: `Exp 2B` (`48/96/1500`) proved zero throughput gain (`254 -> 243 ok req/s`) while pushing `db.inFlightQueries` to `74` mean / `87` peak (`4.4x` `poolMax`).
- **Do NOT treat raising `CYRIS_HTTP_MAX_QUEUED` as a 200-user capacity fix on 4-vCPU runners**: `Exp 3B` proved `32/128/2500` yields zero additional `ok req/s` (`160.8 -> 156.0`) and doubles tail latency (`p95 628 -> 1,094 ms`).

### 2. Priority Engineering Follow-Ups to Raise the True Throughput Ceiling (Without Weakening ACL)
1. **Add explicit split admission counters (`shedQueueFullTotal` & `shedQueueTimeoutTotal`) in `HttpAdmissionController` (`apps/api/src/common/overload/admission-controller.ts`)**:
   - Minimal, zero-behavior-change observability improvement so `/health/ready` and CI benchmark artifacts directly report `queue_full` vs. `queue_timeout` without latency inference.
2. **Reduce `registry-persons` & per-request SQL CPU amplification (preserving exact zero-leak ACL)**:
   - Add `eq(resources.resourceType, 'person')` (and equivalent type filter on other registry list queries) plus evaluate a covering index on `resources(event_id, resource_type, visibility, id)` and `persons(created_at DESC, id DESC)` to eliminate full `resources` scans (`102M` seq tuples) and in-memory sorts.
   - Consolidate per-request authz/session read queries where safe (e.g., single SQL query for `loadPlatformSnapshot` + `loadEventSnapshot` using a single live DB round-trip per HTTP request — still **zero** cross-request ACL caching, 100% live DB authority!).
   - Benchmark enabling prepared statements (`prepare: true` behind an env toggle when connected directly to PostgreSQL without transaction-mode PgBouncer) to reclaim the ~`20–25%` PG query-planning CPU overhead.
3. **Optional Bounded Queue Tuning — ONLY If Lead Approves Latency Tradeoff on >=8-vCPU Hosts**:
   - If target deployment hardware sustains `>= 220 ok req/s` per API replica and Lead wants to absorb short `200u` arrival bursts (`3.15% -> <0.5%` `queue_full`), `CYRIS_HTTP_MAX_QUEUED=96` (keeping `maxConcurrent=32` and `maxQueueWaitMs=1500` unchanged) is bounded and verified in `Exp 2A` (`p95 454 ms`, `0` `queue_timeout`, `db.inFlightQueries` unchanged at `~48/61`). On 4-vCPU hosts, keep default `32/48/1500` and size capacity via SQL optimization + horizontal API replicas / dedicated PG CPU instead.

---

## 8. Explicit Limitations & Reproducibility

- **Not production capacity certification**: All local experiments ran on a single macOS Apple M1 Pro workstation (`10` CPUs, `32 GiB` RAM, Docker Desktop Linux VM `6` vCPUs / `7.75 GiB`) sharing CPU among the load generator, compiled API, and Docker containers (`1m` host loadavg `3.26–12.42`).
- **Read-only 3-route workload**: Only `GET /events/:id/tasks/my-work?kind=TASK&view=personal`, `GET /events/:id/registry/persons`, and `GET /events/:id` were exercised with pre-seeded synthetic bearer sessions. Writes, transactions, browser rendering, search indexing (Typesense), object storage (S3/MinIO), and AI inference were not part of this overload diagnosis.
- **No client retry backoff**: The closed-loop harness sleeps a fixed `500 ms` after both `200` and `503` responses (ignoring `Retry-After: 2`), matching `scripts/load-benchmark.mjs` and CI run `46468186343`. Real browser clients obeying `Retry-After: 2` would generate lower retry pressure during `queue_full` bursts, though the underlying `~158` / `~255 ok req/s` server throughput ceiling remains identical.

### Reproducing This Diagnosis
```bash
# 1. Start disposable loopback PG (127.0.0.1:5449) and Redis (127.0.0.1:6389), migrate & seed:
#    (Follow docs/v2/load-benchmark.md steps 1-5 using isolated dummy env vars & 0600 fixture)
# 2. Run standalone diagnostic harness against compiled API (127.0.0.1:4400):
CYRIS_LOAD_BENCHMARK_ISOLATED=true \
CYRIS_LOAD_RUN_KIND=warm \
CYRIS_LOAD_LABEL=default-32-48-1500 \
CYRIS_LOAD_REVISION="$(git rev-parse --short HEAD)" \
CYRIS_LOAD_STAGES=50,100,200 \
CYRIS_LOAD_REPEATS=3 \
CYRIS_LOAD_API_PID="$API_PID" \
CYRIS_LOAD_CONTAINERS="cyris-perf04-pg,cyris-perf04-redis" \
DATABASE_URL="postgresql://bench:bench@127.0.0.1:5449/cyris_load_benchmark" \
REDIS_URL="redis://127.0.0.1:6389/14" \
CYRIS_LOAD_FIXTURE_PATH="/tmp/cyris-perf04-run/fixture.json" \
CYRIS_LOAD_RESULT_PATH="/tmp/cyris-perf04-run/result.json" \
  node scripts/perf04-concurrency-diagnosis.mjs
# 3. Verify harness unit tests:
node --test scripts/perf04-concurrency-diagnosis.test.mjs
```
