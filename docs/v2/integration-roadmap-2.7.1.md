# CYRIS 2.7.1 Public Beta & Maintenance Integration Roadmap

> **Live Baseline:** `origin/main` at `1981afa8` (`v2.7.0` release).
> **Audit Date:** 2026-12-14 (verified directly against `gh pr list --state open --limit 250` and `gh pr view`).
> **Governance:** No merges into `main`, tags, or releases occur until P0 public-beta security/deployment gates pass and the owner authorizes release.

---

## 1. Integration Priorities & Conflict-Free Sequence

### Wave 1 — P0 Public Beta Release Gate (`v2.7.1`)

Combine only the deployment-blocking multi-origin fix, local account lifecycle support (`#373`), defensive baseline (`#374`), and already-consolidated `v2.7.1` maintenance foundations in this exact order:

| Order | PRs / Branches | Scope | Status / Conflict Notes |
| --- | --- | --- | --- |
| **1A** | **PR `#367`** (`204658b`, 3/3 CI PASS) + **PR `#376`** (`2f928f2a`) | Multi-origin `CYRIS_ALLOWED_ORIGINS` (`https://cyris.cylab.local` + `https://cyris.cylab.tech`), strict `permitsWriteOrigin()`, `cyrisctl` validation/status, edge-to-origin TLS docs, isolated Chromium dual-origin acceptance | `#367` passed hosted CI `49252439870`; `#376` stacked cleanly with zero file overlap on `apps/api/main.ts` or `packages/config`. |
| **1B** | **Issue `#373` Backend & UI PRs** *(pending owners)* | Permanent + temporary local accounts, unified `/admin/users` lifecycle & pagination (removing `1..168h` ceiling and `100`-account cap), session revocation on suspend/reset | Architecture & dual-host QA acceptance checklist recorded on `#373`. Check `deploy/cyrisctl` or `packages/contracts/src/auth.ts` overlap with 1C before merge. |
| **1C** | **PR `#256`** (`9b2803c2`, 3/3 CI PASS) *(or cherry-pick non-conflicting deltas)* | Consolidated `2.7.1` maintenance candidate: already incorporates `#251`–`#255` (pinned `cyrisctl self-update`, Compose refresh review, Czech admin search, support resolved visibility, scenario tab refresh, and `LegalLibraryService` unit-scoped `CASE_UPDATE` fix) | Note: `#256` modifies `deploy/cyrisctl` and `deploy/tests/test_cyrisctl.py`; merge **1A (`#367`/`#376`) first**, then rebase `#256`'s `cyrisctl` additions cleanly to preserve both `CYRIS_ALLOWED_ORIGINS` validation and `#253`/`#255` improvements. |
| **1D** | **PR `#375`** (`131a616`) + **PR `#377`** (`7c57c1eb`) | `docs/v2/security-foundation.md`: 13-domain defensive profile, Handbook attribution, initial audit evidence, and P0 public-beta release gates | Documentation only (`docs/v2/security-foundation.md`); update `CYR-SEC-01` & `CYR-SEC-02` records after live `#366` + `#373` dual-host verification. |
| **1E** | **`#246` (`release-doctor.mjs`) rebased onto `main`** *(from `integration/27-*`)* | Exact GitHub Release asset & digest verification before operators upgrade | Currently targets merged `integration/27-product-recovery-consolidated`; cherry-pick onto `main` after **1C**. |
| **1F** | **PR `#380`** (`354b3617`, Draft) | Portable engineering knowledge & local Graphify navigation workflow (`AGENTS.md`, `.github/copilot-instructions.md`, `docs/v2/engineering-knowledge.md`, `/graphify-out/` ignore rule) | Docs-only / non-gating local contributor workflow (cannot be assumed on cloud CI runners); merge independently of runtime release gates. |

*Note on Historical Scope Reconciliation (`#18`, `#56`, `#86`, `#202`, `#249`):* Maintain status tracking in the existing [delivery ledger](delivery-ledger.md) (`IMPLEMENTED` / `VERIFIED` / `OPEN` / `BLOCKED` with exact SHA & CI evidence) rather than creating a second competing completion ledger.

### Wave 2 — CYLAB Product Identity & Shared UI Foundation

| PR / Branch | Scope | Integration Notes |
| --- | --- | --- |
| **PR `#378`** (`ag/cylab-design-foundation` @ `4904b201`) | CYLAB `#313131` graphite & `#E15C19` orange tokens, `#1E607A` / `#4EA3C4` operational accents, `:root[data-theme="dark"]` palette & WCAG button contrast (`#1D6480`), persisted Light/Dark/System theme switcher (`PreferencesContext` + `TopBar`), 4-locale `DataTable`/`AdminLayout` fixes, refactored Sign-in screen (`page.tsx`), `docs/v2/ui-design-system.md` | Isolated cleanly on `main` (zero overlap with `#373` `/admin/users` lifecycle files or `#380`); verified with `pnpm build`, `typecheck`, `136/136` regression assertions, and live Light/Dark Chromium walkthrough across 8 reference workspaces (`1440px` + `390px`). |

### Wave 3 — Post-Beta `main`-Based Reliability Improvements (`#307`–`#372`)

To stop accumulating disconnected draft PRs (~250 open PRs across historical integration branches), evaluate and fold `main`-based Dot reliability PRs into **one consolidated branch per domain** (rebased after Wave 1+2):

1. **Infrastructure & Recovery Verification Batch:** `#308`, `#319`, `#334`–`#339` (disposable load stack & 100-actor rehearsal), `#344` (fresh-runner workspace restore), `#326`.
2. **Tasks, Cases, Incidents & Evidence Batch:** `#314`, `#317`, `#318`, `#321`–`#323`, `#328`, `#333`, `#341`, `#351`, `#354`, `#358`, `#360`, `#361`, `#364`, `#365`, `#368`–`#370`.
3. **Evaluation, Lab, Medical & Legal Coordination Batch:** `#312`, `#313`, `#316`, `#325`, `#340`, `#343`, `#346`, `#349`, `#350`, `#352`, `#357`, `#359`, `#362`, `#363`, `#371`, `#372`.
4. **Communications, Support & Admin Batch:** `#307`, `#309`–`#311`, `#315`, `#320`, `#324`, `#327`, `#329`–`#332`, `#342`, `#345`, `#347`, `#348`, `#353`, `#355`, `#356`.
5. **Independent Feature Track (Separate Review):** `#270` (`feature/cylab-spark-admission-broker` — CYLAB Spark admission broker; verify against external DGX Spark hardware before enabling by default).

---

## 2. Already Incorporated, Superseded, or Rebase-Required PRs

Do **not** merge these legacy-base PRs directly; either close after confirming their contents are landed or cherry-pick non-merged test harnesses onto `main`:

- **Already in `origin/main` (`v2.7.0` @ `1981afa8`):** All pre-`2.7.0` stacked chains targeting `integration/26-*`, `integration/27-*`, `codex/*`, `lead/*`, and `dot/communications-page-order` (PR `#248`). Note: `PR #90` (`main` base legacy draft) should be reviewed and closed as superseded.
- **Already consolidated into PR `#256` (`9b2803c2`):** `#251`–`#255` (individual branches targeting `main` that duplicate `#256`'s commits) and the `LegalLibraryService` bugfix slice from `#250`.
  - **Action for `#250` (`integration/27-*` base):** Preserve/cherry-pick only `scripts/acceptance-249-fixture.ts`, `scripts/acceptance-249-walkthrough.mjs`, `docs/v2/acceptance-249-runbook.md`, and `docs/v2/roadmap-2.7.1-2.8.0.md` onto `main` after `#256` lands, then close `#250`.
  - **Action for `#246` (`integration/27-*` base):** Cherry-pick `scripts/release-doctor.mjs` + `scripts/release-doctor.test.mjs` onto `main`, then close `#246`.
- **Stacked on `dot/271-maintenance-candidate` (`#260`–`#306`):** Keep on the maintenance train or close superseded intermediate slices once `#256` + Wave 3 domain batches are consolidated onto `main`.

---

## 3. Release Verification Checklist Before Authorizing `v2.7.1`

1. Combined candidate merges Wave 1 (`#367`+`#376`, `#373` Backend+UI, rebased `#256`+`#246`, `#375`+`#377`) -> full hosted CI (`validate`, `upgrade-images` including `2.7.0 -> 2.7.1 -> 2.7.0`, `independent-recovery`) passes **3/3 GREEN** on the exact release commit.
2. Live Polygon / staging verification passes on **both** `https://cyris.cylab.local` and `https://cyris.cylab.tech`: valid trusted TLS chains (`SEC-UX-01`), authenticated edge proxy TLS without Origin rewriting, local permanent + temporary tester sign-in/logout, LDAP sign-in, mutations + uploads on both hosts, and internal operation disconnected from public internet.
3. Explicit owner authorization obtained before any merge to `main`, release tagging, or production rollout.
