# Detailed scenario generation recovery

Objective I and [AI-01](https://github.com/RandomUcet/CYRIS_v2/issues/125). The fixture creates a draft of 18 fictional civic courtyards through an ordinary exercise member with `SCENARIO_MANAGE`. It uses the managed Spark profile with a loopback OpenAI-compatible provider, Redis admission, and PostgreSQL. The provider truncates both requests in the first wave and serves pages of up to nine records after the member resumes.

| Observation | CYRIS 2.6.0 (`56a8746`) | Candidate |
| --- | --- | --- |
| State and prepared count after the first wave | `FAILED/TRUNCATED`, 0 of 18 | `FAILED/TRUNCATED`, 0 of 18 |
| Page size saved after failure | Unset | 9 |
| Internal counters saved after failure | 0 calls, 0 waves, 0 retries | 2 calls, 1 wave, 1 retry |
| Requested page sizes through completion | 18, 9, 18, 9, 9 | 18, 9, 9, 9 |
| Provider runs with `TRUNCATED` provenance | 3 | 2 |
| Final state and prepared count | `COMPLETED`, 18 of 18 | `COMPLETED`, 18 of 18 |
| Final internal counters | 3 calls, 2 waves, 1 retry | 4 calls, 3 waves, 1 retry |

The dispatcher saves the failed wave’s counters and adapted page size under its existing job claim. The draft response continues to expose the structured failure category. The fixture checks that the internal counters and adaptive size stay private.

## Reproduce

Use a migrated, disposable loopback PostgreSQL database and dedicated loopback Redis instance or database. Set `CYRIS_TEST_DATABASE_URL` and `CYRIS_TEST_REDIS_URL` to those fixtures. The test temporarily configures the migrated managed Spark profile and restores it during cleanup.

```bash
pnpm build:packages
CYRIS_TEST_DATABASE_ISOLATED=true NODE_ENV=test \
  TSX_TSCONFIG_PATH="$PWD/tsconfig.tests.json" \
  node --import tsx --test apps/api/src/modules/scenario-data/scenario-wave-recovery.test.ts
```

The evidence covers an exhausted `DETAILED` wave and manual resume with one regular admission slot. Physical Spark and sustained load require separate measurements. [Existing throughput report and hardware runbook](ai01-spark-throughput.md)
