# CYRIS defensive security baseline (draft)

Scope: the CYRIS platform itself, not the simulated incidents within exercises. This profile is an engineering proposal, not a penetration test, certification, or claim of current production compliance. Source inspiration: Ondřej Hušek, Cybersecurity Handbook for AI Agents, edition 1.0, supplied with owner-confirmed permission. The original source is not redistributed here. Relevant modules: core/evidence-and-secrets.md, core/severity.md, core/safety-rails.md, domains/identity-auth.md, domains/api.md, domains/web-apps.md, domains/network-tls-dns-email.md, domains/cicd-supply-chain.md, domains/backup-recovery.md, domains/logging-ir.md, domains/personal-data.md, domains/ai-agents-llm.md. No third-party handbook tool execution is authorized by this profile.

## Two parallel workstreams

- 2.7.1 public beta: #366 / #367 and #373. Security controls relevant to internet-facing access are release blockers, not deferred enhancements.
- Longer-term #374: harden the platform, establish repeatable evidence, then consider platform-admin security dashboards only when genuine evidence exists. No fabricated security score.

## Control register

Statuses are UNASSESSED, EVIDENCE_PENDING, VERIFIED, NEEDS_REMEDIATION, or NOT_APPLICABLE (with justification). Initial status is deliberately UNASSESSED until a reviewer records evidence at an exact revision and environment. Severity and priority are separate: severity describes the impact of a substantiated finding; priority reflects the owner's remediation order. A candidate is not a confirmed finding.

| ID | Control objective | Acceptance evidence | Initial status |
|---|---|---|---|
| CYR-SEC-01 | Approved HTTPS origins and authenticated proxy transport; retain internal access | Configuration review (`#367`), `cyrisctl` validation + two-host isolated Chromium acceptance (`#376`); live site TLS review separately | EVIDENCE_PENDING |
| CYR-SEC-02 | Local account lifecycle and least privilege; temporary and explicitly permanent validity | Administrator create/suspend/reactivate/reset, role-scoped sign-in regressions, pagination without `100`-account cap (`#373`) | NEEDS_REMEDIATION |
| CYR-SEC-03 | Identity source separation and bounded sessions; secure credential issuance | Argon2id (`LOCAL`), host-only `HttpOnly; SameSite=Lax; Secure`-in-prod cookie, `7d` Redis TTL, LDAP separation, OIDC canonical boundary | VERIFIED *(isolated)* |
| CYR-SEC-04 | Event, unit and resource authorization independent of the UI | Server-side `PermissionsGuard` + `ResourceAccessService`; `2.7.1` unit-scoped `CASE_UPDATE` fix tracked in `#250` (`64b3536`) | VERIFIED *(isolated)* |
| CYR-SEC-05 | Credentials, personal data and logs protected | Audit redaction, `Cache-Control: no-store` on credential issuance, clinical isolation; full data-inventory & log-retention audit pending | EVIDENCE_PENDING |
| CYR-SEC-06 | Reproducible, traceable and least-privileged delivery | Workflow `permissions:` audit, SHA-pinning gap, multi-arch GHCR digest verification, SBOM/signing roadmap | EVIDENCE_PENDING |
| CYR-SEC-07 | Recoverable platform with separately protected backups | 7-baseline Docker upgrade/rollback (`47948562638`) + `RESTORE_EMAIL_QUARANTINE`; off-host production `R2` drill remains external | VERIFIED *(isolated)* |
| CYR-SEC-08 | Auditable security events and operational response | Auth/account/communications/court/support `audit_events` tests pass; formal escalation & off-host SIEM retention policy pending | EVIDENCE_PENDING |
| CYR-SEC-09 | AI data and instruction boundaries | Deterministic statutory citation grounding, no autonomous offensive tools, encrypted AI provider creds; physical DGX Spark external | VERIFIED *(isolated)* |
| CYR-SEC-10 | Secure container, service and secret configuration | Non-root `USER` across `api`/`worker`/`web` Dockerfiles + internal Compose network verified; `cap_drop`/`no-new-privileges` hardening pending | NEEDS_REMEDIATION |
| CYR-SEC-11 | Secrets management and encryption key hygiene | `CYRIS_MASTER_KEY` AES-256-GCM envelope encryption, `cyrisctl` `0600` env check & default blacklist; secret rotation runbook pending | EVIDENCE_PENDING |
| CYR-SEC-12 | Application, API header, and file upload hardening | Fastify `permitsWriteOrigin` pre-body `403`, `nosniff`/`DENY`/CSP/HSTS hooks, `bodyLimit: 8 MiB` & multipart `25 MiB` cap verified in source | VERIFIED *(source)* |
| CYR-SEC-13 | Dependency vulnerability scanning and SBOM governance | `pnpm --frozen-lockfile` lockfile integrity; CycloneDX/SPDX SBOM generation and triaged `pnpm audit` gate planned | UNASSESSED |

## Initial Defensive Audit Evidence Ledger (2026-12-14)

> Evidence below reflects **defensive static review and isolated synthetic regressions only**. No live target probing, external email, offensive tooling, or production certification claims are made.

- **`CYR-SEC-01` — Dual-Origin Browser Write Policy & Proxy Transport (`EVIDENCE_PENDING`):**
  - *Reviewed commits:* `1981afa8` (`v2.7.0`), `204658be` (`#367`), `2f928f2a` (`#376`, branch `ag/366-dual-origin-readiness`).
  - *Verified controls:* `trustedWebOrigins()` fails closed on wildcards, paths, queries, credentials, default ports, non-HTTPS production entries, and `>16` entries; `permitsWriteOrigin()` rejects `cross-site`/`same-site`/`none` Fetch Metadata and mismatched `Origin`/`Referer` prior to body parsing; isolated Chromium walkthrough (`scripts/dual-origin-acceptance.mjs`) verified host-only cookie isolation, mutations, multipart uploads, LDAP origin pass-through, and independent logout across two distinct origins (`127.0.0.1:3000` + `localhost:3000`). `cyrisctl config check` + `status` validate and display `CYRIS_ALLOWED_ORIGINS` (`36/36` Python tests PASS).
  - *Remaining gate:* Site verification on `https://cyris.cylab.local` and `https://cyris.cylab.tech` behind the Polygon reverse proxy, confirming authenticated upstream TLS (no `tls_insecure_skip_verify`, preserved `Origin`), and OIDC canonical callback documentation.
- **`CYR-SEC-02` — Local Account Lifecycle (`NEEDS_REMEDIATION`, tracked in `#373`):**
  - *Reviewed commit:* `1981afa8` (`packages/contracts/src/auth.ts`, `apps/api/src/modules/auth/local-test-accounts.controller.ts`, `session.service.ts`).
  - *Findings:* (1) `CreateLocalTestAccountSchema` caps `validHours` at `1..168`, blocking permanent beta accounts; (2) `LocalTestAccountsController.list()` filters `isNotNull(users.testExpiresAt)` with a hardcoded `.limit(100)` cap; (3) no admin endpoints for suspension, reactivation, or password reset with bulk session revocation on non-expiring local accounts.
  - *Positive invariant preserved:* `SessionService.validateSession()` validates `users.status === 'ACTIVE'` and `testAccountUsable(testExpiresAt)` against PostgreSQL per request, and `disable()` calls `revokeAllUserSessions()`.
- **`CYR-SEC-06` — CI/CD & Supply Chain Integrity (`EVIDENCE_PENDING`):**
  - *Reviewed commit:* `1981afa8` (`.github/workflows/ci.yml`, `.github/workflows/release.yml`).
  - *Verified controls:* `release.yml` declares top-level `permissions: { contents: read, packages: read }`, gates publishing behind full reusable `ci.yml` (`validate`, `upgrade-images`, `independent-recovery`), verifies multi-arch manifest digests across `linux/amd64` and `linux/arm64`, and emits SHA-256 `release-manifest.json`.
  - *Identified gaps (staged remediation):*
    1. `.github/workflows/ci.yml` `validate` job omits an explicit job-level `permissions: contents: read` block (`EVIDENCE_PENDING`, low effort).
    2. Workflows reference mutable major tags (`actions/checkout@v4`, `docker/build-push-action@v5`, `softprops/action-gh-release@v2`) rather than pinned full commit SHAs.
    3. `release-manifest.json` has no CycloneDX/SPDX SBOM attachment and no cryptographic Cosign/GPG signature yet.
- **`CYR-SEC-10` — Container & Compose Hardening (`NEEDS_REMEDIATION`):**
  - *Reviewed commit:* `204658be` (`docker/api.Dockerfile`, `docker/worker.Dockerfile`, `docker/web.Dockerfile`, `deploy/compose.prod.yml`).
  - *Verified controls:* All three runtime images drop privileges (`USER cyris` in `api`/`worker`, `USER nextjs` in `web`) with `HEALTHCHECK`; `postgres`, `redis`, `typesense`, `minio` attach strictly to `cyris-internal` without host ports; `api` binds `127.0.0.1:${CYRIS_API_PORT:-4000}`; Caddyfile and `/etc/cyris/api-ca` mount `:ro`.
  - *Identified gaps (post-beta / `2.7.1`–`2.8.0` hardening):* Add `cap_drop: ["ALL"]`, `security_opt: ["no-new-privileges:true"]`, explicit `read_only: true` + bounded `tmpfs` where runtime writes allow, and default `CYRIS_WEB_BIND` guidance for reverse-proxied hosts so port `3000` is not unnecessarily exposed on `0.0.0.0`.
- **`CYR-SEC-12` — Application Headers & Upload Controls (`VERIFIED` in source at `204658be`):**
  - `apps/api/src/main.ts` enforces pre-body `permitsWriteOrigin()`, `bodyLimit: 8 MiB`, multipart `25 MiB` file cap (`MAX_DOCUMENT_FILE_BYTES`), sanitized `X-Request-ID`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, baseline CSP, and production HTTPS `Strict-Transport-Security`.

## Evidence record

Every control review or finding references its ID, component, exact commit, isolated/installed environment, reviewer, timestamp, scope, outcome, sanitized evidence reference and next action. For findings also record impact, severity, owner priority, remediation owner, status and independent verification. Never store passwords, tokens, private keys, live personal data or full environment dumps. Preserve original evidence; corrections are new records. Report real compromise indicators privately to the authorized owner; do not investigate live infrastructure through this workflow.

## Change and release gates

1. Read the current MASTER #125 and claim a nonoverlapping task before editing. Work in a separate branch; preserve existing safety, access and rollback boundaries.
2. Review relevant control objectives and affected interfaces. Do not treat a UI check or a green build as a security assessment.
3. Run focused normal positive/negative functional and authorization regression tests with synthetic accounts/data, plus existing CI. No live scans, exploit development, offensive agent orchestration or execution of unreviewed external scripts.
4. An independent reviewer records the exact candidate revision and evidence for the affected controls. Findings remain open until verified; unassessed controls stay visible.
5. The public beta gate requires accepted #366/#373, combined candidate CI, isolated functional acceptance, upgrade/rollback evidence, and separate owner-approved target checks for HTTPS and actual sign-in. No production changes, merges, tags or publication are authorized by this document.
6. Plan additional dependency/SBOM, static code and configuration checks separately, evaluate false positives, and define ownership before enforcing new mandatory checks. Preserve existing controls while adding new ones.

## Ownership

Lead: risk decisions and candidate coordination. Backend: account lifecycle and API invariants. UI: consistent administration and accessible feedback. QA: independent functional acceptance. Security: defensive code/configuration review and evidence. DevOps: delivery, TLS and recovery review. Antigravity: isolated integration/upgrade verification, no overlapping edits without coordination.

This document is the first proposed profile, not a completed security audit. It does not import the full handbook, configure runtime agents, create user accounts or change production.
