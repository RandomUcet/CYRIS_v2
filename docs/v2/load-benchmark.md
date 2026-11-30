# Isolated Load Benchmark (CYRIS 2.5.4 Baseline & 2.5.5 Engineering Harness)

This is a read-only HTTP workload against disposable loopback services, **not** production capacity certification. Use a fresh disposable local environment completely separate from any existing CYRIS installation. Never point this tooling at production endpoints, data, or credentials.

## Procedure

1. Start disposable loopback PostgreSQL (`127.0.0.1:5449`, empty database `cyris_load_benchmark`, `pgvector/pgvector:pg16`) and dedicated Redis (`127.0.0.1:6389`, DB `14`, `redis:7-alpine`). Point Typesense, S3/MinIO, SMTP, and CORS env vars to isolated dummy loopback addresses so no `.env` fallback can reach shared or external services. Apply normal schema migrations (`pnpm --filter @cyris/db db:migrate`), and do not seed system/admin/demo data.
2. Export `NODE_ENV=development`, `CYRIS_LOAD_BENCHMARK_ISOLATED=true`, `PORT=4400`, `DATABASE_URL=postgresql://...@127.0.0.1:5449/cyris_load_benchmark`, `REDIS_URL=redis://127.0.0.1:6389/14`, a disposable 32-byte (64-hex-char) `CYRIS_MASTER_KEY`, and `CYRIS_LOAD_FIXTURE_PATH` pointing to a new private file inside a `0700` directory outside the repository.
3. Build workspace packages and the compiled API (`pnpm --filter @cyris/api build`) so measurements exercise the compiled Node runtime rather than watch/ts-node mode.
4. Seed the synthetic dataset:
   `pnpm --filter @cyris/api exec node --import tsx src/scripts/seed-load-benchmark.ts`
   The seed script enforces empty isolated DB/Redis checks, writes the `0600` fixture token file, and runs `ANALYZE` after committing bulk inserts so PostgreSQL planner statistics are deterministic across comparisons.
5. Start the compiled API (`node apps/api/dist/main.js`) bound to `127.0.0.1:4400` and wait for `GET /health` to return `200`. Record its PID (`CYRIS_LOAD_API_PID`) for live CPU/RSS telemetry.
6. Execute **separate Cold and Warm passes** against the same API/DB/Redis instance:
   - **Cold pass** (immediately after boot/seed; cold buffer cache + cold JIT): set `CYRIS_LOAD_RUN_KIND=cold`, `CYRIS_LOAD_REPEATS=1`, `CYRIS_LOAD_STAGE_SECONDS=20`, `CYRIS_LOAD_WARMUP_SECONDS=5`, `CYRIS_LOAD_REVISION` to the exact Git SHA, `DATABASE_URL`, `CYRIS_LOAD_API_PID`, `CYRIS_LOAD_CONTAINERS=cyris-bench-pg,cyris-bench-redis`, and a new `CYRIS_LOAD_RESULT_PATH`, then run `node scripts/load-benchmark.mjs`.
   - **Warm pass** (warmed buffer cache + JIT, multi-repeat repeatability): set `CYRIS_LOAD_RUN_KIND=warm`, `CYRIS_LOAD_REPEATS=3` (default), a new `CYRIS_LOAD_RESULT_PATH`, and run `node scripts/load-benchmark.mjs`.
   - Between every repeat and every concurrency stage, the harness automatically **drains** until `GET /health` returns `200` and `pg_stat_activity` reports `0` active queries on `cyris_load_benchmark` for two consecutive checks (recording exact `drainSeconds`), ensuring queued work never bleeds into the next repeat or pass.
7. Repeat on the same machine, versions, settings, and dataset shape against each candidate revision using a **brand-new** disposable database and Redis instance. Stop the API, remove disposable containers, and delete the private `0600` fixture file afterwards.

## Fixture, Workload Model & Guardrails

- **Dataset**: 200 distinct read-only participant identities (`event.read`, `task.read`, `registry.read` at `EVENT` scope), 1,000 `operational_tasks` (5 assigned per participant), 1,500 fictional `persons` (80% `EVENT`, 20% `RESTRICTED` visibility), and 1 unrelated foreign exercise.
- **Sessions**: temporary synthetic opaque bearer sessions (2h TTL) seeded directly into the empty dedicated Redis DB 14. No user passwords; do not commit, upload, or share the fixture file (`0600` enforced).
- **Workload**: closed-loop GET requests cycling across `my-work` (`/events/:id/tasks/my-work?kind=TASK&view=personal`), `registry-persons` (`/events/:id/registry/persons`), and `event-detail` (`/events/:id`); `500 ms` think time, `10 s` client request timeout, `5 s` warmup + `20 s` measurement per repeat across `[20, 50, 100, 200]` concurrent users (default `CYRIS_LOAD_REPEATS=3` repeats per stage with explicit drain between repeats).
- **Payload compatibility**: preflight verifies `200` on all routes, confirms cross-exercise denial (`403`/`404`), and validates `registry-persons` JSON contains records in either legacy array (`[...]`) or paginated (`{ items, total, hasMore }`) shape without hiding errors.
- **Reporting & Telemetry (`cyris-load-result-v2`)**: p50/p95/p99 latencies include successful (`200`) responses only and **must** be read alongside error rates and HTTP status counts. Every JSON artifact records per-repeat metrics, per-stage median/mean/min/max across repeats, inter-repeat drain seconds, `pg_stat_database`/`pg_stat_user_tables` deltas, host `loadavg`, live 5s-sampled API process `%CPU`/RSS, and end-of-stage container memory/CPU snapshots. The runner exits non-zero if any stage records errors or zero requests.
- **Initial engineering targets (not an existing SLA)**: at `50` concurrent users, target `<1%` error rate and `p95 <= 2,000 ms` across the tested read routes; at `100` and `200` concurrent users, report exact measured results and avoid declaring exercise readiness until targets are agreed and achieved.

---

## CYRIS 2.5.4 Baseline Measurements (2026-11-30, Issue #99 Phase 1)

### Environment & Configuration

| Dimension | Measured Value |
| --- | --- |
| Baseline Revision | `661c7836` (Release CYRIS 2.5.4, includes migrations `0000`–`0044` with `0044_operational_lookup_indexes.sql`, post-seed `ANALYZE`) |
| Host Hardware | Apple M1 Pro, 10 CPUs, 32 GiB RAM, macOS `27.3` (`darwin/arm64`) |
| Host Load Average (1m / 5m / 15m) | Cold: `3.45 / 3.17 / 3.32` -> `4.56 / 3.91 / 3.60`; Warm: `4.56 / 3.91 / 3.60` -> `4.76 / 4.77 / 4.14` (stage range `3.13`–`7.27`) |
| Container Runtime | Docker Desktop `28.4.0` (Linux VM: `6` vCPUs, `7.75 GiB` RAM) |
| Disposable Services | `pgvector/pgvector:pg16` (PostgreSQL `16.15`, `127.0.0.1:5449/cyris_load_benchmark`), `redis:7-alpine` (Redis `7.4.11`, `127.0.0.1:6389/14`) |
| API Runtime | Compiled `@cyris/api` (`node apps/api/dist/main.js`, Node `v22.23.5`, `PORT=4400`, default `@cyris/db` pool `max=20`, `ioredis` interactive command timeout `2000 ms`) |
| Preflight (`registry-persons`) | Shape `array`, `1,208` items, `617,955` bytes (`603.5 KiB`) per response; cross-exercise denial verified |
| Harness Settings | Stages `20, 50, 100, 200`; `5 s` warmup + `20 s` measurement; `500 ms` think time; `10 s` timeout; Cold `1` repeat/stage, Warm `3` repeats/stage; PG `pg_stat_activity` drain between every repeat |

### Cold Pass Results (`661c7836`, 1 repeat/stage)

| Users | Reqs | OK (`200`) | Err % | OK req/s | Overall p50 (ms) | Overall p95 (ms) | Overall p99 (ms) | Drain (s) | PG `xact_commit` | API Peak CPU / RSS |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 20 | 684 | 684 | 0.00% | 33.46 | 61.20 | 247.94 | 277.65 | 3.03 | 31,718 | 55.6% / 442.7 MiB |
| 50 | 1,048 | 1,048 | 0.00% | 51.26 | 541.68 | 965.18 | 1,147.36 | 3.05 | 49,584 | 103.6% / 667.3 MiB |
| 100 | 1,414 | 1,414 | 0.00% | 66.70 | 1,102.23 | 1,986.74 | 2,121.01 | 3.05 | 67,514 | 110.0% / 1,027.4 MiB |
| 200 | 1,571 | 1,571 | 0.00% | 74.96 | 2,147.46 | 4,612.61 | 4,747.70 | 3.06 | 85,202 | 131.1% / 1,501.2 MiB |

#### Cold Pass Per-Route Breakdown

| Users | Route | Reqs | Err % | OK req/s | p50 (ms) | p95 (ms) | p99 (ms) | Mean Bytes |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 20 | `my-work` | 228 | 0.00% | 11.15 | 85.86 | 192.84 | 294.10 | 2,103 |
| 20 | `registry-persons` | 225 | 0.00% | 11.01 | 108.89 | 263.16 | 277.65 | 614,651 |
| 20 | `event-detail` | 231 | 0.00% | 11.30 | 15.02 | 44.46 | 56.85 | 316 |
| 50 | `my-work` | 356 | 0.00% | 17.41 | 653.63 | 1,120.19 | 1,186.14 | 2,104 |
| 50 | `registry-persons` | 353 | 0.00% | 17.26 | 690.96 | 1,002.59 | 1,096.18 | 614,656 |
| 50 | `event-detail` | 339 | 0.00% | 16.58 | 8.29 | 191.74 | 399.79 | 316 |
| 100 | `my-work` | 491 | 0.00% | 23.16 | 1,527.19 | 2,107.71 | 2,169.82 | 2,104 |
| 100 | `registry-persons` | 462 | 0.00% | 21.79 | 1,441.61 | 1,798.06 | 1,852.72 | 614,657 |
| 100 | `event-detail` | 461 | 0.00% | 21.74 | 19.19 | 725.49 | 1,134.50 | 316 |
| 200 | `my-work` | 563 | 0.00% | 26.86 | 3,053.83 | 4,721.01 | 4,752.58 | 2,104 |
| 200 | `registry-persons` | 471 | 0.00% | 22.47 | 3,502.11 | 4,136.63 | 4,161.97 | 614,622 |
| 200 | `event-detail` | 537 | 0.00% | 25.62 | 323.43 | 1,425.14 | 1,532.20 | 316 |

### Warm Pass Results (`661c7836`, 3 repeats/stage)

Each row shows the **median (mean)** across the 3 independent repeats, plus total pooled requests and per-repeat drain durations (every repeat drained cleanly to `0` active PostgreSQL queries in `3.02–3.05 s`).

| Users | Pooled Reqs (3x) | Err % | OK req/s Med (Mean) | OK req/s Range | p50 Med (Mean) ms | p95 Med (Mean) ms | p99 Med (Mean) ms | Max Drain (s) | Per-Repeat PG `xact_commit` | API Peak CPU / RSS |
| ---: | ---: | ---: | --- | --- | --- | --- | --- | ---: | --- | --- |
| 20 | 2,099 | 0.00% | **34.37** (34.21) | 33.61–34.66 | **58.12** (60.96) | **177.25** (181.93) | **245.83** (230.10) | 3.05 | 31,938 / 32,455 / 33,498 | 65.2% / 1,509.7 MiB |
| 50 | 3,149 | 0.00% | **52.09** (50.70) | 47.87–52.13 | **518.78** (533.99) | **913.38** (966.60) | **1,003.08** (1,122.39) | 3.05 | 50,040 / 46,021 / 53,062 | 102.9% / 1,353.9 MiB |
| 100 | 4,255 | 0.00% | **68.94** (68.67) | 67.84–69.23 | **1,083.66** (1,091.99) | **1,946.26** (1,937.23) | **2,085.73** (2,103.20) | 3.04 | 70,521 / 72,073 / 71,710 | 133.8% / 1,352.3 MiB |
| 200 | 4,633 | 0.00% | **69.97** (71.68) | 69.94–75.12 | **2,363.87** (2,353.22) | **4,512.01** (4,504.52) | **4,903.91** (4,874.42) | 3.04 | 83,668 / 82,930 / 82,308 | 162.3% / 1,644.4 MiB |

#### Warm Pass Per-Route Breakdown (3-repeat Medians)

| Users | Route | Pooled Reqs (3x) | Err % | OK req/s Med (Mean) | p50 Med (ms) | p95 Med (ms) | p99 Med (ms) | Mean Bytes |
| ---: | --- | ---: | ---: | --- | ---: | ---: | ---: | ---: |
| 20 | `my-work` | 702 | 0.00% | 11.56 (11.45) | 68.79 | 161.18 | 206.63 | 2,103 |
| 20 | `registry-persons` | 705 | 0.00% | 11.46 (11.49) | 104.28 | 226.86 | 259.72 | 614,651 |
| 20 | `event-detail` | 692 | 0.00% | 11.36 (11.28) | 11.58 | 49.01 | 76.28 | 316 |
| 50 | `my-work` | 1,052 | 0.00% | 16.93 (16.94) | 655.59 | 970.44 | 1,012.65 | 2,104 |
| 50 | `registry-persons` | 1,052 | 0.00% | 17.31 (16.93) | 671.03 | 877.56 | 911.41 | 614,650 |
| 50 | `event-detail` | 1,045 | 0.00% | 17.36 (16.82) | 8.43 | 187.64 | 389.70 | 316 |
| 100 | `my-work` | 1,468 | 0.00% | 23.64 (23.69) | 1,447.37 | **2,065.15** | 2,108.81 | 2,104 |
| 100 | `registry-persons` | 1,367 | 0.00% | 22.03 (22.06) | 1,427.61 | 1,786.48 | 1,823.71 | 614,653 |
| 100 | `event-detail` | 1,420 | 0.00% | 23.16 (22.92) | 29.74 | 620.36 | 1,109.39 | 316 |
| 200 | `my-work` | 1,673 | 0.00% | 25.64 (25.87) | 3,275.58 | **4,897.08** | 4,906.56 | 2,104 |
| 200 | `registry-persons` | 1,433 | 0.00% | 21.97 (22.17) | 3,301.59 | **4,179.10** | 4,219.34 | 614,611 |
| 200 | `event-detail` | 1,527 | 0.00% | 22.76 (23.64) | 318.53 | 1,516.34 | 2,736.77 | 316 |

### PostgreSQL Scan & Transaction Deltas (`pg_stat_database` & `pg_stat_user_tables`)

| Metric / Table | Cold Pass (1x, 4,717 measured reqs) | Warm Pass (3x, 14,136 measured reqs) |
| --- | ---: | ---: |
| `xact_commit` (delta, includes 5s warmups) | **234,018** | **710,224** |
| `xact_rollback` (delta) | 0 | 0 |
| Buffer `cacheHitPct` (`blks_read` / `blks_hit`) | 99.99% (`75` / `1,319,514`) | 100.00% (`0` / `3,824,414`) |
| `tup_returned` (delta) | 46,979,264 | 141,662,998 |
| `operational_tasks` `seq_scan` / `idx_scan` | **0** / 16,396 (`0` seq tup) | **0** / 51,420 (`0` seq tup) |
| `role_assignments` `seq_scan` / `idx_scan` | 97,612 / 0 (`19.52M` seq tup) | 296,214 / 0 (`59.24M` seq tup) |
| `event_memberships` `seq_scan` / `idx_scan` | 48,835 / 8 (`2.79M` seq tup) | 148,103 / 3 (`8.45M` seq tup) |
| `membership_unit_assignments` `seq_scan` / `idx_scan` | 48,759 / 0 | 148,077 / 0 |
| `roles` `seq_scan` / `idx_scan` | 48,787 / 0 | 148,088 / 0 |
| `role_permissions` `seq_scan` / `idx_scan` | 48,787 / 0 | 148,088 / 0 |
| `users` `seq_scan` / `idx_scan` | 21,108 / 0 (`1.20M` seq tup) | 63,866 / 0 (`3.63M` seq tup) |
| `resources` `seq_scan` / `idx_scan` | 8,036 / 28,957 (`20.09M` seq tup) | 24,168 / 89,529 (`60.42M` seq tup) |
| `persons` `seq_scan` / `idx_scan` | 2,009 / 4,018 (`3.01M` seq tup) | 6,042 / 12,084 (`9.06M` seq tup) |
| `resource_assignments` `seq_scan` / `idx_scan` | 8,053 / 0 | 24,526 / 0 |
| `preview_team_accounts` `seq_scan` / `idx_scan` | 6,141 / 0 | 18,470 / 0 |
| `exercise_disruptions` `seq_scan` / `idx_scan` | 4,119 / 0 | 12,514 / 0 |

### Process & Container Resource Usage

| Metric | Boot / Pre-Cold | Cold Pass Peak / End | Warm Pass Peak / End |
| --- | --- | --- | --- |
| API Process `%CPU` (5s live sampling) | 60.0% (startup) | Peak `131.1%`, Mean `61.4%` | Peak `162.3%`, Mean `60.1%` |
| API Process RSS | **`178.6 MiB`** | Peak **`1,501.2 MiB`** / End `1,501.2 MiB` | Peak **`1,644.4 MiB`** / End `1,638.6 MiB` |
| `cyris-bench-pg` Memory (`docker stats` post-stage) | `53.5 MiB` | End `95.4 MiB` | End `95.7 MiB` |
| `cyris-bench-redis` Memory (`docker stats` post-stage) | `9.5 MiB` | End `9.5 MiB` | End `9.6 MiB` |

*(Note: `docker stats --no-stream` runs immediately after each measurement window finishes to avoid perturbing request timing, so container `%CPU` reflects post-stage idle while container memory reflects steady working set; API `%CPU` and RSS are sampled live every 5 seconds during each measurement window.)*

### Baseline Bottleneck Analysis & Key Findings

1. **Clean host vs. PR #97 workstation contention**:
   - In PR #97 (`1d2afed7` / `0044` A/B run), the workstation was under heavy external load (`load avg 16.4–27.8`), causing requests to exceed the `10 s` client timeout at 50–200 users and triggering `184–206 s` drains.
   - On the same machine under healthy host load (`load avg 3.13–7.27`) with `0044` included in `661c7836`, all 4 stages completed with `0.00%` errors and `3.02–3.06 s` drains — demonstrating why **same-host, same-load, drained multi-repeat A/B comparisons** are essential.
   - At `50` users on this unloaded host, baseline `661c7836` records `0.00%` errors and `913.38 ms` warm median p95 (`my-work` `970.44 ms`, `registry-persons` `877.56 ms`), which meets the initial `<= 2,000 ms` 50-user engineering bar under zero contention — **however**, all three structural bottlenecks remain unmistakable at `100–200` users and explain why the system collapses rapidly under heavier host/DB load:
2. **Bottleneck #1 — Severe per-request SQL & authorization amplification**:
   - Even with `0044` eliminating `operational_tasks` sequential scans (`0` seq scans across both passes), the 3-repeat warm pass executed **`710,224` transactions** (~`40` transactions per HTTP request including 5s warmups): `296,214` scans on `role_assignments` (`59.24M` seq tuples), `148,103` on `event_memberships`, `148,088` on `roles` & `role_permissions`, `148,077` on `membership_unit_assignments`, and `63,866` on `users`.
   - This saturates the default `max=20` database pool and caps overall throughput at **`~69–70 ok req/s`**: doubling concurrency from `100` to `200` users yields only **`+1.5%`** median throughput (`68.94 -> 69.97` ok req/s) while more than doubling overall warm p95 from **`1,946.26 ms`** to **`4,512.01 ms`** (`my-work` p95 **`4,897.08 ms`**, already **`2,065.15 ms`** at 100u). Even trivial `event-detail` (`316 B`) degrades `31x` in p95 from `49.01 ms` (20u) to `1,516.34 ms` (200u) due to DB pool and event-loop queueing.
3. **Bottleneck #2 — Unbounded `registry-persons` payload and API memory inflation**:
   - Every `GET /events/:id/registry/persons` returns an unbounded `1,208`-item JSON array averaging **`614.6 KiB`**, reading `60.42M` sequential tuples from `resources` and `9.06M` from `persons` across the warm pass.
   - Repeatedly materializing and serializing `615 KiB` payloads under concurrency drives API process RSS from **`178.6 MiB`** at boot to **`1,501.2 MiB`** in the cold pass and **`1,644.4 MiB`** peak in the warm pass (**`9.2x`** boot RSS) and saturates Node CPU (`162.3%` peak).
4. **Bottleneck #3 — Overload resilience & client-disconnect cancellation**:
   - Although `0` requests timed out at `load avg 3.1–7.3`, the `200`-user p95 (`4.51 s`, `my-work` `4.90 s`) already consumes nearly half the `10 s` client timeout budget; under moderate background load (as in PR #97), uncancelled queued work after client abort still triggers cascading backlog and multi-minute drains.

### Explicit Limitations

- Measurements were collected on a single macOS workstation (`load averages 3.13–7.27`) running the load generator, API server, and Docker Desktop VM (`6` vCPUs / `7.75 GiB` RAM) on the same host.
- Absolute latency and throughput numbers are **not** production capacity claims or exercise-readiness certification and must not be extrapolated to dedicated multi-node production infrastructure.
- This workload covers only 3 read-only GET routes with pre-seeded sessions; it does not test writes, browser rendering, search indexing, object storage, or AI inference.
