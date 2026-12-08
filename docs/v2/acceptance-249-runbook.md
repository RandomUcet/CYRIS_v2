# CYRIS 2.7.0 — Practical Acceptance (#249) & Polygon Deployment Readiness Runbook

> **Frozen 2.7.0 Release Candidate:** PR `#226` (`integration/27-product-recovery-consolidated`), exact SHA `4154c7681b1db2ad17ccf091fb95bf97cf8165c9`, hosted CI [`47948562638`](https://github.com/RandomUcet/CYRIS_v2/actions/runs/47948562638) (3/3 PASS).
> **Post-Recovery Maintenance Branch:** `ag/271-acceptance-and-maintenance` (reproducible `#249` harness, runbooks, and `2.7.1` backlog — does **not** alter frozen `2.7.0` PR `#226`).
> **Scope Boundary:** This runbook strictly separates **isolated loopback acceptance evidence** (fictional `.invalid` accounts, disposable Docker containers, Mailpit capture) from **external Polygon / DGX Spark / owner acceptance** that cannot be verified in isolated CI or local containers.

---

## 1. Practical Product Acceptance (#249) — Reproducible Isolated Harness

### 1.1 Artifacts & Fixtures

- **Czech multi-role fictional fixture:** [`scripts/acceptance-249-fixture.ts`](../../scripts/acceptance-249-fixture.ts)
  - Hard-guards isolated execution: requires `CYRIS_TEST_DATABASE_ISOLATED=true`, loopback `DATABASE_URL` targeting `/cyris_acceptance_249`, and an empty database (`events` and `users` empty).
  - Seeds Czech primary locale (`default_locale = 'cs'`, `user_preferences.locale = 'cs'`) across `Operace Morava 2027` (active), `Operace Vltava 2026` (archived), and `Operace Labe 2027` (unrelated active event for negative cross-event checks).
  - Seeds 14 fictional `@example.invalid` personas spanning canonical units and roles, including two distinct users named `Jan Novák` (`acc-participant@example.invalid` and `acc-participant-2@example.invalid`) for duplicate-name disambiguation checks.
  - Seeds an active 2-version Czech statutory corpus snapshot (`40/2009 Sb.` Trestní zákoník: `§ 230` effective `2020-01-01..2025-01-01` and `2025-01-01..null`, `§ 231`, `§ 205`), a post-restore `QUARANTINED` outbound dispatch, investigative case + incident + digital/physical evidence, 56 accessible + 2 decoy medical transfer locations (pushing `FN Brno – urgentní příjem` past page 1 of 50), a court case, an evaluation objective + criterion, and JSOC synthetic logs.
- **Real-Chromium Czech workflow-completion runner:** [`scripts/acceptance-249-walkthrough.mjs`](../../scripts/acceptance-249-walkthrough.mjs)
  - Executes actual state mutations, cross-role handoffs, print-view checks, negative ACL checks, Mailpit SMTP capture verification, and 390px mobile zero-overflow checks across all 12 rows of `#249`.
  - Never sends external email; outbound SMTP runs exclusively in `SMTP_MODE=capture` targeting loopback Mailpit with `SMTP_TEST_RECIPIENT=capture-sink@example.invalid`.

### 1.2 Reproducible Isolated Execution Procedure

```bash
set -euo pipefail

# 1. Start disposable loopback dependencies (PostgreSQL, Redis, Typesense, S3, Mailpit)
docker run -d --name cyris-acc249-pg -p 127.0.0.1:15449:5432 \
  -e POSTGRES_USER=cyris -e POSTGRES_PASSWORD=cyris-acc-pass -e POSTGRES_DB=cyris_acceptance_249 \
  postgres:16-alpine
docker run -d --name cyris-acc249-redis -p 127.0.0.1:16399:6379 redis:7-alpine
docker run -d --name cyris-acc249-ts -p 127.0.0.1:18119:8108 \
  typesense/typesense:27.1 --data-dir /tmp --api-key=cyris-acc-ts-key --enable-cors
docker run -d --name cyris-acc249-s3 -p 127.0.0.1:19019:9000 \
  -e MINIO_ROOT_USER=cyris-test-only -e MINIO_ROOT_PASSWORD=local-ci-storage-only \
  pgsty/silo:latest server /data
docker run -d --name cyris-acc249-mail -p 127.0.0.1:11029:1025 -p 127.0.0.1:18029:8025 \
  axllent/mailpit:latest

# Create S3 bucket cyris-uploads
docker run --rm --entrypoint sh pgsty/mc:latest -c \
  "mc alias set local http://host.docker.internal:19019 cyris-test-only local-ci-storage-only && mc mb --ignore-existing local/cyris-uploads"

# 2. Export isolated runtime configuration
export NODE_ENV=development
export CYRIS_VERSION="$(cat VERSION)"
export POSTGRES_PASSWORD="cyris-acc-pass"
export DATABASE_URL="postgresql://cyris:cyris-acc-pass@127.0.0.1:15449/cyris_acceptance_249"
export REDIS_URL="redis://127.0.0.1:16399"
export TYPESENSE_HOST="127.0.0.1" TYPESENSE_PORT="18119" TYPESENSE_PROTOCOL="http" TYPESENSE_API_KEY="cyris-acc-ts-key"
export S3_ENDPOINT="http://127.0.0.1:19019" S3_REGION="us-east-1" S3_ACCESS_KEY="cyris-test-only" S3_SECRET_KEY="local-ci-storage-only" S3_BUCKET="cyris-uploads" S3_FORCE_PATH_STYLE="true"
export SESSION_SECRET="$(openssl rand -hex 32)"
export CYRIS_MASTER_KEY="$(openssl rand -hex 32)"
export PORT="4000" PUBLIC_WEB_URL="http://127.0.0.1:3000"
export SMTP_MODE="capture" SMTP_HOST="127.0.0.1" SMTP_PORT="11029"
export SMTP_FROM="cyris-acc249@example.invalid" SMTP_FROM_NAME="CYRIS Akceptace 249"
export SMTP_TEST_RECIPIENT="capture-sink@example.invalid" SMTP_NOTIFICATIONS_ENABLED="true"
export CYRIS_TEST_DATABASE_ISOLATED="true"
export CYRIS_ACCEPTANCE_FIXTURE_PATH="/tmp/cyris-acc249/fixture.json"
export CYRIS_ACCEPTANCE_FIXTURE_PASSWORD="$(openssl rand -hex 24)"
export CYRIS_ACCEPTANCE_ARTIFACTS_DIR="/tmp/cyris-acc249/artifacts"
export CYRIS_ACCEPTANCE_MAILPIT_API="http://127.0.0.1:18029/api/v1/messages"
export CYRIS_BROWSER_PLAYWRIGHT_PATH="/path/to/playwright/index.mjs"

# 3. Build, migrate, seed, start compiled API + Web, reindex Typesense, and execute walkthrough
pnpm build
pnpm db:migrate
pnpm exec tsx scripts/acceptance-249-fixture.ts
node apps/api/dist/main.js &
node apps/web/node_modules/next/dist/bin/next start apps/web -p 3000 -H 127.0.0.1 &
node apps/api/dist/scripts/search-reindex.js
node scripts/acceptance-249-walkthrough.mjs
```

### 1.3 Live Isolated `#249` Walkthrough Results (Czech Primary UI)

| #249 Row | Scope | Isolated Result | Verified Completed Workflow Evidence |
| --- | --- | --- | --- |
| **ROW-01** (`#201`, `UX-23`) | Participant & team-leader workflows (cs) | **PASS** | `MORAVA-T01` assigned by BPS lead -> acknowledged -> started -> completed by `Jan Novák` -> Czech completion note verified on team leader's view; zero `/admin` or `/excon` sidebar leakage; foreign event `/tasks/my-work` denied (`403`). |
| **ROW-02** (`LIVE-01`, `UX-26`) | Legal Information System & grounded AI | **PASS** *(after `2.7.1` fix)* | TOC (`Osnova předpisu`), bounded corpus notice, `<mark>` search highlight, `§ 230` `2020-01-01` vs `2025-01-01` diff, saved note attached to `CASE-MORAVA-001`, honest `503` without DGX Spark. **Defect caught on `4154c76`:** canonical `team-bps-operator` (`UNIT`/`OWN`-scoped `CASE_UPDATE`) received `403` when attaching notes; fixed on `ag/271-acceptance-and-maintenance` with unit regression test (`5/5 PASS`). |
| **ROW-03** (`LIVE-02`, `LIVE-03`) | Internal Communications & outbound email | **PASS** | Inline draft create -> edit -> send -> independent recipient read; seeded `QUARANTINED` dispatch reconciled with Czech operator note; live outbound email accepted and captured by Mailpit (`id=3Cnq0eGK6crfdPl2yt6xH1`); ordinary `team-member` denied (`403`) on outbound dispatch. |
| **ROW-04** (`UX-22`, `UX-30`) | Forensics workflow | **PASS** | BPS request (`FOR-0001`) -> analyst sees limited manifest (`403` on raw `/evidence/:id`) -> accept -> start -> report -> complete (draft hidden from requester; self-approve `403`) -> lead approve -> requester print view shows approved conclusion. |
| **ROW-05** (`UX-21`, `UX-23`) | Laboratory workflow | **PASS** | BPS request (`LAB-0001`) -> analyst accept -> start -> protocol/findings -> complete (draft hidden from requester; self-approve `403`) -> lab lead approve -> requester print view shows approved conclusion. |
| **ROW-06** (`#229–#234`) | Medical intake & clinical care | **PASS** | Medic intake -> triage (`MINOR`) -> clinical observation (`SPO2 99%`) -> paginated destination picker (`56` accessible, excluding restricted/foreign decoys; `q=urgentní` returns only `FN Brno – urgentní příjem`) -> transfer (`TRANSFERRED`) -> Czech print sheet with `SIMULACE / EXERCISE ONLY`; medic denied `/registry/persons` (`403`); non-medic denied detail (`403`) and print view leaks zero clinical text. |
| **ROW-07** (`UX-29`) | Judicial workflow & disclosure | **PASS** | Prosecutor cannot issue judicial decisions (`403`); prosecutor grants disclosure of secured `EV-MORAVA-USB` to judge -> judge issues `INTERLOCUTORY_ORDER` & opens Czech print sheet -> prosecutor individually revokes disclosure (`revokedAt` recorded); unrelated participant denied (`403`). |
| **ROW-08** (`UX-24`, `UX-27`) | EXCON, operational pause & JSOC | **PASS** | EXCON overview & availability (`Provozní pauza`), live operational hold create -> UI visible -> restore (`active: false`); JSOC synthetic telemetry visible (`fw-morava-edge`, `edr-dispecink-01`). |
| **ROW-09** (`#219`, `#241`) | Scenario data preparation | **PASS** | Czech `Zobrazit náhled` generates preview cleanly (`Zveřejnit v registru` available) without writing unapproved batches; `#generation-history` rendered cleanly. |
| **ROW-10** (`UX-25`) | Evaluation & After-Action Report | **PASS** | Evaluator records observation (`score=9`, `EXCEEDED`) linked to `OBJ-MORAVA-01` and `CASE-MORAVA-001`; rendered on `/evaluation/after-action`. |
| **ROW-11** (`UX-28`) | Support desk | **PASS** | Participant opens ticket -> EXCON loads revision, assigns, replies in Czech, resolves -> participant verifies `RESOLVED` status and reply text. |
| **ROW-12** (`UX-27`, `UX-28`, `SEC-UX-01`) | Admin, roster, AI Spark & 390px mobile | **PASS** *(isolated)* / **EXTERNAL_INFRA_REQUIRED** *(TLS/Spark)* | Duplicate `Jan Novák` accounts disambiguated by email in `/admin/users`; AI Spark page reports honest unconfigured state; 390px mobile overflow `0px` across `/admin`, `/legal-library`, `/communications`; `0` uncaught browser errors. |

---

## 2. Deployment Readiness — Audit of Release & Operator Scripts

Audited live on frozen `4154c76`:
- `.github/workflows/release.yml`
- `deploy/install.sh`
- `deploy/compose.prod.yml`
- `deploy/cyris.env.template`
- `deploy/cyrisctl` (`cmd_self_update`, `cmd_update`, `validate_compose_refresh`, `cmd_backup`, `cmd_restore`, `RESTORE_EMAIL_QUARANTINE`)
- `deploy/configure-ldap-ca.sh`, `deploy/configure-web-dns.sh`, `deploy/check-ldap-login.mjs`

### Key Verified Mechanics & Guardrails

1. **Automated Release Publication Trigger (`.github/workflows/release.yml`):**
   - Merging PR `#226` into `main` modifies `deploy/VERSION` (`2.7.0`), which **automatically triggers** `.github/workflows/release.yml`.
   - `release.yml` first runs the full reusable `ci.yml` (`validate`, `upgrade-images`, `independent-recovery`), then builds and pushes multi-arch (`linux/amd64`, `linux/arm64`) GHCR images (`api`, `worker`, `web`), verifies manifest digests and both architectures, emits `release-manifest.json` (SHA-256 + image digest manifest; note: **not** cryptographically signed — verify release authenticity via GitHub provenance/release digest), packages `cyris-ubuntu.tar.gz`, and uploads 5 release assets: `release-manifest.json`, `cyris-ubuntu.tar.gz`, `cyrisctl`, `install.sh`, and `compose.prod.yml`.
2. **Critical Upgrade Sequencing (`cyrisctl self-update` FIRST):**
   - An existing Polygon host running `v2.6.0` has the `v2.6.0` `/opt/cyris/bin/cyrisctl` binary, which **predates** the `2.7.0` `RESTORE_EMAIL_QUARANTINE` SQL step in `cmd_restore`.
   - Therefore, once `v2.7.0` is published as the latest GitHub release, the operator **MUST run `sudo cyrisctl self-update` BEFORE `sudo cyrisctl update --version 2.7.0 --refresh-compose`**.
   - `cmd_self_update` downloads `release-manifest.json`, validates SHA-256 checksums, syntax-checks the downloaded `cyrisctl` with `python3 -m py_compile`, and atomically swaps `/opt/cyris/bin/cyrisctl` (`0755`). *(Limitation noted for `2.7.1`: `cmd_self_update` currently has no `--version` flag and always targets the latest release.)*
3. **Production Compose Delta (`v2.6.0 -> v2.7.0`) & `--refresh-compose` Safety:**
   - `deploy/compose.prod.yml` in `2.7.0` adds **7 new `api` environment mappings**:
     - `SMTP_MODE: ${SMTP_MODE:-disabled}`
     - `SMTP_USER: ${SMTP_USER:-}`
     - `SMTP_PASSWORD: ${SMTP_PASSWORD:-}`
     - `SMTP_FROM: ${SMTP_FROM:-}`
     - `SMTP_FROM_NAME: ${SMTP_FROM_NAME:-CYRIS}`
     - `SMTP_NOTIFICATIONS_ENABLED: ${SMTP_NOTIFICATIONS_ENABLED:-false}`
     - `SMTP_TEST_RECIPIENT: ${SMTP_TEST_RECIPIENT:-}`
   - It removes 2 unused `SMTP_HOST`/`SMTP_PORT` mappings from `worker`.
   - `validate_compose_refresh` in `deploy/cyrisctl` preserves top-level `name`, `networks`, `volumes`, `secrets`, `configs`, and all non-app infrastructure services (`postgres`, `redis`, `minio`, `typesense`, `caddy`), and preserves LDAP extra CA mount (`/etc/cyris/api-ca:/run/cyris-ca:ro`) and `CYRIS_API_EXTRA_CA_CERTS`.
   - **Operator check before `--refresh-compose`:** Because `validate_compose_refresh` only guards infrastructure services and top-level keys (not custom edits inside `api`/`worker`/`web`), operators with local overrides in `api`/`worker`/`web` must diff `/opt/cyris/docker-compose.yml` against the `2.7.0` `compose.prod.yml` before running `--refresh-compose`.
4. **Stopped-Writer Snapshot & Failed-Migration Rollback (`&& sudo cyrisctl start`):**
   - `cyrisctl update` automatically stops `APP_SERVICES` (`api`, `worker`, `web`), creates a stopped-writer recovery backup, runs `db-migrate.js`, and restarts the stack.
   - Operators must record the **exact stopped-writer snapshot path** printed by `cyrisctl update` (a manual `cyrisctl backup` beforehand is a safety net, not a replacement for the stopped-writer snapshot).
   - If migration or startup fails while `APP_SERVICES` are stopped, `cyrisctl restore` only restarts services that were running when restore began (`running_services()`). Operators **MUST** execute:
     ```bash
     sudo cyrisctl restore "$BACKUP_PATH" && sudo cyrisctl start
     ```
   - `cmd_restore` (in `2.7.0` `cyrisctl`) automatically executes `RESTORE_EMAIL_QUARANTINE` against restored `outbound_email_dispatches` (`QUEUED`, `SENDING`, `RETRY_SCHEDULED` -> `QUARANTINED`, `quarantine_reason = 'restored_snapshot'`) so restored snapshots never replay duplicate outbound emails.

---

## 3. Safest Practical Polygon Upgrade Procedure (`v2.6.0 -> v2.7.0`)

> **Precondition:** Owner has explicitly approved and merged PR `#226` into `main`, and `.github/workflows/release.yml` for `v2.7.0` has completed green with all 5 release assets and multi-arch GHCR images published.

### Step 1 — Pre-Upgrade Inspection & Pre-Flight Backup (Zero Downtime)

```bash
# Confirm current 2.6.0 health and installed files
sudo cyrisctl status
cat /opt/cyris/VERSION
sudo cp -a /opt/cyris/docker-compose.yml "/var/backups/cyris/docker-compose.yml.pre-2.7.0.$(date +%Y%m%d-%H%M%S)"
sudo cp -a /etc/cyris/cyris.env "/var/backups/cyris/cyris.env.pre-2.7.0.$(date +%Y%m%d-%H%M%S)"

# Take a manual baseline encrypted backup BEFORE touching anything
sudo cyrisctl backup
# Record the printed backup path as PRE_UPGRADE_BACKUP
```

### Step 2 — Review `/etc/cyris/cyris.env` SMTP & Trust Settings

Verify `/etc/cyris/cyris.env` preserves `CYRIS_MASTER_KEY`, `DATABASE_URL`/`POSTGRES_PASSWORD`, `PUBLIC_WEB_URL`, LDAP CA settings (`CYRIS_API_EXTRA_CA_CERTS` if configured), and add explicit SMTP settings (keep `SMTP_MODE=disabled` until post-upgrade verification completes, or configure the authorized institutional relay):

```bash
# Safe default during upgrade (enables internal Communications immediately, blocks external SMTP until verified)
SMTP_MODE=disabled
SMTP_NOTIFICATIONS_ENABLED=false
SMTP_FROM=cyris@<authorized-polygon-domain>
SMTP_FROM_NAME=CYRIS
```

> **Note:** In production (`NODE_ENV=production`), `SMTP_MODE=capture` is intentionally rejected by config validation. Use `SMTP_MODE=disabled` during initial smoke checks, then switch to `SMTP_MODE=relay` with authorized `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` only after verifying credentials and TLS with the Polygon mail administrator.

### Step 3 — Update `cyrisctl` First (`2.6.0 -> 2.7.0` Operator CLI)

```bash
sudo cyrisctl self-update
cyrisctl --version
# Verify /opt/cyris/bin/cyrisctl now contains RESTORE_EMAIL_QUARANTINE before touching DB
grep -q "RESTORE_EMAIL_QUARANTINE" /opt/cyris/bin/cyrisctl && echo "OK: quarantine-aware cyrisctl installed"
```

### Step 4 — Execute Stopped-Writer Upgrade with Compose Refresh

```bash
# Check local diff against 2.7.0 compose.prod.yml first if site customizations exist
sudo cyrisctl update --version 2.7.0 --refresh-compose
# IMPORTANT: Record the exact stopped-writer snapshot path printed by cyrisctl update as STOPPED_WRITER_BACKUP!
```

### Step 5 — Post-Upgrade Verification

```bash
sudo cyrisctl status
curl -fsS http://127.0.0.1:4000/health/ready
curl -fsSI https://<polygon-cyris-host>/login

# Verify migration state and version alignment
docker compose -f /opt/cyris/docker-compose.yml exec -T api node -e "console.log(process.env.CYRIS_VERSION)"

# Re-verify Typesense global index health
sudo cyrisctl status --verbose || true
```

### Step 6 — Exact Rollback Procedure (`v2.7.0 -> v2.6.0`)

If post-upgrade verification fails or migration aborts:

```bash
# 1. Restore the exact stopped-writer snapshot created by cyrisctl update (or PRE_UPGRADE_BACKUP if update stopped before snapshot)
# Note: '&& sudo cyrisctl start' is MANDATORY if APP_SERVICES were stopped when failure occurred!
sudo cyrisctl restore "$STOPPED_WRITER_BACKUP" && sudo cyrisctl start

# 2. Verify restored 2.6.0 health and confirm outbound quarantine (zero duplicate email replay)
sudo cyrisctl status
curl -fsS http://127.0.0.1:4000/health/ready
```

### Step 7 — Independent Dead-Owner Outbound SMTP Confirmation (Operational Safety)

If an `api` container crashes or is replaced mid-SMTP send, durable rows in `outbound_email_dispatches` may remain in `SENDING` with a stale `lease_owner_id`. Before using the Platform Admin `recover-interrupted` UI/endpoint:
1. Confirm the dead owner process is **actually terminated** across every host/replica (e.g., `docker ps -a`, `docker inspect <container>`, host `ps aux | grep apps/api/dist/main.js`).
2. Confirm with the Polygon SMTP relay logs whether the message ID was accepted before crash.
3. Only after independent process-termination confirmation, enter the exact `confirmedOwnerId`, tick process-termination confirmation, and record the reconciliation note (`CONFIRMED_DELIVERED` / `CONFIRMED_NOT_DELIVERED` / `DISMISSED`).

---

## 4. External Infrastructure Acceptance Procedures (Not Verifiable in Isolated Containers)

The following checks **MUST** be executed by the Polygon administrator / owner directly on the target installation and recorded separately in `#249`:

1. **HTTPS / TLS Trust (`SEC-UX-01`):**
   - Open `https://<polygon-cyris-host>` from a standard participant workstation browser (no cert override, no mixed-content warning, valid CA chain, `Secure` session cookie present on `/api/auth/login`, HSTS active).
   - Verify internal Caddy / reverse proxy certificate renewal and `/etc/cyris/api-ca` CA bundle if corporate PKI is used.
2. **Physical DGX Spark AI Integration:**
   - Configure endpoint + credentials in `/admin/settings/integrations/ai` (encrypted at rest via `CYRIS_MASTER_KEY`).
   - Run connectivity test, execute one grounded Legal Research query (`autoSources: true`) on the active e-Sbírka snapshot, verify every returned point cites real corpus `sourceIds` with zero ungrounded citations, and test one Scenario Data Spark draft generation + pause/resume.
3. **Authorized Production SMTP Relay:**
   - Enable `SMTP_MODE=relay` + `SMTP_NOTIFICATIONS_ENABLED=true` in `/etc/cyris/cyris.env`, restart `api`, send one authorized outbound coordination notice to an administrator-controlled test mailbox, verify `ACCEPTED` status, SPF/DKIM/TLS relay log receipt, and confirm ordinary `team-member` accounts remain blocked (`403`).
4. **Live LDAP / OIDC & Group-to-Team Sync:**
   - Run `deploy/check-ldap-login.mjs` (or `/admin/users?tab=ldap` sync test) against the live directory with LDAPS CA verified (`deploy/configure-ldap-ca.sh` if custom CA), confirm real participant login and role/unit mapping.
5. **Polygon Telemetry & Production-Derived `R2` Backup/Restore Drill:**
   - Verify Prometheus/host disk, RAM, PostgreSQL connections, Redis memory, MinIO/Silo space, and Typesense heap during a multi-team dress rehearsal.
   - Perform one isolated `R2` restore rehearsal from a real encrypted Polygon backup onto a non-production staging VM to verify decryption key (`CYRIS_MASTER_KEY`), `RESTORE_EMAIL_QUARANTINE`, and post-restore login.
