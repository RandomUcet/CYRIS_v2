# CYRIS 2.7.1 Maintenance Backlog & 2.8.0 Roadmap

> **Baseline:** Frozen `2.7.0` release candidate PR `#226` (`4154c7681b1db2ad17ccf091fb95bf97cf8165c9`, CI `47948562638` 3/3 PASS).
> **Rule:** This plan does **not** duplicate work already delivered in `2.7.0` (Legal Information System & e-Sbírka corpus, Internal Communications & durable/quarantine-safe SMTP, Forensics/Lab/Medical/Judicial recovery, EXCON operational holds, Scenario Data history/resilience, 100-user load stabilization, and 7-baseline Docker upgrade/rollback rehearsals).
> Every item is strictly classified into one of five categories: **Confirmed Functional Defect**, **Usability Problem**, **Performance Limitation**, **External Infrastructure Dependency**, or **New Capability**.

---

## 1. CYRIS 2.7.1 — Prioritized Maintenance Backlog (Fast Patch Train)

Target: Low-risk, high-value defects, operator CLI hardening, and release-audit tooling discovered during `#249` practical acceptance and deployment readiness audit. Zero breaking schema changes.

| Priority | Category | Item | Exact Evidence / Scope | Target |
| --- | --- | --- | --- | --- |
| **P0** | **Confirmed Functional Defect** | **Unit/Own-scoped `CASE_UPDATE` blocked from attaching Legal Research Notes** | Reproduced live during `#249` `ROW-02`: canonical `team-bps-operator` (`CASE_UPDATE` scoped to `UNIT`/`OWN`) got `investigationCases: []` from `GET /legal-library/attachable-cases` and `403 Case update permission required` on `POST /legal-library/notes/:noteId/attach` because `LegalLibraryService` called `auth.authorize(CASE_UPDATE, { eventId })` instead of per-resource `ResourceAccessService`. **Fixed + regression-tested on `ag/271-acceptance-and-maintenance`.** | `2.7.1` (ready on branch) |
| **P1** | **Confirmed Functional Defect / Release Tooling** | **Integrate deferred PR `#246` (`release-doctor.mjs` exact asset digest audit)** | Lead-verified PR `#246` (`4965ada`, CI green, intentionally deferred past `2.7.0` freeze). Adds `scripts/release-doctor.mjs` and `scripts/release-doctor.test.mjs` to audit exact GitHub Release publication and asset digests before operators upgrade. | `2.7.1` |
| **P1** | **Usability / Operator Safety** | **Add `--version <x.y.z>` support to `cyrisctl self-update`** | Audited in `deploy/cyrisctl`: `cmd_self_update` always pulls the latest GitHub Release tag without a pinned `--version` option. Adding `--version` allows controlled staged rollouts when multiple release lines exist. | `2.7.1` |
| **P1** | **Usability / Operator Safety** | **Warn/diff custom edits to `api`/`worker`/`web` before `--refresh-compose`** | Audited in `deploy/cyrisctl` (`validate_compose_refresh`): currently protects top-level keys and infra services (`postgres`, `redis`, `minio`, `typesense`, `caddy`), but silently overwrites custom site edits inside `api`/`worker`/`web`. Add an explicit pre-overwrite diff summary or `--dry-run` preview. | `2.7.1` |
| **P2** | **Confirmed Functional Defect / Maintenance** | **Remove stale Compose SHA-256 fallback in `deploy/configure-ldap-ca.sh`** | Audited at `deploy/configure-ldap-ca.sh:15`: hardcodes an older Compose SHA-256 fallback (`6cdb18d7...`) alongside `cmp -s "$cfg" "$template"`. Replace with template-driven detection so `2.7.0+` upgraded hosts never hit stale hash assumptions. | `2.7.1` |
| **P2** | **Usability Problem** | **Support inbox resolved-ticket visibility cue for participants** | Observed during `#249` `ROW-11`: once EXCON resolves a participant's support ticket, reloading `/events/:id/support` hides the ticket behind the active filter without a prominent "1 resolved ticket" pill/link, causing participants to wonder whether their ticket disappeared. | `2.7.1` |
| **P2** | **Usability Problem** | **Return `revision` on `POST /events/:eventId/support` creation response** | Observed during `#249` `ROW-11`: `SupportService.create` returns `{ id }` while `assign`/`reply`/`resolve` require `expectedRevision`, forcing clients to issue an extra inbox read immediately after creation. | `2.7.1` |
| **P3** | **Confirmed Functional Defect / Regression Hygiene** | **Promote `scripts/acceptance-249-fixture.ts` & `walkthrough.mjs` to optional nightly/manual Czech acceptance workflow** | Ensures Czech (`cs`) completed-workflow regression coverage (including Mailpit SMTP capture and canonical role boundaries) stays continuously runnable without slowing PR CI. | `2.7.1` |

---

## 2. CYRIS 2.8.0 — Next Minor Release Roadmap

Target: Operational maturity for CzechCybertron 2027 full-scale dress rehearsals, multi-team throughput headroom, and high-value participant/EXCON workflow enhancements.

### 2.1 Performance Limitations (Measured on `2.7.0` Baseline)

- **200-user sustained headroom (beyond `2.7.0`'s verified 100-user operational target):**
  - `2.7.0` passed 100 concurrent users with `21,705/21,705` successful requests (`0` errors), while 200 concurrent users remains overload headroom rather than sustained steady-state capacity.
  - **2.8.0 work:** Profile PostgreSQL pool contention, auth/permission cache hit rate under 200 concurrent mixed profiles (`scripts/load-benchmark.mjs`), and Next.js SSR proxy overhead; add bounded backpressure metrics (`503` vs latency tail) and optional multi-replica API read-scaling guidance.
- **Per-IP login throttling behind shared Polygon NAT (`429` burst handling):**
  - Observed during rapid multi-persona login bursts from a single IP (relevant when 40+ participants log in simultaneously from one classroom/Polygon NAT gateway at exercise start).
  - **2.8.0 work:** Differentiate failed-password brute-force limits from successful-login IP buckets (keyed by `(ip, identifier)` + higher trusted-proxy burst ceiling for valid credentials) while preserving strict brute-force protection.

### 2.2 Usability Problems

- **Legal Information System (`UX-26` follow-up):**
  - Side-by-side visual redline diff view in the browser UI for `GET /legal-library/compare` (currently API-verified; elevate inline token-level diff readability for Czech amendments).
  - Direct jump from an attached Legal Research Note inside a Case/Court Case back to the exact cited provision & `asOf` date.
- **Communications & Broadcast coordination (`LIVE-02` follow-up):**
  - Thread-level participant read-receipt summary for team leaders / EXCON on team broadcasts (preserving per-user independent read/archive state).
  - Explicit filter chip for `QUARANTINED` / `FAILED` outbound dispatches with bulk reconciliation checklist for post-restore drills.
- **Role-guided onboarding banner on `/my-work`:**
  - Compact, dismissible Czech quick-start strip tailored to the user's canonical unit (`BPS`, `Kybernetická forenzika`, `Laboratoř`, `ZZS`, `Soudní senát`) linking directly to their primary queue and print templates.

### 2.3 External Infrastructure Dependencies (Tracked Separately from Application Code)

- **Cryptographic release signing (Cosign / Sigstore or offline GPG) for `release-manifest.json` & GHCR images:** Currently `release-manifest.json` provides SHA-256 and digest verification without cryptographic signatures; requires repository signing key governance.
- **Physical DGX Spark capacity & model routing calibration:** Latency/throughput benchmarking of real Czech legal research and scenario-data generation against the physical Polygon DGX Spark hardware (cannot be simulated in CI).
- **Automated e-Sbírka scheduled corpus sync against live institutional egress policy:** Requires Polygon firewall allowlist for `e-sbirka.gov.cz` (or air-gapped offline corpus snapshot import bundle workflow for disconnected exercises).
- **Production HTTPS PKI (`SEC-UX-01`), live LDAP/OIDC group mapping, authorized SMTP relay, and Polygon telemetry alerting.**

### 2.4 New Capabilities (2.8.0 Feature Candidates)

- **Air-gapped / Offline Legal Corpus Snapshot Export & Import (`cyrisctl legal-corpus import`):**
  - Package a verified e-Sbírka snapshot (JSONL + SHA-256 manifest) on a connected host and import it atomically into an air-gapped Polygon CYRIS instance without requiring direct internet access during the exercise.
- **Cross-Module Case Dossier Export (Czech Print / PDF Bundle):**
  - One-click consolidated, authorization-filtered dossier compiling a Case's timeline, approved Forensics/Lab reports, attached Legal Research Notes, and Court Decisions (strictly respecting least-privilege and never leaking unapproved drafts or medical clinical records).
- **EXCON Exercise Readiness & Pre-Flight Validator:**
  - Single pre-exercise checklist screen verifying: active teams have assigned members, Legal Corpus snapshot is active and indexed, Typesense index is in sync, SMTP mode matches exercise policy, no stale operational holds remain active, and backup freshness is within threshold.
- **Structured Scenario Inject Authoring & Dry-Run Timeline Preview:**
  - Visual timeline check of scheduled injects, unit targets, dependencies, and Czech/EN/DE/PL translations before releasing Phase 1.

---

## 3. Recommended Execution Order After `2.7.0` Publication

1. **Owner merges PR `#226` -> `v2.7.0` publishes -> Polygon upgrades using [`docs/v2/acceptance-249-runbook.md`](./acceptance-249-runbook.md)** and completes external infrastructure sign-off (`SEC-UX-01`, DGX Spark, SMTP relay, LDAP/OIDC, `R2` restore drill).
2. **Ship `2.7.1` quickly (target: 1 week post-`2.7.0`):**
   - `LegalLibraryService` per-resource `CASE_UPDATE` fix (already implemented + tested on `ag/271-acceptance-and-maintenance`),
   - PR `#246` (`release-doctor.mjs`),
   - `cyrisctl self-update --version` & `--refresh-compose` app-service diff warning,
   - `configure-ldap-ca.sh` template check cleanup,
   - Support resolved-ticket UX cue + `revision` in create response,
   - Any concrete defects reported during Polygon owner acceptance `#249`.
3. **Open `2.8.0` milestone:** Offline legal corpus import, per-NAT classroom login burst tuning, 200-user load profiling, EXCON pre-flight readiness validator, and consolidated Czech case dossier export.
