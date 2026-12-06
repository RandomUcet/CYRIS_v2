# JSOC source investigation acceptance

This change covers the existing tabletop dataset at `/events/<eventId>/jsoc`. The source filter matches the source label of a selected record in the current event. It combines with category, severity and search filters and uses the existing timestamp and record-ID ordering. The server supplies the generation capability used to show EXCON setup guidance and controls. The prepared dataset retains its source label.

The captures are from Chromium on `55b688f`. They contain synthetic event names, accounts and observations only.

| Capture | Viewport | Evidence |
| --- | --- | --- |
| [EXCON in English](jsoc-excon-guide-desktop.png) | 1440 × 1000 | Setup guidance and **Prepare log dataset** |
| [Technical reader in Czech](jsoc-technical-source-desktop.png) | 1440 × 1000 | Reader guidance, source filter, 28 matching DNS records and one date per timestamp |
| [Technical reader in Czech, mobile](jsoc-technical-source-mobile.png) | 390 × 844 | Source filter, clear action and the result count at narrow width |

## Automated reproduction

Use the [local development stack](../local-infrastructure.md) and migrate a disposable PostgreSQL database on loopback. Set `CYRIS_TEST_DATABASE_URL` to that database before running the focused suite.

```sh
pnpm build:packages
CYRIS_TEST_DATABASE_ISOLATED=true NODE_ENV=test TSX_TSCONFIG_PATH="$PWD/tsconfig.tests.json" \
  node --import tsx --test --test-concurrency=1 \
  apps/api/src/regression/jsoc-source-investigation.integration.test.ts \
  apps/api/src/modules/jsoc/jsoc-access-policy.test.ts \
  apps/api/src/modules/jsoc/jsoc-fixture.test.ts \
  apps/web/src/regression/documents-jsoc-workspace.test.mjs
```

The isolated run passed all 11 tests. The PostgreSQL fixture included equal timestamps, a similar prefix, a different case, a different category and a same-source record from another event. A foreign record ID and an absent record ID returned the same empty result. Revoking the reader's active membership denied the subsequent read.

## Browser reproduction

1. Run the stack against the disposable `cyris_jsoc_fixture` database. Create two active tabletop events named **Tabletop communications** and **Other tabletop event**. Set `JSOC_EVENT_A` and `JSOC_EVENT_B` to their respective IDs. In event A, prepare three synthetic accounts with UTC preferences.

   | Account display name | Event A setup |
   | --- | --- |
   | Tabletop EXCON | Active membership and event-scoped `scenario.manage` |
   | Tabletop technical operator | Active membership in an unarchived unit with `technical_operations`, plus event-scoped `forensics.read` |
   | Tabletop member | Active membership and event-scoped `forensics.read` |

2. Seed the 30 synthetic records in event A and the matching source in event B. Run the command once with the disposable fixture database selected.

   ```sh
   psql "$CYRIS_TEST_DATABASE_URL" --set=ON_ERROR_STOP=1 \
     --set="event_a=$JSOC_EVENT_A" --set="event_b=$JSOC_EVENT_B" <<'SQL'
   SELECT current_database() = 'cyris_jsoc_fixture' AS jsoc_disposable_database \gset
   \if :jsoc_disposable_database
   BEGIN;
   INSERT INTO jsoc_synthetic_logs
     (id,event_id,observed_at,category,severity,source,message,source_address,destination_address,scenario)
   SELECT gen_random_uuid(), :'event_a'::uuid,
     TIMESTAMPTZ '2026-12-01 10:00:00+00' + (n - 1) * INTERVAL '1 minute',
     'DNS', 'LOW', 'tabletop-dns-007', 'Tabletop DNS observation ' || LPAD(n::text,2,'0'),
     '192.0.2.15', '198.51.100.8', 'Tabletop communication review'
   FROM generate_series(1,28) n;
   INSERT INTO jsoc_synthetic_logs
     (id,event_id,observed_at,category,severity,source,message,source_address,destination_address,scenario)
   VALUES
     (gen_random_uuid(), :'event_a'::uuid, '2026-12-01 10:29:00+00', 'DNS', 'LOW',
       'tabletop-dns-007-backup', 'Tabletop backup source observation', '192.0.2.15', '198.51.100.8', 'Tabletop communication review'),
     (gen_random_uuid(), :'event_a'::uuid, '2026-12-01 09:59:59+00', 'APPLICATION', 'LOW',
       'tabletop-dns-007', 'Tabletop application observation', '192.0.2.15', '198.51.100.8', 'Tabletop communication review'),
     (gen_random_uuid(), :'event_b'::uuid, '2026-12-01 10:00:00+00', 'DNS', 'LOW',
       'tabletop-dns-007', 'Tabletop foreign observation', '192.0.2.15', '198.51.100.8', 'Tabletop communication review');
   COMMIT;
   \else
   \echo Expected the disposable cyris_jsoc_fixture database
   \endif
   SQL
   ```

3. Use separate browser sessions for the three accounts. Open `/events/<eventA>/jsoc` at both viewports. Expand **Analysis workflow**. EXCON sees setup guidance and **Prepare log dataset**. The technical reader sees the records and analysis guidance. The ordinary member sees the access message and no records.
4. As the reader, open **Tabletop DNS observation 28** and select **Show events from this source**. Confirm 29 matches and four rows on page 2. Choose **DNS** and confirm 28 matches. Select **Clear source filter** and confirm 29 DNS records, including the backup source. Repeat the source action, category filter and clear action in Czech, English, German and Polish.
5. In the authenticated test session, request event A's `GET /events/<eventA>/jsoc/logs?sourceRecordId=<eventBRecordId>`. Expect HTTP 200 and zero records. A malformed record ID returns 400. An anonymous read returns 401. The ordinary member's read and the technical reader's `POST /events/<eventA>/jsoc/generate` both return 403.

Chromium verified the role differences at desktop and mobile widths and the reader controls in all four languages. The running API used isolated PostgreSQL and RFC 5737 documentation addresses throughout.
