# Isolated load benchmark (2.5.4)

This is a read-only HTTP workload against disposable loopback services, **not** production capacity certification. Use a fresh disposable local environment completely separate from any existing CYRIS installation. Never point this tooling at production endpoints, data, or credentials.

## Procedure

1. Start disposable loopback PostgreSQL (`127.0.0.1:5449`, empty database `cyris_load_benchmark`) and dedicated Redis (`127.0.0.1:6389`, DB `14`). Point Typesense, S3/MinIO, and SMTP env vars to isolated dummy/local loopback addresses as well so no `.env` fallback can reach shared or external services. Apply the normal schema migrations (`pnpm --filter @cyris/db db:migrate`), and do not seed system/admin/demo data.
2. Export `NODE_ENV=development`, `CYRIS_LOAD_BENCHMARK_ISOLATED=true`, `PORT=4400`, `DATABASE_URL=postgresql://...@127.0.0.1:5449/cyris_load_benchmark`, `REDIS_URL=redis://127.0.0.1:6389/14`, a disposable 32-byte (64-hex-char) `CYRIS_MASTER_KEY`, and `CYRIS_LOAD_FIXTURE_PATH` pointing to a new private file inside a `0700` directory outside the repository.
3. Build workspace packages and the compiled API (`pnpm --filter @cyris/api build`) so measurements exercise the compiled Node runtime rather than watch/ts-node mode.
4. Seed the synthetic dataset:
   `pnpm --filter @cyris/api exec node --import tsx src/scripts/seed-load-benchmark.ts`
   (or from repo root: `node --import tsx apps/api/src/scripts/seed-load-benchmark.ts`).
   The seed script runs `ANALYZE` after committing the bulk inserts so PostgreSQL planner statistics are deterministic across comparisons.
5. Start the compiled API (`node apps/api/dist/main.js`) bound to `127.0.0.1:4400` and wait for `GET /health` to return `200`.
6. Execute **separate Cold and Warm passes** against the same API/DB/Redis instance:
   - **Cold pass** (fresh Postgres buffer cache + cold Node JIT): set `CYRIS_LOAD_RUN_KIND=cold`, `CYRIS_LOAD_RESULT_PATH` to a new file, `CYRIS_LOAD_REVISION` to the exact Git SHA, and run `node scripts/load-benchmark.mjs`.
   - Wait for any in-flight queries from the 200-user stage to drain (`pg_stat_activity` active count = 0) and record drain duration.
   - **Warm pass** (warmed buffer cache + JIT): set `CYRIS_LOAD_RUN_KIND=warm`, a new `CYRIS_LOAD_RESULT_PATH`, and run `node scripts/load-benchmark.mjs`.
7. Capture API `%CPU`/`RSS`, container CPU/RAM (`docker stats --no-stream`), and PostgreSQL `pg_stat_database` / `pg_stat_user_tables` deltas before and after each pass. The runner JSON reports **host** hardware, not server utilization.
8. Repeat on the same machine, versions, and dataset shape against each candidate revision using a **brand-new** disposable database and Redis instance. Destroy containers and delete the private fixture token file afterwards.

## Fixture & Workload Model

- **Dataset**: 200 distinct read-only participant identities (`event.read`, `task.read`, `registry.read` at `EVENT` scope), 1,000 `operational_tasks` (5 assigned per participant), 1,500 fictional `persons` (80% `EVENT`, 20% `RESTRICTED` visibility), and 1 unrelated foreign exercise.
- **Sessions**: temporary synthetic opaque bearer sessions (2h TTL) seeded directly into the empty dedicated Redis DB 14. No user passwords; do not commit, upload, or share the fixture file (`0600` enforced).
- **Workload**: closed-loop GET requests cycling across `my-work` (`/events/:id/tasks/my-work?kind=TASK&view=personal`), `registry-persons` (`/events/:id/registry/persons`), and `event-detail` (`/events/:id`); 500 ms think time, 10 s client request timeout, 5 s warmup + 30 s measurement per concurrency stage (`20`, `50`, `100`, `200` users).
- **Reporting**: p50/p95/p99 latencies include successful (`200`) responses only and **must** be read alongside error rates and status counts. The runner exits non-zero if any stage records errors.

---

## Isolated A/B Measurements (2026-11-29): Baseline (`1d2afed7`) vs. PR #98 `0044` Indexes

### Environment & Configuration

| Dimension | Measured Value |
| --- | --- |
| Host Hardware | Apple M1 Pro, 10 CPUs, 32 GiB RAM, macOS 27.3 (`darwin/arm64`) |
| Container Runtime | Docker Desktop 28.4.0 (Linux VM: 6 vCPUs, 7.75 GiB RAM) |
| Disposable Services | `pgvector/pgvector:pg16` (PostgreSQL `16.15`, `127.0.0.1:5449`), `redis:7-alpine` (Redis `7.4.11`, `127.0.0.1:6389/14`) |
| API Runtime | Compiled `@cyris/api` (`node apps/api/dist/main.js`, Node `v22.23.5`, `PORT=4400`, default `@cyris/db` `postgres` pool `max=20`, `ioredis` interactive command timeout `2000ms`) |
| Baseline Revision | `1d2afed7` (migrations `0000`–`0043`, post-seed `ANALYZE`) |
| Candidate Revision | `1d2afed7` + exact PR #98 `0044_operational_lookup_indexes.sql` (`origin/integration/254-origin-index-candidate` @ `d40f7be8`, applied read-only into fresh disposable DB, post-seed `ANALYZE`) |
| Host Load Averages (1m) | Baseline cold `19.7 -> 16.7`, Baseline warm `16.4 -> 18.6`; With-0044 cold `17.5 -> 20.3`, With-0044 warm `21.6 -> 27.8` (shared development host; see caveats) |
| Post-Cold Query Drain | Baseline: `184s` before warm pass; With-0044: `206s` before warm pass |

### Cold Run — Overall Summary (`20 / 50 / 100 / 200` Users)

| Stage | Variant | Req | 200 OK | Errors | Err % | OK req/s | p50 (ms) | p95 (ms) | p99 (ms) | Status Counts |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 20u | Baseline (`1d2afed7`) | 112 | 103 | 9 | 8.0% | 2.84 | 5,205.38 | 9,597.16 | 9,884.08 | `200: 103, timeout(0): 9` |
| 20u | With `0044` | 171 | 171 | 0 | 0.0% | 4.99 | 3,213.17 | 7,439.11 | 8,412.42 | `200: 171` |
| 50u | Baseline (`1d2afed7`) | 177 | 76 | 101 | 57.1% | 2.03 | 8,721.04 | 9,961.31 | 9,989.00 | `200: 76, timeout(0): 101` |
| 50u | With `0044` | 183 | 60 | 123 | 67.2% | 1.58 | 6,304.68 | 9,329.33 | 9,987.98 | `200: 60, timeout(0): 123` |
| 100u | Baseline (`1d2afed7`) | 300 | 0 | 300 | 100.0% | 0.00 | n/a | n/a | n/a | `timeout(0): 300` |
| 100u | With `0044` | 300 | 0 | 300 | 100.0% | 0.00 | n/a | n/a | n/a | `timeout(0): 300` |
| 200u | Baseline (`1d2afed7`) | 600 | 0 | 600 | 100.0% | 0.00 | n/a | n/a | n/a | `timeout(0): 600` |
| 200u | With `0044` | 600 | 0 | 600 | 100.0% | 0.00 | n/a | n/a | n/a | `timeout(0): 600` |

### Cold Run — Per-Route Breakdown (20u and 50u; 100u/200u were 100% timeouts on all routes)

| Stage | Route | Variant | Req | OK | Err % | OK req/s | p50 (ms) | p95 (ms) | p99 (ms) | Bytes |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 20u | `my-work` | Baseline | 40 | 31 | 22.5% | 0.85 | 9,116.50 | 9,884.08 | 9,955.15 | 65,209 |
| 20u | `my-work` | With `0044` | 60 | 60 | 0.0% | 1.75 | 5,550.05 | 8,292.46 | 8,452.35 | 126,210 |
| 20u | `registry-persons` | Baseline | 39 | 39 | 0.0% | 1.08 | 5,278.20 | 6,895.96 | 6,912.60 | 23,972,223 |
| 20u | `registry-persons` | With `0044` | 58 | 58 | 0.0% | 1.69 | 2,814.17 | 6,058.60 | 6,110.36 | 35,651,422 |
| 20u | `event-detail` | Baseline | 33 | 33 | 0.0% | 0.91 | 2,243.61 | 4,723.20 | 4,993.19 | 10,428 |
| 20u | `event-detail` | With `0044` | 53 | 53 | 0.0% | 1.55 | 783.23 | 3,901.12 | 3,954.86 | 16,748 |
| 50u | `my-work` | Baseline | 67 | 15 | 77.6% | 0.40 | 9,788.39 | 9,989.00 | 9,989.00 | 31,556 |
| 50u | `my-work` | With `0044` | 50 | 0 | 100.0% | 0.00 | n/a | n/a | n/a | 0 |
| 50u | `registry-persons` | Baseline | 50 | 10 | 80.0% | 0.27 | 9,031.58 | 9,763.19 | 9,763.19 | 6,142,380 |
| 50u | `registry-persons` | With `0044` | 67 | 17 | 74.6% | 0.45 | 8,627.47 | 8,780.83 | 8,780.83 | 10,447,421 |
| 50u | `event-detail` | Baseline | 60 | 51 | 15.0% | 1.36 | 5,935.81 | 9,915.24 | 9,937.80 | 16,116 |
| 50u | `event-detail` | With `0044` | 66 | 43 | 34.8% | 1.14 | 5,284.21 | 9,436.60 | 9,987.98 | 13,588 |

### Warm Run — Overall Summary (`20 / 50 / 100 / 200` Users)

| Stage | Variant | Req | 200 OK | Errors | Err % | OK req/s | p50 (ms) | p95 (ms) | p99 (ms) | Status Counts |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 20u | Baseline (`1d2afed7`) | 116 | 102 | 14 | 12.1% | 3.08 | 3,269.96 | 9,707.25 | 9,916.62 | `200: 102, timeout(0): 14` |
| 20u | With `0044` | 113 | 106 | 7 | 6.2% | 3.09 | 5,249.47 | 9,407.13 | 9,432.67 | `200: 106, timeout(0): 7` |
| 50u | Baseline (`1d2afed7`) | 200 | 68 | 132 | 66.0% | 1.68 | 6,647.76 | 8,431.85 | 9,316.91 | `200: 68, timeout(0): 132` |
| 50u | With `0044` | 150 | 16 | 134 | 89.3% | 0.50 | 9,770.45 | 9,901.74 | 9,901.74 | `200: 16, timeout(0): 134` |
| 100u | Baseline (`1d2afed7`) | 300 | 0 | 300 | 100.0% | 0.00 | n/a | n/a | n/a | `timeout(0): 300` |
| 100u | With `0044` | 330 | 0 | 330 | 100.0% | 0.00 | n/a | n/a | n/a | `timeout(0): 300, 500: 30` |
| 200u | Baseline (`1d2afed7`) | 600 | 0 | 600 | 100.0% | 0.00 | n/a | n/a | n/a | `timeout(0): 600` |
| 200u | With `0044` | 1,200 | 0 | 1,200 | 100.0% | 0.00 | n/a | n/a | n/a | `timeout(0): 400, 500: 800` |

### Warm Run — Per-Route Breakdown (20u and 50u; 100u/200u were 100% errors on all routes)

| Stage | Route | Variant | Req | OK | Err % | OK req/s | p50 (ms) | p95 (ms) | p99 (ms) | Bytes |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 20u | `my-work` | Baseline | 40 | 26 | 35.0% | 0.78 | 9,026.71 | 9,916.62 | 9,947.71 | 54,691 |
| 20u | `my-work` | With `0044` | 40 | 33 | 17.5% | 0.96 | 7,979.05 | 9,432.67 | 9,462.39 | 69,415 |
| 20u | `registry-persons` | Baseline | 43 | 43 | 0.0% | 1.30 | 3,318.09 | 6,746.24 | 7,146.50 | 26,427,523 |
| 20u | `registry-persons` | With `0044` | 40 | 40 | 0.0% | 1.17 | 6,456.14 | 7,876.12 | 9,398.10 | 24,586,048 |
| 20u | `event-detail` | Baseline | 33 | 33 | 0.0% | 1.00 | 1,835.96 | 3,379.48 | 4,367.32 | 10,428 |
| 20u | `event-detail` | With `0044` | 33 | 33 | 0.0% | 0.96 | 1,680.21 | 3,499.95 | 3,830.75 | 10,428 |
| 50u | `my-work` | Baseline | 67 | 0 | 100.0% | 0.00 | n/a | n/a | n/a | 0 |
| 50u | `my-work` | With `0044` | 50 | 0 | 100.0% | 0.00 | n/a | n/a | n/a | 0 |
| 50u | `registry-persons` | Baseline | 67 | 2 | 97.0% | 0.05 | 8,703.27 | 9,316.91 | 9,316.91 | 1,231,782 |
| 50u | `registry-persons` | With `0044` | 50 | 0 | 100.0% | 0.00 | n/a | n/a | n/a | 0 |
| 50u | `event-detail` | Baseline | 66 | 66 | 0.0% | 1.63 | 6,634.03 | 8,005.84 | 8,939.92 | 20,856 |
| 50u | `event-detail` | With `0044` | 50 | 16 | 68.0% | 0.50 | 9,770.45 | 9,901.74 | 9,901.74 | 5,056 |

### Resource Utilization (API Process + Disposable Containers)

| Run | API CPU % (avg / p50 / max) | API RSS MiB (avg / p50 / max) | PG CPU % (avg / p50 / max) | PG Mem MiB (avg / max) | Redis CPU % (avg / max) | Redis Mem MiB (avg / max) |
| --- | --- | --- | --- | --- | --- | --- |
| Baseline Cold | 21.4 / 19.7 / 62.8 | 451.2 / 465.4 / 825.5 | 72.4 / 63.1 / 209.6 | 88.9 / 92.2 | 7.9 / 101.9 | 9.7 / 10.1 |
| Baseline Warm | 22.5 / 17.0 / 85.3 | 615.7 / 382.9 / 1,324.9 | 78.7 / 71.0 / 219.2 | 92.0 / 92.5 | 4.6 / 27.1 | 9.7 / 9.9 |
| With `0044` Cold | 23.3 / 20.6 / 62.5 | 483.1 / 428.5 / 760.8 | 59.2 / 60.0 / 155.1 | 91.3 / 93.2 | 3.3 / 20.6 | 9.6 / 9.8 |
| With `0044` Warm | 16.9 / 14.8 / 66.8 | 466.6 / 310.1 / 1,371.3 | 140.9 / 72.1 / 1,583.8 | 92.9 / 93.5 | 5.6 / 61.9 | 9.7 / 9.9 |

### PostgreSQL Scan & Transaction Deltas (`pg_stat_database` & `pg_stat_user_tables`)

| Metric / Table | Baseline Cold | Baseline Warm | With `0044` Cold | With `0044` Warm |
| --- | ---: | ---: | ---: | ---: |
| `xact_commit` (delta) | 26,717 | 30,436 | 28,065 | 21,270 |
| Buffer `cacheHitPct` (`blks_read` / `blks_hit`) | 99.98% (`41` / `205,722`) | 100.00% (`0` / `188,380`) | 99.98% (`41` / `215,763`) | 100.00% (`0` / `128,987`) |
| `operational_tasks` `seq_scan` / `idx_scan` | **139** / 973 (`139,000` seq tup) | **443** / 3,271 (`443,000` seq tup) | **0** / 1,240 (`0` seq tup) | **0** / 3,192 (`0` seq tup) |
| `role_assignments` `seq_scan` / `idx_scan` | 11,062 / 0 (`2.21M` seq tup) | 11,782 / 0 (`2.36M` seq tup) | 11,789 / 0 (`2.36M` seq tup) | 7,909 / 0 (`1.58M` seq tup) |
| `roles` `seq_scan` / `idx_scan` | 5,232 / 0 | 5,681 / 0 | 5,619 / 0 | 3,841 / 0 |
| `role_permissions` `seq_scan` / `idx_scan` | 5,232 / 0 | 5,681 / 0 | 5,619 / 0 | 3,841 / 0 |
| `event_memberships` `seq_scan` / `idx_scan` | 5,724 / 8 | 5,889 / 8 | 5,748 / 8 | 4,036 / 8 |
| `resources` `seq_scan` / `idx_scan` | 1,148 / 2,348 (`2.87M` seq tup) | 1,186 / 6,157 (`2.97M` seq tup) | 1,259 / 2,574 (`3.15M` seq tup) | 792 / 5,140 (`1.98M` seq tup) |
| `persons` `seq_scan` / `idx_scan` | 340 / 680 (`510K` seq tup) | 348 / 696 (`522K` seq tup) | 357 / 714 (`536K` seq tup) | 236 / 472 (`354K` seq tup) |
| `users` `seq_scan` / `idx_scan` | 3,221 / 0 | 2,819 / 0 | 3,224 / 0 | 2,158 / 0 |

### Bottleneck Analysis & Honest Conclusions

1. **Measured effect of PR #98 `0044` indexes**:
   - `task_event_user_created_idx` completely eliminated sequential scans on `operational_tasks` (`139 -> 0` cold, `443 -> 0` warm; `0` sequential tuples read).
   - In the 20-user cold stage, `with-0044` eliminated all `my-work` timeouts (`22.5% -> 0.0%`), reduced `my-work` p50 from `9,116.50 ms` to `5,550.05 ms` (-39.1%), and raised overall 20-user cold throughput from `2.84` to `4.99` ok req/s.
   - On this 200-user single-exercise dataset, `role_assignments` (200 rows) and `roles` (1 row) occupy only 1–2 heap pages, so PostgreSQL's cost planner still selects Seq Scan (`idx_scan = 0`) even with `0044` applied; those indexes target larger multi-exercise deployments.
   - **Indexes alone do not resolve saturation at 50–200 concurrent users**: both Baseline and With-0044 still suffer 57%–89% error rates at 50 users and 100% failure at 100–200 users.
2. **Primary bottleneck #1 — Per-request authorization SQL amplification on `my-work`**:
   - Each run executed `21,270–30,436` database transactions (`7,909–11,789` scans on `role_assignments` and `4,036–5,889` scans on `event_memberships`). `TasksService.listMyWork()` calls `AuthorizationService.authorize()` / `canUseModule()` repeatedly per request across domains without per-request batching/memoization, saturating the default `max=20` PostgreSQL connection pool once concurrency exceeds ~20 users.
3. **Primary bottleneck #2 — Unbounded `registry-persons` payload and table scans**:
   - `GET /events/:eventId/registry/persons` has no pagination and returns ~1,200+ accessible persons (~615 KiB JSON per response), scanning `resources` (`1.98M–3.15M` sequential tuples read per run) and `persons` (`354K–536K` sequential tuples read per run), and pushing API RSS from `~165 MiB` at boot up to `1,325–1,371 MiB` under backlog.
4. **Primary bottleneck #3 — Uncancelled in-flight work after client timeouts & Redis session timeouts**:
   - When client `fetch()` aborts at 10 s, server-side queries continue queued in the API/DB pool, requiring `184–206 s` to drain after the 200-user stage. Under heavy warm-pass backlog (`with-0044` warm, host load `21.6 -> 27.8`), `ioredis` interactive session reads hit their `2000 ms` `commandTimeout`, producing HTTP `500` (`30` at 100u, `800` at 200u).

### Explicit Limitations

- Measurements were collected on a single loaded macOS workstation (`load averages 16.4–27.8`) running the load generator, API server, and Docker Desktop VM (6 vCPUs / 7.75 GiB RAM) on the same host.
- Absolute latency and throughput numbers are **not** production capacity claims and must not be extrapolated to dedicated multi-node production infrastructure.
- This workload covers only 3 read-only GET routes with pre-seeded sessions; it does not test writes, browser rendering, search indexing, object storage, or AI inference.
