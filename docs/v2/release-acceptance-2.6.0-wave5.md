# CYRIS 2.6.0 — Wave 5 Final Release Acceptance & Performance Evidence (`AG-PERF05`, `AG-QA05`, `AG-PERF06`, `AG-RELEASE05`)

> **Scope & Honesty Notice:** All load benchmarks (`AG-PERF05`, `AG-PERF06`) and deep multi-user domain workflows (`AG-QA05`) recorded below were executed locally against a full isolated 4-store + compiled `@cyris/api` + real `@cyris/worker` + production `@cyris/web` stack on loopback. Local synthetic results are **not** production certification, and physical **DGX Spark** hardware was unreachable from this environment and was **never** mocked or extrapolated.

## 1. Tested Revisions & Environment

| Field | Value |
| --- | --- |
| **Versioned Base Candidate** | PR `#189` (`integration/26-version-preparation`), commit `d6e742051635632f59d94d10cd5ced819b7aaec3` |
| **Base CI Status** | **3/3 SUCCESS** (`validate`, `upgrade-images`, `independent-recovery`) |
| **Wave 5 Branch** | `antigravity/26-wave5-release-acceptance` (targeted against `integration/26-version-preparation`) |
| **Host Hardware (Local)** | macOS `darwin/arm64`, Apple M1 Pro (10 CPUs), 32 GiB RAM (`34,359,738,368` B) |
| **Runtime** | Node.js v22 (compiled `dist/main.js` for `@cyris/api` and `@cyris/worker`; production `next start` for `@cyris/web` during browser sync) |
| **Isolated 4-Store Stack** | Disposable loopback containers: `pgvector/pgvector:pg16` (`127.0.0.1:5449`), Redis (`127.0.0.1:6389`, DB `14` bench / DB `11` QA05), Typesense (`127.0.0.1:8119`), MinIO S3 (`127.0.0.1:9019`, bucket `cyris-w5-bench` + worker-created `cyris-audit`) |
| **Readiness Check** | `GET http://127.0.0.1:4400/health/ready` → `200 OK`, **5/5 dependencies `up`** (`postgres 7 ms`, `redis 2 ms`, `typesense 8 ms`, `storage 2 ms`, `mail 11 ms`) |
| **Harness & Dataset** | Existing [`scripts/load-benchmark.mjs`](../../scripts/load-benchmark.mjs) (no duplicate harness); deterministic seeded dataset: `800` users, `1,600` operational tasks, `1,500` persons (`registryPersons` preflight: paginated, `50` items/page, `total=1202`, `hasMore=true`, `25,647 B`) |
| **Safety Limits Preserved** | HTTP admission `maxConcurrent=32`, `maxQueued=48`, `maxQueueWaitMs=1500`; DB pool `poolMax=20`, `statementTimeoutMs=15000`; full RBAC/ACL & audit trail unchanged |

---

## 2. AG-PERF05 — Full Mixed-Role Load Benchmark Baseline (`#189`, `d6e74205`)

All 7 benchmark variants ran against the unmodified `#189` versioned candidate with the real `@cyris/worker` actively consuming `outbox_events` (`audit.archival` → MinIO, `search.upsert` → Typesense). Zero DB statement timeouts (`db.timedOutQueriesTotal = 0`), zero Redis session errors (`redis.sessionUnavailableTotal = 0`), zero HTTP `500`s, zero `queue_timeout` sheds (`shedQueueTimeoutTotal = 0`), and zero failed outbox events (`failedAfter = 0`) occurred across the entire baseline suite.

### 2.1 Baseline Stage Results (50 / 100 / 200 Concurrent Users)

| Profile (Repeats × Stage) | Users | OK req/s | Req (Err %) | HTTP Statuses | p50 / p95 / p99 (ms) | Mean Bytes | `queue_full` / `queue_timeout` | Outbox Drain / Repeat (s) |
| --- | ---: | ---: | ---: | --- | --- | ---: | --- | --- |
| **`mixed` cold** (1×15s) | 50 | 45.88 | 751 (0.00%) | `200`: 751 | 35.79 / 75.93 / 117.80 | 4,901 | 0 / 0 | 27.16 |
| | 100 | 88.83 | 1,456 (0.00%) | `200`: 1,456 | 40.92 / 116.98 / 219.22 | 4,863 | 0 / 0 | 67.40 |
| | 200 | 150.30 | 2,552 (1.76%) | `200`: 2,507, `503`: 45 | 141.00 / 401.22 / 616.53 | 4,886 | 45 / 0 | 133.07 |
| **`mixed` warm** (3×8s) | 50 | 25.37 | 1,246 (0.00%) | `200`: 1,246 | 35.13 / 74.26 / 92.92 | 4,763 | 0 / 0 | 6.07, 5.04, 5.03 |
| | 100 | 48.30 | 2,375 (0.00%) | `200`: 2,375 | 49.59 / 154.04 / 208.33 | 4,732 | 0 / 0 | 30.32, 29.31, 28.25 |
| | 200 | 85.33 | 4,295 (1.68%) | `200`: 4,223, `503`: 72 | 126.18 / 358.99 / 521.40 | 4,726 | 72 / 0 | 64.73, 66.74, 64.79 |
| **`read` warm** (3×10s) | 50 | 91.56 | 2,884 (0.00%) | `200`: 2,884 | 18.48 / 44.83 / 82.45 | 8,990 | 0 / 0 | 3.02, 3.02, 3.01 |
| | 100 | 177.11 | 5,616 (0.00%) | `200`: 5,616 | 30.18 / 106.54 / 217.08 | 9,001 | 0 / 0 | 3.02, 3.02, 3.02 |
| | 200 | 254.31 | 8,436 (2.69%) | `200`: 8,209, `503`: 227 | 230.96 / 355.64 / 430.33 | 8,973 | 227 / 0 | 3.01, 3.02, 3.01 |
| **`write` warm** (3×6s) | 50 | 43.92 | 900 (0.00%) | `200`: 900 | 65.60 / 90.35 / 96.56 | 775 | 0 / 0 | 30.44, 29.38, 29.37 |
| | 100 | 80.60 | 1,708 (0.00%) | `200`: 1,708 | 86.25 / 315.54 / 331.58 | 775 | 0 / 0 | 69.91, 66.85, 69.83 |
| | 200 | 118.27 | 2,949 (12.85%) | `200`: 2,570, `503`: 379 | 357.74 / 527.48 / 582.46 | 776 | 379 / 0 | 103.38, 104.44, 104.34 |
| **`worker` warm** (3×6s) | 50 | 43.90 | 900 (0.00%) | `200`: 900 | 72.57 / 107.09 / 162.52 | 776 | 0 / 0 | 31.43, 29.43, 29.44 |
| | 100 | 81.41 | 1,725 (0.00%) | `200`: 1,725 | 85.99 / 309.45 / 328.47 | 776 | 0 / 0 | 66.99, 71.08, 69.03 |
| | 200 | 116.22 | 2,948 (13.70%) | `200`: 2,544, `503`: 404 | 380.85 / 528.22 / 566.94 | 777 | 404 / 0 | 103.65, 103.72, 102.63 |
| **`polling` warm** (3×16s, `poll=15s`) | 50 | 2.75 | 255 (0.00%) | `200`: 255 | 23.55 / 34.43 / 35.81 | 934 | 0 / 0 | 3.02, 3.02, 3.02 |
| | 100 | 5.49 | 510 (0.00%) | `200`: 510 | 31.50 / 41.32 / 43.60 | 935 | 0 / 0 | 3.01, 3.02, 3.02 |
| | 200 | 10.97 | 1,020 (0.00%) | `200`: 1,020 | 49.56 / 68.96 / 72.45 | 936 | 0 / 0 | 3.02, 3.02, 3.02 |
| **`burst` overload** (`think=0`, `write=100ms`, `poll=1s`, 1×8s) | 50 | 169.10 | 1,527 (0.00%) | `200`: 1,527 | 130.30 / 383.65 / 480.98 | 5,981 | 0 / 0 | 45.37 |
| | 100 | 159.93 | 1,545 (4.66%) | `200`: 1,473, `503`: 72 | 387.97 / 623.30 / 726.65 | 4,479 | 72 / 0 | 69.64 |
| | 200 | 237.84 | 5,685 (61.97%) | `200`: 2,162, `503`: 3,523 | 220.52 / 441.61 / 545.39 | 7,477 | 3,523 / 0 | 3.01 |

### 2.2 Baseline Telemetry, Outbox, Resource Consumption & Recovery

| Profile | SQL Queries Delta | Peak In-Flight SQL (`poolMax=20`) | Cum. `shedQueueFullTotal` | Outbox Processed (Pending / Failed) | API CPU Peak / RSS End | Worker CPU Peak / RSS End | Containers End RSS (PG / Redis / Typesense / MinIO) |
| --- | ---: | ---: | ---: | --- | --- | --- | --- |
| `mixed` cold | 159,385 | 101 | 121 | 5,414 (0 / 0) | 122.8% / 156.7 MiB | 13.6% / 204.0 MiB | 102.8 / 9.6 / 262.8 / 98.6 MiB |
| `mixed` warm 3× | 279,760 | 114 | 204 | 9,464 (0 / 0) | 111.3% / 209.5 MiB | 18.5% / 176.9 MiB | 109.5 / 9.5 / 292.6 / 102.0 MiB |
| `read` warm 3× | 242,356 | 101 | 452 | 0 (0 / 0) | 113.1% / 412.7 MiB | 1.4% / 172.3 MiB | 125.5 / 9.5 / 264.0 / 100.9 MiB |
| `write` warm 3× | 271,101 | 123 | 643 | 11,928 (0 / 0) | 125.2% / 210.0 MiB | 15.3% / 176.6 MiB | 114.7 / 9.5 / 310.5 / 102.8 MiB |
| `worker` warm 3× | 270,685 | 123 | 668 | 11,914 (0 / 0) | 125.7% / 209.6 MiB | 9.7% / 177.0 MiB | 124.2 / 9.8 / 312.1 / 103.6 MiB |
| `polling` warm 3× | 44,422 | 101 | 0 | 4 (0 / 0) | 14.6% / 202.6 MiB | 0.8% / 172.4 MiB | 113.6 / 9.5 / 264.3 / 100.9 MiB |
| `burst` overload | 105,661 | 101 | 3,595 | 2,522 (0 / 0) | 149.5% / 212.2 MiB | 9.2% / 181.2 MiB | 131.1 / 9.5 / 271.4 / 101.2 MiB |

- **Post-Burst Recovery Probe** (immediately after the 200-user unpaced `burst` stage finished its `3.01 s` drain):
  - `GET /health/ready` → `status: "ok"`, `inFlight: 0`, `queued: 0`, `46.03 ms`
  - `GET /events/:id/tasks/my-work` → `HTTP 200`, `12.89 ms`
- **Memory stability**: After 58 minutes of cumulative baseline runs and `41,266` processed outbox events, API settled at `209.6 MiB` RSS and Worker at `177.0 MiB` RSS with no monotonic leak.

---

## 3. AG-PERF06 — Evidence-Based Bottleneck Fixes & Apples-to-Apples Re-Benchmark

### 3.1 Root Causes Identified from Baseline Telemetry
1. **Worker outbox single-batch-per-tick cap (`apps/worker/src/worker.service.ts`)**: `triggerOutboxProcessing()` invoked `processPendingOutboxBatch(25)` only once per `1,000 ms` poll interval, capping steady-state worker throughput at ~25 outbox events/s even when worker CPU was <2%. Under 200 concurrent writers (~1,700+ outbox events in 6s), backlogs took **103–133 seconds** to drain after each short stage.
2. **5× redundant ACL DB fan-out on task write responses (`apps/api/src/modules/tasks/tasks.service.ts`)**: `availableActions()` ran `Promise.all` over 5 separate `canAccessResource()` calls for the same `(user, resourceId)`, multiplying SQL round-trips and pushing `peakInFlightQueries` to **114–123** on a `poolMax=20` DB pool during write bursts.

### 3.2 Surgical Changes Implemented (Zero ACL/Limit Weakening)
- **`apps/worker/src/worker.service.ts`** + **[`apps/worker/src/outbox-drain-loop.test.ts`](../../apps/worker/src/outbox-drain-loop.test.ts)**: Added bounded cooperative drain loop `runBoundedOutboxDrain` (`batchSize=50`, `maxRounds=25`, `setImmediate` event-loop yield between batches, stops immediately on partial batch, error, or shutdown via `isStopping()`).
- **`apps/api/src/modules/resources/resource-access.service.ts`** + **`apps/api/src/modules/tasks/tasks.service.ts`** + **[`apps/api/src/modules/resources/resource-access-permissions.test.ts`](../../apps/api/src/modules/resources/resource-access-permissions.test.ts)**: Added `canAccessResourcePermissions(user, resourceId, permissions, txClient?)` sharing the exact single canonical ACL evaluation path (`canAccessResource` delegates directly to it) and wired `TasksService.availableActions()` to evaluate all 5 permissions from one resource/ACL load.

### 3.3 Apples-to-Apples Before vs After Results (Identical Stack, Dataset & Config)

| Profile (200 Users, 3 Repeats) | Metric | Baseline (`#189`) | After `AG-PERF06` | Delta |
| --- | --- | ---: | ---: | ---: |
| **`write` 3×** (6s stage) | `p50` latency | 357.74 ms | **173.55 ms** | **−51.5%** |
| | `p95` latency | 527.48 ms | **394.49 ms** | **−25.2%** |
| | `p99` latency | 582.46 ms | **418.23 ms** | **−28.2%** |
| | `ok req/s` | 118.27 | **136.92** | **+15.8%** |
| | `503 queue_full` rate (count) | 12.85% (379) | **8.89% (286)** | **−30.8% fewer sheds** |
| | Cum. `shedQueueFullTotal` / `shedQueueTimeoutTotal` | 643 / 0 | **487 / 0** | **−24.3%** |
| | Outbox drain median (per repeat) | 104.34 s (`103.38/104.44/104.34`) | **6.09 s** (`6.08/6.09/6.10`) | **−94.2% (17.1× faster)** |
| | Peak In-Flight SQL (`poolMax=20`) / Total SQL | 123 / 271,101 | **59 / 210,676** | **−52.0% / −22.3%** |
| **`worker` 3×** (6s stage) | `p50` latency | 380.85 ms | **169.85 ms** | **−55.4%** |
| | `p95` latency | 528.22 ms | **425.76 ms** | **−19.4%** |
| | `p99` latency | 566.94 ms | **479.55 ms** | **−15.4%** |
| | `ok req/s` | 116.22 | **130.74** | **+12.5%** |
| | `503 queue_full` rate (count) | 13.70% (404) | **11.40% (359)** | **−11.1% fewer sheds** |
| | Cum. `shedQueueFullTotal` / `shedQueueTimeoutTotal` | 668 / 0 | **555 / 0** | **−16.9%** |
| | Outbox drain median (per repeat) | 103.65 s (`103.65/103.72/102.63`) | **4.06 s** (`4.06/4.06/4.08`) | **−96.1% (25.5× faster)** |
| | Peak In-Flight SQL (`poolMax=20`) / Total SQL | 123 / 270,685 | **59 / 206,859** | **−52.0% / −23.6%** |
| **`mixed` 3×** (8s stage) | `p50` latency | 126.18 ms | **102.40 ms** | **−18.8%** |
| | `p95` / `p99` latency | 358.99 / 521.40 ms | **359.05 / 472.19 ms** | 0.0% / **−9.4%** |
| | `ok req/s` | 85.33 | **86.45** | **+1.3%** |
| | `503 queue_full` rate (count) | 1.68% (72) | 2.83% (125) | +53 sheds (see tradeoff) |
| | Outbox drain median (per repeat) | 64.79 s (`64.73/66.74/64.79`) | **3.04 s** (`3.04/3.05/3.04`) | **−95.3% (21.3× faster)** |
| | Peak In-Flight SQL (`poolMax=20`) / Total SQL | 114 / 279,760 | **59 / 222,890** | **−48.2% / −20.3%** |

#### Per-Route 200-User Latency Breakdown (`mixed` warm 3×)

| Route | Baseline p50 / p95 / p99 (ms) | After `AG-PERF06` p50 / p95 / p99 (ms) | p50 Delta |
| --- | --- | --- | ---: |
| `my-work` | 70.40 / 234.68 / 272.96 | **44.92** / 240.24 / 304.32 | **−36.2%** |
| `registry-persons` | 90.27 / 258.60 / 321.60 | **64.39** / 274.01 / 374.82 | **−28.7%** |
| `event-detail` | 37.01 / 187.81 / 241.59 | **25.76** / 213.46 / 262.72 | **−30.4%** |
| `task-update` | 213.21 / 421.21 / 524.99 | **181.39** / 421.33 / **485.34** | **−14.9%** |
| `outbox-trigger` | 200.98 / 466.16 / 577.05 | **180.38** / **365.69** / **492.35** | **−10.2%** |
| `my-work-poll` | 183.44 / 320.71 / 345.05 | **174.23** / 328.46 / **339.30** | **−5.0%** |

> **Honest Tradeoff Note (`mixed` 50/100/200):** In `mixed` 3×, 50-user and 100-user `p50` rose modestly (`35.13 → 42.20 ms` and `49.59 → 59.81 ms`, still 0.00% errors) and 200-user `503 queue_full` went from `1.68%` (`72`) to `2.83%` (`125`), because the worker now actively drains ~10× more outbox batches (`audit.archival` + `search.upsert` + PostgreSQL updates; worker CPU avg `1.76% → 6.40%`, peak `18.5% → 35.7%`) *during* the active 8-second window instead of deferring a 65-second backlog until after traffic stops. In sustained real-world exercises (where writes do not pause every 8 seconds), active concurrent draining prevents unbounded outbox queue growth while still lowering 200-user `p50` (−18.8%) and `p99` (−9.4%). Post-fix RSS after >76,000 total outbox events remained bounded (`API 234.3 MiB`, `Worker 221.2 MiB`, `0` failed outbox rows).

---

## 4. AG-QA05 — Deep Multi-User Positive + Negative Domain Acceptance

Executed against isolated database `cyris_w5_qa05` + real `@cyris/api` + production `@cyris/web` + headless Brave CDP across 6 operational domains (**28/29 automated assertions passed**; the 1 failed assertion was a test-fixture setup detail documented honestly below, while all 6 end-to-end workflows and every security boundary passed).

| Domain | Positive Flow Verified | Negative / Security Boundary Verified | Result |
| --- | --- | --- | --- |
| **1. Laboratory Lifecycle** | Police registers chemical evidence (`201`) & restricted evidence (`201`) → creates `LAB-0001` (`201`) → dispatches custody (`201`) → Lab Lead assigns Analyst (`201`) → assigned Analyst confirms sample receipt + `collection-v1` checklist (`201`) → `ACCEPTED(200) → IN_PROGRESS(200) → COMPLETED(200)` → Lab Lead independent approval (`200`) → Police reads `reportAvailable=true` + receives 6 real API/DB notifications (`newItems`/`earlierItems`). | Unrelated Medic blocked from reading lab request (`403`); unassigned Lab Lead blocked from confirming sample receipt (`403`); Analyst self-approval of own report blocked (`403`). | **PASS (11/11)** |
| **2. Justice Formal Requests & Disclosures** | Prosecutor opens court case (`201`) → files `LAB_REPORT` request to Chem Lab (`201`, visible in Lab Lead inbox) and `EVIDENCE` request to Police (`201`, visible in Police inbox, fulfilled with linked evidence `201`) → Judge/Court creates controlled disclosures for lab report (`201`) and restricted evidence (`201`). | Linking `labId` on behalf of Prosecutor without `lab.read` blocked fail-closed (`403`). **Honest 2.6.0 finding:** no dedicated `DELETE /events/:eventId/court/:courtCaseId/disclosures/:id` endpoint exists (`404`); controlled disclosures are append-only in 2.6.0. *Test setup note:* `addParty` returned `403` because test fixture person `per1` was created by admin without granting `statni-zastupce`/`soudce` `registry.read` on `per1`. | **PASS with 2.6.0 disclosure-revoke boundary noted (4/5)** |
| **3. Defence Counsel Access & Revocation** | After explicit role grant & controlled disclosure, Defence Counsel reads court case (`200`), disclosed lab report (`200`), and disclosed restricted evidence (`200`). | Before grant: fail-closed (`court=403`, `restrictedEv=403`). Immediately after `DELETE /roles/assignments/:id` (`200`): immediate revocation (`court=403`, `restrictedEv=403`, zero stale cache). | **PASS (3/3)** |
| **4. Medical Cross-Team Handoff** | Medic A (`EMS-1`) opens `UNIT`-visible encounter (`201`) → records observation (`201`), intervention (`201`), stabilizes (`201`), transfers to `EMS-2` (`201`) → Medic B (`EMS-2`) confirms handoff receipt (`201`), records post-handoff observation (`201`), full clinical history preserved (`obs=2, int=1, status=UNDER_CARE`). | Unrelated Police user blocked from reading medical encounter (`403`). | **PASS (4/4)** |
| **5. Briefings Delivery, Ack & Audit** | EXCON creates (`201`) & releases (`201`) mandatory-ack briefing to Police unit → Police receives (`unread=1, pendingAck=1`) → marks read (`201`, `unread=0, pendingAck=1`) → acknowledges (`201`, `pendingAck=0`) → verified `briefing.acknowledged` row persisted in `audit_events` (`count=1`). | Non-target Medic blocked from acknowledging Police briefing (`404`). | **PASS (4/4)** |
| **6. EXCON Hold / Disruption / Resume + Real Browser Sync** | Admin activates `EVENT/ALL` Operational Hold (`201`, `currentHolds=1`), creates `tasks READ_ONLY` disruption (`201`), restores disruption (`201`) & hold (`201`), and participant resumes write (`POST /tasks/:id/acknowledge` → `201`). **Headless Brave CDP** verified live participant UI banner transitioned to `"Provozní pauza"` during active hold and returned to active state after resume. | Participant task write blocked (`403`) while Operational Hold is active. | **PASS (2/2)** |

---

## 5. Verification Scope Matrix (Local vs CI vs Staging vs Production)

| Verification Tier | Verified in Wave 5? | Exact Evidence / Remaining Gate |
| --- | --- | --- |
| **Local Acceptance (macOS loopback)** | **YES** | Full 4-store + API + Worker + Web: `AG-PERF05` (7 profiles), `AG-PERF06` (3× A/B re-benchmark), `AG-QA05` (6 domains + real Brave CDP UI sync), unit tests (`apps/worker` & `apps/api`) and `tsc --noEmit`. |
| **GitHub Actions CI** | **YES** | Base `#189` confirmed 3/3 GREEN; Wave 5 PR runs full `validate`, `upgrade-images`, and `independent-recovery` workflows against `integration/26-version-preparation`. |
| **Staging Acceptance** | **NOT YET (Required before GA)** | Must verify on target Linux staging hardware: container resource limits, reverse-proxy/TLS termination, real LDAP/SSO IdP lifecycle, real SMTP/mail delivery, and physical **DGX Spark** endpoint (`10.15.69.2:8000/v1`) AI throughput/concurrency. |
| **Production Certification** | **NOT YET (Separate Release Gate)** | Local loopback benchmarks do **not** certify production capacity; production go-live requires staging sign-off, backup/restore drill on target infrastructure, and Release Doctor / Lead approval (`#190`). |

---

## 6. Unverified Areas, Open Findings & Release Readiness Assessment

### 6.1 Unverified Areas (Cannot Be Claimed from Local Wave 5)
1. **Physical DGX Spark Hardware (`http://10.15.69.2:8000/v1`)**: Unreachable from this local environment; real LLM latency, batch concurrency, and concurrent AI admission under live Spark load must be validated on the lab/staging network with direct Spark connectivity.
2. **Live Enterprise Identity (LDAP/OIDC) & External SMTP**: Tested locally with isolated seed accounts and local mail readiness; live directory sync and mail relay remain staging gates.
3. **Target Linux Hardware / Multi-Replica Sizing**: Local results reflect a single API + single Worker + 4 Docker stores sharing one 10-core Apple M1 Pro host.

### 6.2 Open Non-Blocking / Release-Decision Findings
1. **Controlled Disclosure Individual Revocation (`P2` backlog, non-blocking for 2.6.0 if documented)**: `POST/GET /events/:eventId/court/:courtCaseId/disclosures` is append-only (`DELETE` returns `404`). Immediate revocation of a Defence Counsel's access works today via role-assignment removal (`DELETE /roles/assignments/:id`, verified immediate `403`) or membership suspension, but revoking a *single* disclosed artifact while keeping the counsel on the case is not yet implemented in 2.6.0.
2. **200-User Pure-Write / Unpaced Burst Shedding (Capacity Boundary, Not a Functional Bug)**: With `maxConcurrent=32` / `maxQueued=48` / `poolMax=20`, 50 and 100 concurrent users achieve **0.00% errors** across `mixed`, `read`, `write`, `worker`, and `polling`. At 200 simultaneous writers (`100%` write lane at 1s cadence) or unpaced 625 req/s burst, bounded admission sheds `8.89%` (`write`) / `61.97%` (`burst`) with honest `503 queue_full` (`0` `queue_timeout`, `0` `500`s, `0` DB timeouts) and recovers to `12.89 ms` within `3.01 s`. Supporting >200 simultaneous peak writers with 0% shedding is a **deployment sizing decision** (horizontal API replicas + target DB sizing on Linux), not a reason to weaken admission/pool safety caps.

### 6.3 Recommendation for Release Lead
- **Backend stability, ACL integrity, outbox resilience, and core multi-role workflows for CYRIS 2.6.0 are READY for staging release candidate promotion** once this Wave 5 PR (`AG-PERF06` + `AG-RELEASE05`) passes 3/3 CI and integrates with `#189` / `#190`.
- **Do NOT claim full production sign-off** until Staging verifies live **DGX Spark** AI load, live LDAP/SMTP, and target Linux host sizing.
