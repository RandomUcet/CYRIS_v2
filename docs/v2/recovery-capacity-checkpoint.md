# Sustained mixed-role capacity on recovery tree ee65cf0

The compiled API and worker used the isolated tree `cf0b8d7ae6cffd66a3f83eed11bc3c1933c29acb` recorded in the [recovery ledger](product-recovery-ledger.md). PostgreSQL 17 applied migration 0049 to the existing synthetic load dataset. Redis, Typesense and the S3-compatible store were healthy at readiness. The host had a two-CPU quota. The fixture contains 800 synthetic accounts in four equally weighted profiles, 1,600 actor-owned tasks, 1,500 fictional people and a foreign operation for the authorization preflight.

The existing harness ran two configured 120-second measurement windows at 100 users with a 10-second warmup for each. Read, write and polling pacing were 500 ms, 1 second and 15 seconds. The write budget was 5,000 attempts per measurement. With production admission limits intact, all 20,703 measured requests succeeded. Latency percentiles include successful HTTP responses. The harness separately checked a writer-owned update, denied a read-only write and denied cross-operation access.

| Measured stage | Requests | Errors | p95 | p99 | Outbox drain |
| --- | ---: | ---: | ---: | ---: | --- |
| 100 users, repeat 1 | 10,031 | 0 | 649.22 ms | 1,010.83 ms | 3.03 s |
| 100 users, repeat 2 | 10,672 | 0 | 209.96 ms | 273.10 ms | 3.03 s |
| 100 users, pooled | 20,703 | 0 | 429.59 ms | 641.97 ms | Both repeats drained |
| 200 users, overload | 3,163 | 41 admission HTTP 503s | 501.44 ms | 577.57 ms | 3.03 s |
| 20 users, after overload | 387 | 0 | 105.23 ms | 152.00 ms | 3.04 s |

The first 100-user measurement attempted 4,887 writes and the second reached its 5,000-write cap. Both repeats left zero pending and zero failed outbox items. At 200 users the admission queue shed 41 requests. The same API and worker then served all 387 recovery requests and finished with zero pending and zero failed outbox items. All measurements used synthetic data on this isolated host.

## Reproduce

Run the [standard benchmark setup](load-benchmark.md) on the listed heads with fresh disposable loopback services. Use the API and worker PIDs, fixture and private results path from that procedure. The rehearsal reused the earlier synthetic database and restored its temporary synthetic sessions to a restarted dedicated Redis with their original expiry. The first restart attempt stopped at the authorization preflight when the session cache was empty, before any measurement.

```bash
export CYRIS_LOAD_PROFILE=mixed CYRIS_LOAD_RUN_KIND=warm
export CYRIS_LOAD_THINK_MS=500 CYRIS_LOAD_WRITE_INTERVAL_MS=1000
export CYRIS_LOAD_POLL_INTERVAL_MS=15000 CYRIS_LOAD_MAX_WRITES_PER_PHASE=5000
CYRIS_LOAD_STAGES=100 CYRIS_LOAD_REPEATS=2 CYRIS_LOAD_WARMUP_SECONDS=10 \
  CYRIS_LOAD_STAGE_SECONDS=120 node scripts/load-benchmark.mjs
```

For overload recovery, keep the same processes running, choose a new `CYRIS_LOAD_RESULT_PATH`, and run `CYRIS_LOAD_STAGES=200,20`, `CYRIS_LOAD_REPEATS=1`, `CYRIS_LOAD_WARMUP_SECONDS=5` and `CYRIS_LOAD_STAGE_SECONDS=20`. The runner exits nonzero when it records admission errors, while its result still reports the subsequent recovery and drain.
