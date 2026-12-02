# CYRIS 2.6.0 — Wave 4 Product Maturity & Release Acceptance Ledger

- **Scope**: AG-UX15 (12-Role E2E Journeys), AG-UX16 (Product Consistency), AG-UX17 (Navigation & Operational Continuity), AG-UX18 (EXCON & Admin Stress Review), AG-UX19 (Final Participant Immersion), AG-UX20 (Release Acceptance Ledger)
- **Consolidated Base**: PR `#184` (`integration/26-morning-consolidated`, commit `88b0c821972e75f8c80d17dbf13f5b142ceca423`, CI `3/3` PASS)
- **Implementation Branch**: `antigravity/26-wave4-product-maturity`
- **Verification Environment**: Local isolated PostgreSQL (`cyris_w4_stress`, dropped after verification), real compiled `@cyris/api` + real production `@cyris/web` (`next build` + `next start`), headless Chromium/Brave CDP at `1440×900` (distinct from staging/production — no production DB or `main` touched).

---

## 1. Stress Dataset & 12-Role E2E Verification (`AG-UX15`, `AG-UX18`)

Isolated local PostgreSQL database seeded with the exact Wave 4 target volume:

| Entity | Count |
|---|---:|
| Participants (active memberships) | 200 |
| Teams / organizational units | 20 |
| Registry persons | 2,000 |
| Registry organisations | 500 |
| Evidence items | 500 |
| Investigation cases | 200 |
| Operational tasks | 1,000 |
| Incidents | 100 |
| Notifications | 500 |
| Activity timeline events | 500 |
| Audit log events | 500 |

### 12-Role End-to-End API & Workspace Journeys

| Role | Account | Verified E2E Journey | Result |
|---|---|---|---|
| Platform Admin | `w4-admin@cyris.test` | Admin overview, 200-user table, Command (100 incidents / 1,000 tasks / 500 activities), Tasks (1,000 paginated) | PASS |
| EXCON | `w4-excon@cyris.test` | EXCON operations center, scenario controls, availability | PASS |
| Police / Investigator | `w4-police@cyris.test` | Task lifecycle (`read 200 → acknowledge 201 → start 201 → block 201 → resume 201 → complete 201`, 63–83 ms), Cases/Evidence/Incidents/Registry/Command | PASS |
| Crime Tech / Forensics | `w4-tech@cyris.test` | Forensics request `201 → accept 200 → in_progress 200 → finding 201 → complete 200` | PASS |
| Team Lead | `w4-teamlead@cyris.test` | Forensics approval `200` → requester receives `reportAvailable: true` (`200`) | PASS |
| Lab Analyst | `w4-lab-analyst@cyris.test` | Lab request intake read (`200`), unsaved protocol draft `beforeunload` protection | PASS |
| Lab Lead | `w4-lab-lead@cyris.test` | Lab lead queue & detail oversight (`200`) | PASS |
| Prosecutor | `w4-prosecutor@cyris.test` | Open court case (`201`), docket & controlled disclosure posture | PASS |
| Judge | `w4-judge@cyris.test` | Judicial docket view (`200`) | PASS |
| Defence Counsel | `w4-defense@cyris.test` | Fail-closed access boundary (`403` before explicit party/disclosure grant) | PASS |
| Medic | `w4-medic@cyris.test` | Medical intake `201 → observation 201 → intervention 201 → triage update 201` + A4 print (`V péči`, `SIMULACE / EXERCISE ONLY`) | PASS |
| Observer | `w4-observer@cyris.test` | Read-only operational views with write controls hidden & enforced server-side | PASS |

---

## 2. Before vs After Stress Metrics (`AG-UX18`)

Measured live in headless Chromium/Brave (`1440×900`, Czech locale) against the exact same `cyris_w4_stress` database:

| Workspace | Baseline `#184` | Wave 4 Fix | Delta / Verification |
|---|---|---|---|
| `/tasks` (1,000 tasks, Admin) | `16,448` DOM nodes, raw `MEDIUM` badge | **`1,262` DOM nodes**, `50` rows/page (`Zobrazeno 1–50 z 1000`, `1 / 20`), `STŘEDNÍ` localized | **−92.3% DOM** |
| `/evidence` (500 items) | `9,053` DOM nodes | **`1,231` DOM nodes**, `50` rows/page (`1–50 / 500`, `1 / 10`) | **−86.4% DOM** |
| `/command` (100 inc + 1,000 tasks + 500 events) | `7,222` DOM nodes, `H1=0`, dead-end list clicks | **`1,125` DOM nodes**, `H1=1` (`Operační situace`), `20` direct `/incidents/[id]` + `20` `/tasks/[id]` links, `Zobrazit vše` toggle | **−84.4% DOM**, `H1=1`, direct links |
| `/cases` (200 cases) | `3,350` DOM nodes | **`1,078` DOM nodes**, `50` rows/page (`1–50 / 200`, `1 / 4`) | **−67.8% DOM** |
| `/incidents` (100 incidents) | `1,849` DOM nodes | **`1,028` DOM nodes**, `50` rows/page (`1–50 / 100`, `1 / 2`) | **−44.4% DOM** |
| `/tasks/[taskId]` | `H1=2` (duplicate AppShell H1), missing `/tasks` link | **`H1=1`**, breadcrumbs & links to both `Úkoly` and `Moje práce`, full `resourceRoutes` | Fixed |
| `/registry` (2,000 persons) | Mixed English headers (`Full Name`, `National ID / Passport`), `?tab=` ignored | **`938` DOM nodes**, 4-locale Czech headers (`Identifikátor`, `Celé jméno`, `Kontakt / e-mail`, `Datum narození`, `Aliasy / poznámky`), `?tab=organisations` opens Organisations (`1–50 z 500`) | Fixed |
| `/medical/[id]/print` | Raw `UNDER_CARE` status | **`V péči`** (`hasRawUnderCare: false`), `SIMULACE / EXERCISE ONLY` preserved | Wave 3 carryover closed |
| Console / Page / Overflow | `0` / `0` / `0px` | **`0` / `0` / `0px`** across all verified views | Clean |

---

## 3. Structured Findings Ledger (P0–P3)

| ID | Sev | Area | Defect & Repro | Fix Applied | Verification |
|---|---|---|---|---|---|
| W4-01 | **P1** | Stress DOM (`/tasks`, `/evidence`, `/cases`, `/incidents`, `/command`) | Rendering 1,000 tasks (`16,448` DOM), 500 evidence (`9,053` DOM), 500 activities + 100 incidents + 1,000 tasks on `/command` (`7,222` DOM), 200 cases (`3,350` DOM) without bounding. | Added 50-row pagination (`DataTable` `pageSize={50}` + `pageResetKey`, bounded `TASKS_PAGE_SIZE = 50` bar on `/tasks`, `COMMAND_LIST_LIMIT = 20` / `COMMAND_ACTIVITY_LIMIT = 25` with show-more toggle on `/command`). | Live stress DB re-run (−44% to −92% DOM) + `wave4-product-maturity.test.mjs`. |
| W4-02 | **P1** | Heading Hierarchy (`/command`, `/tasks/[taskId]`) | Wave 3 carryover: `/command` rendered `H1=0` (`<h2>` title); `/tasks/[taskId]` rendered `H1=2` (duplicate AppShell `title` + page `<h1>`). | Promoted `/command` heading to `<h1>` (cards to `<h2>`); removed duplicate `<AppShell title>` on `/tasks/[taskId]` and kept single `<h1>{task.title}</h1>`. | Live CDP `h1Count === 1` on both routes + regression test. |
| W4-03 | **P1** | Direct Navigation (`/command`, `/tasks/[taskId]`) | Clicking incident or priority task rows on `/command` jumped to list pages instead of detail records; task detail lacked `/tasks` return link and medical/court/registry `resourceRoutes`. | Wired direct `/incidents/${inc.id}` and `/tasks/${task.id}` row clicks + `<Link>` titles on `/command`; added `/tasks` link and full `resourceRoutes` on `/tasks/[taskId]`. | Live CDP (`20` incident + `20` task detail hrefs) + regression test. |
| W4-04 | **P1** | Filter & Tab Continuity (`/registry`, `/tasks`, `/cases`, `/evidence`, `/incidents`) | Opening a record detail and navigating back wiped active tab (`?tab=`), search (`?q=`), and status/priority filters. | Synced URL query parameters via `useSearchParams` + `router.replace(..., { scroll: false })` across all 5 workspaces. | Live CDP `/registry?tab=organisations` verified + regression test. |
| W4-05 | **P1** | Unsaved Draft Protection (`/lab/[id]`, `/forensics/[id]`) | Zero `beforeunload` warning when closing or refreshing tabs with unsaved analysis protocols. | Created reusable `useUnsavedChangesGuard(dirty)` hook and wired into `lab/[analysisId]/page.tsx` and `forensics/[analysisId]/page.tsx`. | `wave4-product-maturity.test.mjs` + existing `lab-draft-refresh.test.mjs` pass. |
| W4-06 | **P1** | Permission Scoping & Preview Guard | `cases`, `evidence`, `incidents`, `forensics/indicators`, and `evaluation` checked unscoped `hasPermission(...)` without `eventId` or `!viewAs`. | Enforced `!viewAs && hasPermission(..., eventId)` across all 5 workspaces. | `wave4-product-maturity.test.mjs`. |
| W4-07 | **P1** | Status & Priority Localization (`UNDER_CARE`, `MEDIUM`, etc.) | Wave 3 carryover: `UNDER_CARE` rendered raw in medical print due to non-camelCase key lookup; `priority.medium` and 18 `status.*` keys missing from `i18n.ts`; `StatusBadge` lacked semantic classes for medical/intake/blocked statuses. | Added all 19 keys across all 4 locales (`en`/`cs`/`de`/`pl`) in `i18n.ts`, fixed camelCase status lookup across all 4 print pages, expanded `StatusBadge` semantic classes. | `i18n-consistency.test.ts` (`93/93`), live Czech `/tasks` (`STŘEDNÍ`) & `/medical/[id]/print` (`V péči`). |
| W4-08 | **P1** | Participant Immersion (`AG-UX19`) | `ClassificationBadge` showed `"Cvičení"` / `"Exercise"` for `EVENT` scope; `court-i18n.ts` leaked `"Cvičení"` / `"Exercise"` / `"Účastník cvičení"` in breadcrumb, empty state, and disclosure selector. | Replaced with 4-locale operational wording (`Operace`/`Operation`/`Einsatz`/`Operacja`); strictly preserved external document `SIMULACE / EXERCISE ONLY` banners. | Workspace grep across 14 participant directories (0 leaks) + live CDP + regression test. |
| W4-09 | **P2** | Registry Table Localization | `/registry` displayed English headers (`Full Name`, `National ID / Passport`, `Date of Birth`, `Notes / Aliases`) in Czech locale, with column 3 actually displaying contact email. | Localized all 6 non-licence Registry tab column headers across `cs`/`en`/`de`/`pl` in `investigation-copy.ts` and accurately labeled email column (`Kontakt / e-mail`). | Live CDP Czech screenshot (`w4_after_registry_2000.png`) + regression test. |
| W4-10 | **P3** | Carryover / Out-of-Scope Note | Backend `excon/availability` panels (`OperationalHoldsPanel` + `ModuleAvailabilityPanel`) each load units/memberships independently; server-side pagination for `/tasks`, `/evidence`, `/cases` beyond 1,000+ records remains a future API optimization (out of frontend-only Wave 4 scope). | Documented for post-2.6.0 backlog; client-side 50-row pagination keeps DOM bounded under target 2027 load. | N/A (deferred P3). |

---

## 4. Automated Verification Gates Run Locally

All executed under `set -euo pipefail` in `.worktrees/w4-maturity/apps/web`:
1. `node --test src/regression/*.test.mjs` — **PASS** (including new `wave4-product-maturity.test.mjs`)
2. `pnpm exec tsx --test src/lib/*.test.ts` — **93/93 PASS** (including `i18n-consistency.test.ts` & `i18n-static-references.test.ts`)
3. `pnpm typecheck` (`tsc --noEmit`) — **0 errors**
4. `pnpm build` (production Next.js build across all 73 routes) — **PASS**

---

## 5. Release Readiness Verdict

- **Open P0 defects**: **0**
- **Open P1 defects**: **0**
- **Recommendation**: **READY FOR INTEGRATION** into the next 2.6.0 release candidate once GitHub CI (`validate`, `upgrade-images`, `independent-recovery`) passes on this PR.
