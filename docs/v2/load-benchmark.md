# Isolated Load Benchmark (historical baselines & mixed-role harness)

This harness drives synthetic HTTP workloads against disposable loopback services; it is **not** production capacity certification. Use a fresh isolated local environment, never production endpoints, participant data, or credentials. The seeder creates fresh random IDs and session tokens, but role distribution and task assignment are deterministic.

## Procedure

1. Start disposable loopback PostgreSQL (`127.0.0.1:5449`, empty database `cyris_load_benchmark`, `pgvector/pgvector:pg16`) and dedicated Redis (`127.0.0.1:6389`, DB `14`, `redis:7-alpine`). Point Typesense, S3/MinIO, SMTP, and CORS env vars to isolated dummy loopback addresses so no `.env` fallback can reach shared or external services. Apply normal schema migrations (`pnpm --filter @cyris/db db:migrate`), and do not seed system/admin/demo data.
2. Export `NODE_ENV=development`, `CYRIS_LOAD_BENCHMARK_ISOLATED=true`, `PORT=4400`, `DATABASE_URL=postgresql://...@127.0.0.1:5449/cyris_load_benchmark`, `REDIS_URL=redis://127.0.0.1:6389/14`, a disposable 32-byte (64-hex-char) `CYRIS_MASTER_KEY`, and `CYRIS_LOAD_FIXTURE_PATH` pointing to a new private file inside a `0700` directory outside the repository.
3. Build workspace packages and the compiled API (`pnpm --filter @cyris/api build`) so measurements exercise the compiled Node runtime rather than watch/ts-node mode.
4. Seed the synthetic dataset:
   `pnpm --filter @cyris/api exec node --import tsx src/scripts/seed-load-benchmark.ts`
   The seed script enforces an empty isolated Redis DB and empty PostgreSQL public tables, except for the exact disabled DGX Spark profile row installed by the normal migration; it rejects additional integration rows. It writes the `0600` fixture token file and runs `ANALYZE`. Role counts, permissions, actor/task ownership, and visibility distribution are fixed for repeatable comparisons.
5. Start the compiled API in an isolated container. The API binds `0.0.0.0` inside its container, so publish its host port only as `127.0.0.1:4400:4400`; do not launch the API directly on a network-accessible host interface. Wait for `GET /health` to return `200`. Record the host PID (`docker inspect -f '{{.State.Pid}}' <api-container>`) as `CYRIS_LOAD_API_PID` for process CPU/RSS telemetry.
6. Run a bounded cold pass immediately after starting the API, for example `CYRIS_LOAD_PROFILE=mixed`, `CYRIS_LOAD_RUN_KIND=cold`, `CYRIS_LOAD_REPEATS=1`, and a new `CYRIS_LOAD_RESULT_PATH`. This mode labels the first pass; it does not flush PostgreSQL, OS, or API caches, so do not claim a guaranteed cold cache. For repeatability run the warm profile passes with `CYRIS_LOAD_RUN_KIND=warm`, `CYRIS_LOAD_REPEATS=3` (default), and a distinct result file per profile:
   - `CYRIS_LOAD_PROFILE=mixed` uses the interleaved four-role population.
   - `read`, `write`, `worker`, and `polling` select 200 distinct synthetic actors for that lane. `write` performs bounded, actor-owned task updates. `worker` performs actor-owned task updates that emit the normal search outbox work; provide `CYRIS_LOAD_WORKER_PID` only when the real worker is running against disposable PostgreSQL, Redis, Typesense, and S3/MinIO. Without that PID, the artifact reports outbox backlog but does **not** claim worker CPU or worker throughput.
   - `polling` repeatedly reads My Work at `CYRIS_LOAD_POLL_INTERVAL_MS` (default `15000` ms); this is intentionally a cadence-based client workload, not 200 simultaneous requests.
   - Read requests use `CYRIS_LOAD_THINK_MS` (default `500` ms); writes use `CYRIS_LOAD_WRITE_INTERVAL_MS` (default `1000` ms). Writes are capped at `CYRIS_LOAD_MAX_WRITES_PER_PHASE` (default `2500`, maximum `5000`) in both warmup and measurement to bound synthetic outbox growth; the cap is recorded in each repeat. Stages remain bounded to at most 200 users, 120 seconds, and 10 repeats. Keep the requested stages at `50,100,200` for the acceptance run.
   - Between phases, the runner waits for API health and PostgreSQL query drain. If a worker PID is configured, it also waits for pending/processing outbox rows to drain; failed outbox rows are reported separately and are not hidden.
7. Repeat each genuinely cold comparison on the same machine, versions, settings, and dataset shape using a **brand-new** disposable DB and Redis instance. Stop API/worker processes, remove disposable containers, and delete the private fixture/results after recording the evidence.

## Fixture, Workload Model & Guardrails

- **Dataset**: 800 synthetic accounts (200 each for read-only readers, task writers, outbox-generating workers, and pollers), 1,600 actor-owned `operational_tasks` (2 per account), 1,500 fictional `persons` (80% `EVENT`, 20% `RESTRICTED` visibility), and 1 unrelated foreign exercise.
- **Sessions**: temporary synthetic opaque bearer sessions (2h TTL) seeded directly into the empty dedicated Redis DB 14. No user passwords; do not commit, upload, or share the fixture file (`0600` enforced).
- **Workloads**: `read` cycles My Work, registry persons, and event detail; `write` updates only the current actor's two preseeded task IDs; `worker` updates synthetic tasks to emit real search outbox rows; `polling` uses My Work at the configured polling interval. The mixed role is fixed at 25% per lane. No arbitrary endpoint, task ID, or remote base URL can be supplied by the fixture.
- **Preflight and access control**: verifies `200` on the read routes and writer-owned update, confirms a read-only actor cannot update the task (`403`/`404`), confirms cross-exercise denial (`403`/`404`), and validates registry payload shape without hiding errors.
- **Reporting & Telemetry (`cyris-load-result-v3`)**: successful (`200`)-only p50/p95/p99 latency is reported with status counts, failure categories (including client `timeout` vs. other transport failures), and estimated `queue_full`/`queue_timeout` subtypes. Subtype uses response-time threshold `0.85 × CYRIS_HTTP_MAX_QUEUE_WAIT_MS` (default `1500` ms) because current runtime exposes combined admission sheds; readiness counter deltas are included when exposed. Artifacts include per-role and per-route throughput/latency, PostgreSQL and outbox deltas, worker/API process CPU/RSS when PIDs are supplied, host load, container snapshots, and drain results. The runner exits non-zero if a stage records errors, zero requests, or a failed required drain.
- **Failure interpretation**: `timeout` means a client transport/request timeout; database timeout and auth/Redis unavailable remain separate 503 categories. `queue_full` vs. `queue_timeout` are latency-based estimates unless runtime counters expose exact subtype totals; compare them with `/health/ready` and never present estimates as exact counters.
- **Initial engineering targets (not an existing SLA)**: at `50` concurrent users, target `<1%` error rate and `p95 <= 2,000 ms` across the tested read routes; at `100` and `200` concurrent users, report exact measured results and avoid declaring exercise readiness until targets are agreed and achieved.

---

## Owner-Authorized Mixed-Role Candidate Run (2026-12-01)

This is a bounded diagnostic on the authorized candidate tree at `c35d971198e6d2f60d7a287016456f15e73be189` (based on `integration/26-operations-legal-consolidated` at `df3656b9ba221faf4132c1667c7fdc717185796b`), not production evidence or a capacity certification. The cold artifact’s `gitRevision` is `unspecified`; its harness and fixture files were unchanged in the listed candidate commit. The warm artifact records the exact candidate SHA.

- **Isolation and fixture**: loopback-only host mappings for API `127.0.0.1:4400`, PostgreSQL `127.0.0.1:5449`, and Redis `127.0.0.1:6389`; isolated Docker services, synthetic 800-user / 1,600-task / 1,500-person fixture, Linux x64, Node `22.23.5`, PostgreSQL `16.16`, Redis `7.4.12`, 4 vCPUs (AMD EPYC 7763), 15.6 GiB host RAM. The private fixture and raw `cyris-load-result-v3` artifacts were kept under `/tmp/cyris-load-bench` and were not committed.
- **Cold-labeled pass**: one repeat per stage, `0 s` warmup + `5 s` measurement. A 4-user smoke pass had already run and no caches were flushed; this is explicitly **not** a cold-cache comparison.
- **Warm pass**: three repeats per stage, each `5 s` warmup + `5 s` measurement; zero client think time, `15 s` polling interval, `1 s` write interval, maximum `500` writes per phase. API process samples were enabled. No real worker was started; `worker` profile requests only performed fixture-owned updates and generated pending outbox work.

The commands were run from the repository root with the documented isolated environment, `DATABASE_URL=postgresql://127.0.0.1:5449/cyris_load_benchmark`, `PGUSER=bench`, and an ephemeral local-only `PGPASSWORD`. The cold command used `CYRIS_LOAD_PROFILE=mixed CYRIS_LOAD_RUN_KIND=cold CYRIS_LOAD_REPEATS=1 CYRIS_LOAD_STAGES=50,100,200 CYRIS_LOAD_STAGE_SECONDS=5 CYRIS_LOAD_WARMUP_SECONDS=0 CYRIS_LOAD_THINK_MS=0 CYRIS_LOAD_MAX_WRITES_PER_PHASE=500`. The warm command used the same settings except `CYRIS_LOAD_RUN_KIND=warm CYRIS_LOAD_REPEATS=3 CYRIS_LOAD_WARMUP_SECONDS=5`, and set `CYRIS_LOAD_REVISION=c35d971198e6d2f60d7a287016456f15e73be189`, `CYRIS_LOAD_API_PID` to the disposable API container’s host PID, and `CYRIS_LOAD_CONTAINERS=cyris-bench-pg,cyris-bench-redis,cyris-bench-api`. Both invoked `node scripts/load-benchmark.mjs`; the runner exited non-zero on measured 503s after writing the result artifact, as designed.

All latency percentiles below are calculated from successful HTTP `200` responses only. Warm latency values are pooled across the three measured repeats; warm request rates use the pooled measurement windows.

| Run | Users | Requests (`200` / `503`) | Error rate | Requests/s / successful/s | Successful p50 / p95 / p99 (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Cold-labeled, 1 repeat | 50 | 658 (`658` / `0`) | 0.00% | 39.90 / 39.90 | 122.32 / 476.80 / 606.17 |
| Cold-labeled, 1 repeat | 100 | 636 (`625` / `11`) | 1.73% | 38.26 / 37.60 | 332.18 / 744.71 / 972.49 |
| Cold-labeled, 1 repeat | 200 | 3,806 (`504` / `3,302`) | 86.76% | 230.51 / 30.53 | 710.92 / 1,457.06 / 1,689.86 |
| Warm, 3 repeats | 50 | 2,005 (`2,005` / `0`) | 0.00% | 40.56 / 40.56 | 121.30 / 481.99 / 611.66 |
| Warm, 3 repeats | 100 | 1,877 (`1,877` / `0`) | 0.00% | 37.65 / 37.65 | 330.58 / 723.43 / 977.16 |
| Warm, 3 repeats | 200 | 12,593 (`1,556` / `11,037`) | 87.64% | 254.66 / 31.47 | 720.15 / 1,437.88 / 1,644.37 |

Raw per-repeat samples for the warm 200-user stage:

| Repeat | Requests (`200` / `503`) | Error rate | Requests/s / successful/s | Successful p50 / p95 / p99 (ms) |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 3,780 (`568` / `3,212`) | 84.97% | 229.50 / 34.49 | 667.05 / 1,395.61 / 1,637.95 |
| 2 | 4,913 (`484` / `4,429`) | 90.15% | 296.87 / 29.25 | 766.70 / 1,471.49 / 1,730.23 |
| 3 | 3,900 (`504` / `3,396`) | 87.08% | 237.40 / 30.68 | 753.26 / 1,410.36 / 1,589.52 |

**Measured bottleneck and interpretation**:

- The API’s configured admission limits were `32` concurrent requests, `48` queued requests, and `1,500 ms` maximum queue wait; observed peaks reached `32` in flight and `48` queued. The warm run’s exact combined `http.shedOverloadTotal` counter increased by `23,353` across warmup and measurement traffic. The measured windows alone returned `11,037` HTTP `503` responses at 200 users.
- `queue_full` versus `queue_timeout` is **not** an exact runtime counter on this candidate. The artifact classifies measured sheds as latency-based estimates (`queue_full=11,037`, `queue_timeout=0`); use the `503` status and combined shed counter as the exact evidence.
- The database reported `poolMax=20`, peak instrumented in-flight queries `106`, zero statement timeouts, about `100%` buffer-cache hits, and a clean PostgreSQL query drain (`3.0–3.01 s`) after each repeat. Redis session-unavailable delta was `0`. These signals do not establish PostgreSQL or Redis as the immediate cause of the 200-user HTTP shedding; the in-flight query metric is not a PostgreSQL connection count.
- API process samples during the warm pass reported mean CPU `24.1%`, peak `29.2%`, and peak RSS `408.27 MiB` on the 4-vCPU host. Post-run `docker stats` snapshots were lower/idle (`API 99.25 MiB`, PostgreSQL `94.25 MiB`, Redis `4.50 MiB`), and should not be read as peak usage.
- Pending outbox rows increased from `858` to `5,866` during the warm run (`5,008` added; `0` failed/processed). No worker PID was configured, so these results measure outbox generation, **not** worker throughput, CPU, or drain capacity.
- `GET /health/ready` returned `503`: PostgreSQL and Redis were up, but isolated Typesense and object storage were unavailable (mail was also down but is not a readiness gate). The benchmarked routes completed, but this was not a fully ready multi-service deployment.

**Recommendation**: investigate the admission boundary and burst fairness at 200 users before changing any runtime limits. Re-run after starting isolated Typesense, MinIO, and the actual worker; collect PostgreSQL active-connection/pool-wait data and per-profile results under a healthy readiness check. Do not raise production admission or database limits based on this short diagnostic.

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

---

## Isolated A/B Comparison (2026-11-30, Issue #99 Phase 2): CYRIS 2.5.4 Baseline (`661c7836`) vs. Combined 2.5.5 Candidate

### Candidate Composition & Identical Test Environment

- **Combined Candidate**: `661c7836` + AG-PERF-01 (`35e810b`, request-scoped authorization reuse & My Work query optimization) + AG-PERF-02 (`633c0bf`, bounded zero-leak pagination across all registry list endpoints) + AG-PERF-03 (`92142b1`, bounded HTTP admission `maxConcurrent=32 / maxQueued=48 / maxQueueWaitMs=1500`, disconnect read cancellation, `statement_timeout=15000 ms`, fail-closed HTTP `503` session handling). Zero merge conflicts across all workstreams; zero schema migrations added.
- **Identical Hardware, Services & Settings**: Same Apple M1 Pro host (`macOS 27.3`, Node `v22.23.5`), Docker Desktop `28.4.0` (`6` vCPUs / `7.75 GiB` VM), fresh disposable `pgvector/pgvector:pg16` (PostgreSQL `16.15`, `127.0.0.1:5449/cyris_load_benchmark`) + `redis:7-alpine` (Redis `7.4.11`, `127.0.0.1:6389/14`), migrations `0000`–`0044`, identical historical **read-only** 200-user / 1,000-task / 1,500-person dataset + `ANALYZE`, identical harness settings (`5 s` warmup + `20 s` measurement, `500 ms` think time, `10 s` timeout, Cold `1x`, Warm `3x`, inter-repeat PG `pg_stat_activity` drain). This predates and is not directly comparable to the current 800-user / 1,600-task mixed-role fixture.
- **Host Load Average (Candidate)**: Cold `2.16 / 2.61 / 3.21` -> `4.97 / 3.36 / 3.41`; Warm `4.65 / 3.32 / 3.40` -> `13.02 / 6.04 / 4.42` (transient host load spike to `10.33` during 200u warm repeat #3).
- **Candidate Preflight (`registry-persons`)**: Shape `paginated`, `50` items (`total: 1,208`, `hasMore: true`), `25,651` bytes (`25.0 KiB`) per response vs. Baseline `array`, `1,208` items, `617,955` bytes (`603.5 KiB`) (**`-95.8%` / `24.0x` smaller**).

### Headline Warm Pass A/B Comparison (3-repeat Medians)

| Stage | Metric | Baseline `661c7836` | Combined Candidate | Delta |
| --- | --- | ---: | ---: | --- |
| **20 users** | OK req/s (med / mean) | 34.37 / 34.21 | **36.33** / 36.41 | `+5.7%` (think-time bound) |
| **20 users** | Error rate | 0.00% | **0.00%** | `0` errors |
| **20 users** | Overall p50 / p95 / p99 (ms) | 58.12 / 177.25 / 245.83 | **33.40 / 71.69 / 86.25** | p95 **`-59.6%`** (`2.5x`) |
| **50 users** | OK req/s (med / mean) | 52.09 / 50.70 | **91.64** / 91.29 | **`+75.9%`** (`1.76x`) |
| **50 users** | Error rate | 0.00% | **0.00%** | `0 / 5,626` (meets `<1%`) |
| **50 users** | Overall p50 / p95 / p99 (ms) | 518.78 / 913.38 / 1,003.08 | **31.79 / 71.97 / 90.07** | p95 **`-92.1%`** (`12.7x`) |
| **100 users** | OK req/s (med / mean) | 68.94 / 68.67 | **185.16** / 185.29 | **`+168.6%`** (`2.69x`) |
| **100 users** | Error rate | 0.00% | **0.00%** | `0 / 11,419` errors |
| **100 users** | Overall p50 / p95 / p99 (ms) | 1,083.66 / 1,946.26 / 2,085.73 | **25.16 / 54.18 / 86.19** | p95 **`-97.2%`** (`35.9x`) |
| **200 users** | OK req/s (med / mean) | 69.97 / 71.68 | **275.16** / 274.94 | **`+293.3%`** (`3.93x`) |
| **200 users** | Error rate (HTTP statuses) | 0.00% (`200`: 4,633) | **0.84%** (`200`: 17,056, `503`: 144) | Honest `503` shedding (`0` timeouts, `0` `500`s) |
| **200 users** | Overall p50 / p95 / p99 (ms) | 2,363.87 / 4,512.01 / 4,903.91 | **209.10 / 287.79 / 314.96** | p95 **`-93.6%`** (`15.7x`) |

### Combined Candidate Cold Pass (`1` repeat/stage)

| Users | Reqs | OK (`200`) | `503` Shed | Err % | OK req/s | Overall p50 / p95 / p99 (ms) | `my-work` p95 | `registry-persons` p95 | `event-detail` p95 | Drain (s) | PG `xact_commit` | API Peak CPU / RSS |
| ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
| 20 | 740 | 740 | 0 | 0.00% | 36.40 | 39.06 / 82.27 / 91.78 | 76.18 ms | 90.11 ms | 45.86 ms | 3.05 | 11,085 | 35.3% / 294.2 MiB |
| 50 | 1,866 | 1,866 | 0 | 0.00% | 90.97 | 31.36 / 78.91 / 106.38 | 75.54 ms | 87.95 ms | 43.16 ms | 3.04 | 27,945 | 68.5% / 365.7 MiB |
| 100 | 3,819 | 3,819 | 0 | 0.00% | 186.00 | 23.37 / 47.82 / 67.29 | 44.22 ms | 55.91 ms | 24.70 ms | 3.04 | 56,827 | 100.8% / 370.2 MiB |
| 200 | 5,975 | 5,954 | 21 | 0.35% | 288.73 | 176.82 / 253.47 / 279.77 | 243.21 ms | 267.23 ms | 183.99 ms | 3.05 | 88,466 | 111.2% / 404.4 MiB |

### Combined Candidate Warm Pass (`3` repeats/stage)

| Users | Pooled Reqs (3x) | Err % (`503` count) | OK req/s Med (Mean) | OK req/s Range | p50 Med (ms) | p95 Med (Mean) ms | p99 Med (ms) | Max Drain (s) | Per-Repeat PG `xact_commit` | API Peak CPU / RSS |
| ---: | ---: | ---: | --- | --- | ---: | --- | ---: | ---: | --- | --- |
| 20 | 2,229 | 0.00% (`0`) | **36.33** (36.41) | 36.21–36.70 | 33.40 | **71.69** (73.13) | 86.25 | 3.04 | 11,159 / 11,305 / 11,330 | 34.5% / 206.3 MiB |
| 50 | 5,626 | 0.00% (`0`) | **91.64** (91.29) | 90.34–91.88 | 31.79 | **71.97** (78.78) | 90.07 | 4.05 | 27,968 / 28,259 / 28,817 | 58.3% / 209.6 MiB |
| 100 | 11,419 | 0.00% (`0`) | **185.16** (185.29) | 184.82–185.90 | 25.16 | **54.18** (55.95) | 86.19 | 3.05 | 56,682 / 57,155 / 57,175 | 103.8% / 210.4 MiB |
| 200 | 17,200 | 0.84% (`144` = 22/38/84) | **275.16** (274.94) | 273.32–276.35 | 209.10 | **287.79** (285.50) | 314.96 | 3.05 | 85,478 / 85,580 / 85,207 | 150.0% / 218.8 MiB |

#### Combined Candidate Warm Pass Per-Route Breakdown (3-repeat Medians vs. Baseline p95)

| Users | Route | Pooled Reqs (3x) | Err % (`503`) | OK req/s Med | p50 Med (ms) | p95 Med (ms) | Baseline p95 (ms) | p95 Delta | Mean Bytes (vs. Baseline) |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 20 | `my-work` | 744 | 0.00% | 12.14 | 38.08 | 68.14 | 161.18 | `-57.7%` | 2,103 (2,103) |
| 20 | `registry-persons` | 745 | 0.00% | 12.17 | 53.12 | 81.12 | 226.86 | `-64.2%` | 25,652 (614,651) |
| 20 | `event-detail` | 740 | 0.00% | 12.08 | 18.49 | 39.99 | 49.01 | `-18.4%` | 316 (316) |
| 50 | `my-work` | 1,874 | 0.00% | 30.56 | 35.02 | **69.66** | 970.44 | **`-92.8%`** | 2,104 (2,104) |
| 50 | `registry-persons` | 1,884 | 0.00% | 30.63 | 46.94 | **83.78** | 877.56 | **`-90.5%`** | 25,652 (614,650) |
| 50 | `event-detail` | 1,868 | 0.00% | 30.38 | 18.22 | **37.52** | 187.64 | **`-80.0%`** | 316 (316) |
| 100 | `my-work` | 3,807 | 0.00% | 61.70 | 25.26 | **51.26** | 2,065.15 | **`-97.5%`** | 2,104 (2,104) |
| 100 | `registry-persons` | 3,810 | 0.00% | 61.80 | 35.71 | **62.28** | 1,786.48 | **`-96.5%`** | 25,652 (614,653) |
| 100 | `event-detail` | 3,802 | 0.00% | 61.65 | 12.04 | **30.13** | 620.36 | **`-95.1%`** | 316 (316) |
| 200 | `my-work` | 5,738 | 0.85% (`49`) | 91.82 | 219.00 | **277.90** | 4,897.08 | **`-94.3%`** | 2,104 (2,104) |
| 200 | `registry-persons` | 5,736 | 0.89% (`51`) | 91.72 | 241.30 | **304.16** | 4,179.10 | **`-92.7%`** | 25,652 (614,611) |
| 200 | `event-detail` | 5,726 | 0.77% (`44`) | 91.62 | 151.44 | **215.40** | 1,516.34 | **`-85.8%`** | 316 (316) |

### SQL Efficiency, Memory & Overload Telemetry A/B (Warm Pass, 3x)

| Metric | Baseline `661c7836` Warm | Combined Candidate Warm | Delta |
| --- | ---: | ---: | --- |
| Total Measured HTTP Requests (3x) | 14,136 | **36,474** | **`+158.0%`** (`2.58x` work done) |
| Total `xact_commit` (incl. warmups) | 710,224 | **546,117** | `-23.1%` total for `2.58x` requests |
| **`xact_commit` per measured HTTP req** | **50.24** | **14.97** | **`-70.2%`** (`3.36x` fewer SQL tx/req) |
| `role_assignments` seq scans / measured req | **20.95** (`296,214`) | **4.16** (`151,616`) | **`-80.1%`** (`5.0x` fewer authz scans/req) |
| `event_memberships` seq scans / measured req | **10.48** (`148,103`) | **2.08** (`75,790`) | **`-80.2%`** |
| `operational_tasks` `seq_scan` / `idx_scan` | `0` / 51,420 | `0` / 121,382 | `0` seq scans preserved |
| `resources` `seq_scan` / `idx_scan` | 24,168 / 89,529 | 45,480 / 273,054 | `1.25` vs `1.71` seq scans/req (`-27%` per req) |
| `persons` `seq_scan` / `idx_scan` | 6,042 / 12,084 | 30,317 / 90,966 | `0.83` vs `0.43` seq scans/req (candidate ID scan for exact ACL-filtered `total`) |
| API Process RSS (Boot -> Warm Peak / End) | `178.6` -> **`1,644.4` / `1,638.6 MiB`** | `168.3` -> **`404.7` / `218.1 MiB`** | **`-86.7%`** end RSS (`7.5x` less memory!) |
| `cyris-bench-pg` Memory (post-stage) | `95.7 MiB` | `90.4 MiB` | `-5.5%` |
| `cyris-bench-redis` Memory (post-stage) | `9.6 MiB` | `9.6 MiB` | unchanged |
| `/health/ready` Overload Counters (cumulative Cold+Warm) | N/A | `completed=61,117`, `peakInFlight=32`, `peakQueued=48`, `shedOverloadTotal=317`, `db.timedOut=0`, `redis.sessionUnavailable=0` | Bounded admission verified live |

### Honest Assessment Against Issue #99 Initial Engineering Targets

- **50 concurrent users (Initial engineering target: `<1%` errors, `p95 <= 2,000 ms` on tested reads)**: **ACHIEVED with large headroom** — `0.00%` errors across all `5,626` warm requests (`1,866` cold), warm median p95 **`71.97 ms`** (`my-work` `69.66 ms`, `registry-persons` `83.78 ms`, `event-detail` `37.52 ms`), `91.64 ok req/s` (`+75.9%` vs. baseline).
- **100 concurrent users (Measured result)**: `0.00%` errors across all `11,419` warm requests (`3,819` cold), warm median p95 **`54.18 ms`** (`my-work` `51.26 ms`, `registry-persons` `62.28 ms`), **`185.16 ok req/s`** (`2.69x` baseline, `35.9x` lower p95).
- **200 concurrent users (Measured result)**: **`275.16 ok req/s`** (`3.93x` baseline), warm median p95 **`287.79 ms`** (`15.7x` lower than baseline's `4,512 ms`), API RSS flat at **`218.8 MiB`** (vs. `1,644.4 MiB`), `3.03–3.05 s` clean drains, and **`0.84%` warm pooled error rate** (`0.38% / 0.66% / 1.46%` per repeat; `0.35%` cold) consisting **exclusively** of honest HTTP `503` (`Retry-After: 2`) overload shedding from the bounded `32` concurrent + `48` queued admission cap (`0` client timeouts, `0` HTTP `500`s, `0` DB statement timeouts, `0` Redis failures). Repeat #3 coincided with a host load spike (`10.33`), driving `84` of the `144` `503`s.
- **No exercise-readiness certification claimed**: These isolated read-only loopback measurements demonstrate substantial, reproducible engineering progress across all three bottlenecks, **not** production exercise-readiness certification. Full multi-user exercise readiness still requires agreed production SLAs, write/mixed-workload testing, web/worker/search/storage testing, and dedicated deployment-target sizing.
- **Residual optimization opportunity for future releases**: Because `paginateAuthorizedRegistryCandidates` scans all candidate IDs in an exercise to compute an exact ACL-filtered `total` (avoiding unauthorized count leakage), `persons` sequential scans scale with request volume (`30,317` seq scans across `36,474` warm requests); on much larger registries (10k+ persons per exercise), a covering index on `(event_id, resource_type, visibility)` or keyset pagination without exact `total` could further reduce PostgreSQL tuple reads.
