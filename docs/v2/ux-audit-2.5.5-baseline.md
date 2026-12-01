# CYRIS 2.5.5 Baseline UI/UX, Accessibility, Anti-Slop & Runtime Performance Audit

> **Audit Lane:** `AG-UX-AUDIT` (`UX-01–04`, `QA-01`) — Issue #99 (Wave 2 Read-Only Audit Baseline)
>
> **Baseline Commit:** `a18c4af6` (`CYRIS 2.5.5`, `origin/main`)
>
> **Audit Date:** 2026-11-30
>
> **Environment:** Isolated local production build (`@cyris/api` on `:4410`, `@cyris/web` Next.js 14.2.35 on `:3410`, PostgreSQL `cyris_w2_ux`, Redis DB `3`), headless Chromium (`chromium-1223`), seeded synthetic multi-role exercise (`ux-audit-2027`) + archived exercise (`ux-audit-2026-archived`).

---

## 1. Executive Summary

### Coverage & Methodology
- **Route Inventory:** **73** `apps/web/src/app/**/page.tsx` routes exist in CYRIS 2.5.5.
  - **63 / 63 substantive UI routes (100%)** were audited live in headless Chromium across **73 route × role × viewport runs** spanning **9 canonical accounts**: Platform Admin, EXCON / Organizer, BPS Investigator, Chemical Lab Analyst/Lead, Digital Forensics Analyst/Lead, Medical Responder, Prosecutor, Judge, and a Pending (no-role) participant, plus unauthenticated login views.
  - **10 / 73 routes** were verified statically as pure redirect stubs (`/admin/settings`, `/admin/settings/integrations`, `/events`, `/events/[eventId]`, `/events/[eventId]/scenario`, `/events/[eventId]/tasks/disruption`, and client-side redirects `/events/[eventId]/court/{decisions,exhibits,filings,hearings}`).
- **Visual & Empirical Evidence:** **34 compressed PNG screenshots** (total **3.9 MB**) captured in [`./ux-audit-screenshots/`](./ux-audit-screenshots/) across desktop (`1440×900`), tablet (`768×1024`), mobile (`390×844`), print views, and 4 locales (`cs`, `en`, `de`, `pl`).
- **PR #115 / #116 Cross-Check:** Evidence registration collection checklist (`evidence/page.tsx`, `evidence/[evidenceId]/page.tsx`) and laboratory intake checklist flows already in flight under PRs `#115`/`#116` were verified as present on `a18c4af6` (`Záznam kontroly zajištění`) and are **not** re-flagged as missing features; only shared heading-hierarchy (`h1 -> h3`) and i18n fallback issues affecting surrounding templates are noted.

### Headline Baseline Metrics

| Dimension | Measured Baseline (`a18c4af6`) | Target / Threshold | Status |
| :--- | :--- | :--- | :---: |
| Substantive UI routes audited live | **63 / 63** (+ 10 redirect stubs verified) | 100% | Pass |
| Shared First Load JS (`_app` / shared chunks) | **87.7 kB** (typical route **231–251 kB**, print **96.9–98.1 kB**) | `< 250 kB` | Watch |
| Raw CSS footprint (`globals` + legacy + excon + 32 modules) | **2,716 lines** global CSS; **8 built CSS chunks (~253 KB raw)** | Consolidated tokens | Fail |
| Highest initial API fan-out / duplicate fetches | **16 API calls** (`Broadcasts`); **15 routes** fire duplicate GETs on mount | `0` duplicate GETs | Fail |
| Idle polling (30 s visible / 30 s hidden tab) | **13 reqs/30s** (`My Work`), **15 reqs/30s** + **3 hidden-tab leaks** (`Command`) | `≤ 4/30s` visible, `0` hidden | Fail |
| Worst Cumulative Layout Shift (`CLS`) | **0.5056** (`Support`), **0.3227** (`EXCON Intel`), **0.2444** (`Lab`), **0.1931** (`My Work Mobile`) | `< 0.10` (Good) | Fail |
| WCAG 2.2 AA worst measured text contrast | **2.05:1** (`#38bdf8` on `#fafafa`), **2.77:1** (`#0ea5e9` on `#fff`), **2.92:1** (`#b87925` on `#dfe8f2`) | `≥ 4.5:1` normal / `≥ 3.0:1` large | Fail |
| Hardcoded `locale === 'cs'` bypasses | **84 occurrences across 30+ files** → trilingual (`de`+`cs`+`en`) screens | `0` bypasses; full `cs/en/de/pl` | Fail |
| Blocking native `alert()` / `confirm()` / `prompt()` | **25+ call sites** across Court, Forensics, Evidence, Admin, Scenario, JSOC | `0` native dialogs | Fail |
| Raw UUIDs / truncated UUIDs in operator UI | **4 routes live** (`Incident`, `Case`, `Medical Print`, `Briefings Print`) + legacy panels | `0` raw UUIDs in primary UI | Fail |
| Theme support | **Light canvas + dark sidebar only** (contradicts `docs/v2/ui-design-system.md` dark spec) | Documented canonical palette (+ optional dark mode) | Drift |

### Priority Breakdown
- **P0 (Critical / Blockers): 5** — Dark-to-light contrast failures (`2.05:1`), raw UUID leaks in operator headers/inspectors/print sheets, broken multi-locale (`de`/`pl`/mixed `cs`+`en`), native blocking `alert`/`prompt`/`confirm` dialogs, broken skip-to-main-content DOM order (WCAG 2.4.1).
- **P1 (High): 7** — Idle polling amplification & hidden-tab leak (`DefconPanel`), severe CLS (`0.13–0.51`) & shell-pushing operational hold banner, duplicate mount API fetches & ungated 403/401 calls, mobile above-the-fold collapse (`My Work`) & desktop right-edge table clipping (`Medical`), misleading red error for no-role participants, heading/label/target-size (`<24px`) WCAG gaps, Cytoscape dark-on-light graph illegibility + wallboard white-box emblem + button hierarchy collisions.
- **P2 (Medium): 3** — Empty evidence category pill / generic `"Assigned analyst"` / ambiguous `0 / 2` phase counter / API version `2.0.0` vs `2.5.5`, Court 9-tab 2-row wrap & breadcrumb truncation & monospace ID wrapping, incomplete `prefers-reduced-motion` + CSS autoprefixer warnings + client redirect stubs.

### Explicit Incomplete Coverage & Non-Certification Statement
> [!IMPORTANT]
> This report targets **WCAG 2.2 AA** as an engineering quality benchmark — **it is NOT an accessibility conformance certification** and does not substitute for manual screen-reader evaluation (NVDA, JAWS, VoiceOver) or moderated usability testing with human participants (per `docs/v2/ux-quality.md`).

Explicit gaps not exercised in this automated baseline:
1. **Live mutation & dirty-form abandonment flows:** Creating/editing records, mid-flight network error retention, and dirty-form navigation guards were audited statically (e.g., native `alert`/`prompt` calls) rather than mutated end-to-end across all 63 routes.
2. **Dark theme live screenshots:** CYRIS 2.5.5 ships **no dark-mode theme toggle or `prefers-color-scheme: dark` stylesheet** (`globals.css` defines only light canvas `#f5f6f7` + dark sidebar `#161a1f`, plus dark-only `TeamWallboard` and light `PrintSheet`). Only the shipped theme + print sheets were captured.
3. **External optional backends during audit:** Local S3/MinIO object storage returned `Down` on `/health/ready` (503), so binary document file download previews and AI Spark live generation streams were not exercised.
4. **Session revocation / View As live switching / screen-reader navigation:** Static code inspection covered `ViewAsBanner` and `AuthContext`, while live Chromium verification focused on canonical role sessions and keyboard `Tab` / `Escape` / `Ctrl+K` paths.
5. **Real human comprehension testing:** Per `docs/v2/ux-quality.md`, automated checks cannot establish human task completion or cognitive load.

---

## 2. Complete Route Inventory, Bundle Sizes & Runtime Performance

### 2.1 Next.js 14.2.35 Production Build Summary (`a18c4af6`)
- **Shared First Load JS:** `87.7 kB` (`chunks/2749` `31.9 kB` + `chunks/5b8f0dd8` `53.7 kB` + `2.11 kB` other).
- **Middleware:** `26.4 kB`.
- **Built CSS Chunks (`apps/web/.next/static/css/`):** 8 files totaling **~253 KB raw** (`96K`, `77K`, `44K`, `18K`, `12K`, `3.0K`, `1.7K`, `1.3K`).
- **Build Warnings:** `autoprefixer` emitted `start`/`end` flex-alignment warnings on `globals.css:1941-1942`, `events.module.css`, `documents.module.css`, `jsoc.module.css`, and `LdapTeams.module.css`.

| Domain | Routes (`page.tsx`) | Route Size Range | First Load JS Range | Live Audited |
| :--- | :---: | :---: | :---: | :---: |
| Auth / Root (`/`, `/login`, `/login/teams`) | 3 | `174 B – 197 B` | `87.9 – 197 kB` | 3 / 3 |
| Platform Admin (`/admin`, `events`, `events/[id]/{data,report}`, `units`, `users`, `roles`, `audit`, `health`, `settings/{modules,identity,integrations/ai}`) | 12 (+2 redirect stubs) | `2.27 – 18.7 kB` | `232 – 249 kB` | 12 / 12 (+2 stubs) |
| Core Operations (`my-work`, `overview`, `tasks`, `tasks/[id]`, `timeline`, `documents`, `briefings`, `briefings/print`, `service-status`, `support`) | 10 (+3 redirect stubs) | `1.45 – 7.65 kB` | `96.9 – 238 kB` | 10 / 10 (+3 stubs) |
| Investigation (`incidents`, `incidents/[id]`, `cases`, `cases/[id]`, `evidence`, `evidence/[id]`, `registry`, `registry/[type]/[id]`, `relationships`) | 9 | `3.89 – 12.8 kB` | `235 – 251 kB` | 9 / 9 |
| EXCON, Scenario, Command & Eval (`excon`, `excon/intelligence`, `.../presentation`, `scenario/control`, `scenario-data`, `command`, `command/wallboard`, `boards`, `boards/[unitId]`, `broadcast`, `evaluation`, `.../observations`, `.../after-action`, `jsoc`) | 14 (+1 redirect stub) | `208 B – 14.4 kB` | `161 – 244 kB` | 14 / 14 (+1 stub) |
| Laboratory (`lab`, `lab/[id]`, `lab/[id]/print`) | 3 | `2.83 – 8.83 kB` | `97.9 – 241 kB` | 3 / 3 |
| Digital Forensics (`forensics`, `forensics/[id]`, `.../print`, `forensics/indicators`) | 4 | `2.97 – 10.9 kB` | `98.1 – 241 kB` | 4 / 4 |
| Medical (`medical`, `medical/[id]`, `.../print`, `medical/print`) | 4 | `2.04 – 8.88 kB` | `97.1 – 239 kB` | 4 / 4 |
| Court & Legal (`court`, `court/[id]`, `.../print`, `legal-requests`, `legal-library`) | 5 (+4 client redirect stubs) | `2.18 – 15.0 kB` | `97.3 – 245 kB` | 5 / 5 (+4 stubs) |
| **Total** | **63 substantive + 10 stubs = 73** | `173 B – 18.7 kB` | `87.9 – 251 kB` | **63 / 63 live** |

Heaviest routes by First Load JS: `/cases/[caseId]` (**251 kB**), `/evidence/[evidenceId]` (**251 kB**), `/admin/users` (**249 kB**), `/registry/[entityType]/[id]` (**247 kB**), `/court/[courtCaseId]` (**245 kB**), `/excon/intelligence` (**244 kB**), `/scenario/control` & `/scenario-data` (**243 kB**).

### 2.2 Live Runtime Performance & Idle Polling Telemetry

#### Top Routes by Runtime Load, Layout Shift & API Fan-Out
| Role & Route | First Load JS | Total Reqs | API Reqs | Dup API GETs | Transfer | LCP | CLS | Console / HTTP Errors |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `excon` `/support` | 238 kB | 39 | 12 | 0 | 1,102 KB | 236 ms | **0.5056** | 0 |
| `excon` `/excon/intelligence` | 244 kB | 43 | 14 | 0 | 1,153 KB | 192 ms | **0.3227** | 0 |
| `chemlab` `/lab` (with active hold) | 239 kB | 38 | 11 | 0 | 1,100 KB | 176 ms | **0.2444** | 0 (after enum check) |
| `bps` `/my-work` (`390×844`) | 235 kB | 43 | 10 | 0 | 1,087 KB | 268 ms | **0.1931** | 0 |
| `excon` `/excon` | 238 kB | 44 | 11 | **1** | 1,104 KB | 240 ms | **0.1825** | 0 |
| `admin` `/admin` (`390×844`) | 232 kB | 49 | 7 | 0 | 1,317 KB | 232 ms | **0.1648** | 0 |
| `admin` `/admin/events/:id/data` | 240 kB | 32 | 5 | 0 | 1,110 KB | 304 ms | **0.1505** | 0 |
| `bps` `/my-work` (`1440×900`) | 235 kB | 43 | 10 | 0 | 1,088 KB | 188 ms | **0.1329** | 0 |
| `excon` `/broadcast` | 238 kB | 42 | **16** | **3** | 1,104 KB | 192 ms | 0.0476 | 0 |
| `bps` `/overview` | 234 kB | 51 | **14** | 0 | 1,096 KB | 272 ms | 0.0104 | 0 |
| `admin` `/admin/users` | 249 kB | 37 | 9 | 0 | 1,193 KB | **716 ms** | 0.0200 | 0 |
| `excon` `/command` | 236 kB | 38 | 11 | 0 | 1,108 KB | **696 ms** | 0.0919 | 0 |
| `bps` `/relationships` | 240 kB | 38 | 10 | 0 | **1,529 KB** | 168 ms | 0.0100 | 0 |
| `bps` `/tasks` | 234 kB | 39 | 12 | 0 | 1,094 KB | 172 ms | 0.0105 | **1 (403 `/memberships`)** |
| `anon` `/login` | 87.9 kB | 48 | 4 | **1** | **1,813 KB** | 156 ms | 0.0000 | **2 (401 `/auth/me` ×2)** |

#### 30-Second Idle Polling Profile (Visible Tab vs Simulated Hidden Tab)
| Page & Role | Visible Tab (30 s) | Hidden Tab (30 s) | Breakdown of Fired Endpoints |
| :--- | :---: | :---: | :--- |
| `bps` `/events/:id/my-work` | **13 API reqs** | 0 | `/command/readiness` **×6 (every 5 s!)**, `/operational-holds/current` ×2, `/service-status` ×2, `/notifications` ×2, `/tasks/my-work` ×1 |
| `excon` `/events/:id/command` | **15 API reqs** | **3 API reqs (LEAK)** | Visible: `/command/readiness` ×6, `/command/defcon` ×3, `/operational-holds/current` ×2, `/service-status` ×2, `/notifications` ×2. **Hidden: `/command/defcon` ×3 (`DefconPanel.tsx:92` ignores `document.hidden`)** |
| `admin` `/admin/health` | 4 API reqs | 0 | `/notifications` ×2, `/health` ×1, `/health/ready` ×1 |

> [!WARNING]
> At **13–15 idle API requests per 30 seconds per open browser tab**, a 100-participant exercise generates **43–50 req/s of pure idle background polling** before any operator clicks a button, dominated by `/command/readiness` firing every 5 seconds inside `ReadinessContext` (6× in 30 s) plus uncoordinated timers across `NotificationCenter` (15 s), `useServiceStatus`, `EventOperationalHoldNotice`, and page-level intervals.

---

## 3. Route-by-Role Visual Evidence Matrix

All 34 screenshots live in `./ux-audit-screenshots/` (click to inspect).

| # | Screenshot | Role | Route | Viewport / Locale | Top Observed Defects | Max Sev |
| :-: | :--- | :--- | :--- | :--- | :--- | :-: |
| 01 | [01-login-desktop.png](./ux-audit-screenshots/01-login-desktop.png) | anon | `/login` → `/` | `1440×900` / `en` | Fires duplicate `GET /api/auth/me` (401 ×2 console errors); `1.8 MB` transfer on login. | P1 |
| 02 | [02-login-teams-desktop.png](./ux-audit-screenshots/02-login-teams-desktop.png) | anon | `/login/teams` → `/` | `1440×900` / `en` | Redirects silently to `/` when preview mode disabled; double-fetches `/health` & `/auth/providers`. | P2 |
| 03 | [03-admin-overview-desktop.png](./ux-audit-screenshots/03-admin-overview-desktop.png) | admin | `/admin` | `1440×900` / `en` | `New notice` primary CTA shown with `No Event Selected`; `Archived` badge `4.40:1` (<4.5:1); duplicate sidebar icons (`Activity`/`Sliders`). | P1 |
| 04 | [04-admin-events-desktop.png](./ux-audit-screenshots/04-admin-events-desktop.png) | admin | `/admin/events` | `1440×900` / `en` | Duplicate `GET /api/events` on load; archive action uses native English `window.confirm`/`alert`. | P0 |
| 05 | [05-admin-users-desktop.png](./ux-audit-screenshots/05-admin-users-desktop.png) | admin | `/admin/users` | `1440×900` / `en` | Slowest LCP (`716 ms`), `249 kB` JS; role removal uses native `window.confirm`; non-button clickable `<div>` (`onClick`). | P0 |
| 06 | [06-admin-health-desktop.png](./ux-audit-screenshots/06-admin-health-desktop.png) | admin | `/admin/health` | `1440×900` / `en` | API card displays **`Version 2.0.0`** vs sidebar **`2.5.5`**; CLI code block `#38bdf8` on `#fafafa` = **`2.05:1`** contrast fail. | P0 |
| 07 | [07-excon-console-desktop.png](./ux-audit-screenshots/07-excon-console-desktop.png) | excon | `/events/:id/excon` | `1440×900` / `cs` | `CLS 0.1825`; sidebar item `EXCON Control Center` untranslated in Czech; TopBar breadcrumbs clipped to `/ Cvi... / EXC...`; phase count `0 / 2` despite active Phase 1; dup `/command/excon`. | P1 |
| 08 | [08-excon-intelligence-desktop.png](./ux-audit-screenshots/08-excon-intelligence-desktop.png) | excon | `/events/:id/excon/intelligence` | `1440×900` / `cs` | Severe `CLS 0.3227`; 14 API requests on mount. | P1 |
| 09 | [09-excon-scenario-control-desktop.png](./ux-audit-screenshots/09-excon-scenario-control-desktop.png) | excon | `/events/:id/scenario/control` | `1440×900` / `cs` | Native `window.confirm` on phase/inject state changes; helper text `#667085` on `#f0f2f4` (`4.43:1`); 6 targets `<24px`. | P0 |
| 10 | [10-excon-command-defcon-desktop.png](./ux-audit-screenshots/10-excon-command-defcon-desktop.png) | excon | `/events/:id/command` | `1440×900` / `cs` | **Missing `<h1>` (0 `h1`s)**; inline label `Pokyn pro všechny týmy` collides into input with zero gap; hardcoded English headings `CRITICAL / HIGH INCIDENTS (2)`, `PRIORITY OPERATIONAL TASKS (4)`; hidden-tab polling leak; `Vysoká` orange badge `3.65:1`. | P1 |
| 11 | [11-command-wallboard-desktop.png](./ux-audit-screenshots/11-command-wallboard-desktop.png) | excon | `/events/:id/command/wallboard` | `1440×900` / `cs` | Left emblem sits inside a harsh **opaque white square (`#fff`)** on pitch-black wallboard; mixed English/Czech (`PUBLIC SIGNAL`, `CURRENT DEFCON`, `NOTE`, `LIVE`). | P1 |
| 12 | [12-excon-support-desktop.png](./ux-audit-screenshots/12-excon-support-desktop.png) | excon | `/events/:id/support` | `1440×900` / `cs` | **Worst `CLS 0.5056`**; 4 contrast failures (`Čeká na odpověď` `#b87925` on `#dfe8f2` = `2.92:1`); duplicate date stamp (`30. 11. 2026 · 30. 11. 2026 23:42:12`). | P0 |
| 13 | [13-excon-jsoc-desktop.png](./ux-audit-screenshots/13-excon-jsoc-desktop.png) | excon | `/events/:id/jsoc` | `1440×900` / `cs` | Code badge `#38bdf8` on `#fafafa` = **`2.05:1`**; native `window.confirm`; duplicate `/jsoc/logs` fetch. | P0 |
| 14 | [14-service-status-desktop.png](./ux-audit-screenshots/14-service-status-desktop.png) | excon | `/events/:id/service-status` | `1440×900` / `cs` | Cleanest layout overall; `serviceModuleLabels` lacks `de`/`pl` entries in contracts. | P2 |
| 15 | [15-bps-my-work-desktop.png](./ux-audit-screenshots/15-bps-my-work-desktop.png) | bps | `/events/:id/my-work` | `1440×900` / `cs` | **`Moje práce` repeated 3×**; `TSK-2027-0001` wraps mid-ID; `CLS 0.1329`; `V provozu` `4.24:1`; unnamed `<a>`; skip link trapped after sidebar; 13 idle reqs/30s. | P0 |
| 16 | [16-bps-my-work-tablet.png](./ux-audit-screenshots/16-bps-my-work-tablet.png) | bps | `/events/:id/my-work` | `768×1024` / `cs` | Sidebar auto-collapses to rail cleanly; `CLS 0.0912`; 2 targets `<24px`, 22 `<44px`. | P1 |
| 17 | [17-bps-my-work-mobile.png](./ux-audit-screenshots/17-bps-my-work-mobile.png) | bps | `/events/:id/my-work` | `390×844` / `cs` | **Zero complete tasks above the fold** (`844px` pushed down by 2-row TopBar + permanent help bar + 5 wrapped shortcut chips + service box + repeated headers); `CLS 0.1931`. | P1 |
| 18 | [18-bps-overview-desktop.png](./ux-audit-screenshots/18-bps-overview-desktop.png) | bps | `/events/:id/overview` | `1440×900` / `cs` | 14 API calls on mount; unlabelled `<select>`; mixed Czech/English (`Všechny spisy` vs `All Incidents`, `All Evidence`, `Full Timeline`); `MEDIUM` badge `2.77:1`. | P0 |
| 19 | [19-bps-incident-detail-desktop.png](./ux-audit-screenshots/19-bps-incident-detail-desktop.png) | bps | `/events/:id/incidents/:id` | `1440×900` / `cs` | **Raw UUID leaks**: `Tým: Unit: 01a22e9f`, `Lead: Owner: d0670b65`, full UUIDs in inspector; 100% English content inside Czech shell; `15×11px` copy buttons; seeded `description` not shown under Summary. | P0 |
| 20 | [20-bps-case-detail-desktop.png](./ux-audit-screenshots/20-bps-case-detail-desktop.png) | bps | `/events/:id/cases/:id` | `1440×900` / `cs` | **Raw UUID leaks**: `Unit: 01a22e9f`, `Lead: Lead: d0670b65`, `Operator (d0670b65)`, `Unit (01a22e9f)`, 3 full UUIDs in inspector; blank `Classification` column; 100% English content inside Czech shell; heaviest JS (`251 kB`). | P0 |
| 21 | [21-bps-registry-desktop.png](./ux-audit-screenshots/21-bps-registry-desktop.png) | bps | `/events/:id/registry` | `1440×900` / `cs` | Mixed breadcrumb `Intelligence / Registr`; mixed table headers (`Identifikátor` + 4 English columns); `Provenance: All sources` English; search placeholder clipped mid-word; `PER-2027-0003-ZGL` wraps onto 2 lines; dup GET. | P0 |
| 22 | [22-bps-evidence-detail-desktop.png](./ux-audit-screenshots/22-bps-evidence-detail-desktop.png) | bps | `/events/:id/evidence/:id` | `1440×900` / `cs` | **Duplicate CTAs** (`Print Label` + `Předat důkaz` in header AND inspector); **empty badge pill & blank `CATEGORY / TYPE`**; mixed 4 English + 2 Czech tabs; `h1->h3` skip; native `alert()` on relationship error; `251 kB` JS. | P0 |
| 23 | [23-bps-relationships-graph-desktop.png](./ux-audit-screenshots/23-bps-relationships-graph-desktop.png) | bps | `/events/:id/relationships` | `1440×900` / `cs` | **Illegible microscopic dark-theme node labels** on light canvas due to `fit()` across disconnected clusters; English legend (`Entity: person...`); `1.5 MB` transfer. | P1 |
| 24 | [24-bps-timeline-desktop.png](./ux-audit-screenshots/24-bps-timeline-desktop.png) | bps | `/events/:id/timeline` | `1440×900` / `cs` | Muted counter `#667085` on `#f0f2f4` (`4.43:1`); clean spine design. | P2 |
| 25 | [25-chemlab-queue-hold-desktop.png](./ux-audit-screenshots/25-chemlab-queue-hold-desktop.png) | chemlab | `/events/:id/lab` | `1440×900` / `cs` | **`EventOperationalHoldNotice` pushes entire AppShell + SideNav down ~95px** (`CLS 0.2444`); mixed table headers (`Identifikátor` + 4 English); literal `"Assigned analyst"` instead of user name; `LAB-2027-0001` wraps. | P1 |
| 26 | [26-forensics-queue-desktop.png](./ux-audit-screenshots/26-forensics-queue-desktop.png) | forensics | `/events/:id/forensics` | `1440×900` / `en` | Clean queue density; detail route uses native `alert()` & skips `h1->h3`, print route missing `<h1>`. | P0 |
| 27 | [27-medical-queue-desktop.png](./ux-audit-screenshots/27-medical-queue-desktop.png) | medic | `/events/:id/medical` | `1440×900` / `cs` | **Right-edge table clipping even at `1440px` desktop** (`PŘIJATO` clipped to `PŘIJ`, timestamps sliced, arrow hidden); English triage/status pills (`IMMEDIATE (RED)`, `UNDER CARE`). | P1 |
| 28 | [28-medical-queue-mobile.png](./ux-audit-screenshots/28-medical-queue-mobile.png) | medic | `/events/:id/medical` | `390×844` / `cs` | Horizontal scroll table hides triage/status completely off-screen; `MED-2027-0002` link `99×18px` (`<24px` WCAG 2.5.8). | P1 |
| 29 | [29-medical-print-sheet.png](./ux-audit-screenshots/29-medical-print-sheet.png) | medic | `/events/:id/medical/print` | `1440×900` / `cs` | **Prints raw event UUID prefix `Cvičení 40fcad35`** instead of exercise name; `Tým` column prints `—` despite unit assignment; untranslated `DELAYED`/`STABILIZED`. | P0 |
| 30 | [30-court-list-judge-desktop.png](./ux-audit-screenshots/30-court-list-judge-desktop.png) | judge | `/events/:id/court` | `1440×900` / `cs` | Duplicate `GET /court` on load; mixed English/Czech labels. | P1 |
| 31 | [31-court-detail-judge-desktop.png](./ux-audit-screenshots/31-court-detail-judge-desktop.png) | judge | `/events/:id/court/:id` | `1440×900` / `cs` | **9 tabs wrap onto 2 rows with random Czech/English mix**; `window.prompt()`/`alert()` for judicial rulings & raw `Evidence ID`/`Document ID` inputs; `h1->h3` skip; dup GET. | P0 |
| 32 | [32-pending-user-restricted-desktop.png](./ux-audit-screenshots/32-pending-user-restricted-desktop.png) | pending | `/events/:id/my-work` | `1440×900` / `cs` | **Misleading red error box**: `Operační chyba / Work queues are not available in this exercise` + futile Retry button on HTTP 403 for unassigned role. | P1 |
| 33 | [33-medical-detail-locale-de.png](./ux-audit-screenshots/33-medical-detail-locale-de.png) | medic | `/events/:id/medical/:id` | `1440×900` / `de` | **Trilingual screen (`de`+`cs`+`en`)**: German `Sanitätsdienst` + hardcoded Czech `Vytisknout zdravotnickou zprávu` + English `Casualty Encounter`/`Set Triage`; **3 competing primary blue buttons**; `h2->h4` skip. | P0 |
| 34 | [34-bps-my-work-locale-pl.png](./ux-audit-screenshots/34-bps-my-work-locale-pl.png) | bps | `/events/:id/my-work` | `1440×900` / `pl` | **Bilingual (`pl`+`en`)**: Polish `Zadania`/`Stan usług` mixed with English `My Work`/`Investigation`/`Laboratory queue`; sidebar mislabels event `/overview` as `Przegląd platformy` ("Platform overview"). | P0 |

---

## 4. Prioritized Findings Catalog (`P0`–`P2`)

### P0 — Critical Blockers (Fix First in `2.6`)

#### `P0-01` Dark-to-Light Palette Drift & Severe WCAG 2.2 AA Contrast Failures
- **Category:** `WCAG 2.2 AA`, `Anti-Slop`
- **Severity:** **P0**
- **Affected Files / Routes:** `apps/web/src/app/globals.css:4-105`, `docs/v2/ui-design-system.md`, `apps/web/src/app/events/[eventId]/support/support.module.css`, `apps/web/src/components/common/Badges.tsx`, `admin/health`, `admin/events/[id]/data`, `admin/settings/integrations/ai`, `jsoc`, `overview`, `support`, `my-work`, `incidents`, `cases`, `evidence`, `lab`, `registry`, `timeline`, `evaluation`.
- **Evidence:** [06-admin-health-desktop.png](./ux-audit-screenshots/06-admin-health-desktop.png), [12-excon-support-desktop.png](./ux-audit-screenshots/12-excon-support-desktop.png), [15-bps-my-work-desktop.png](./ux-audit-screenshots/15-bps-my-work-desktop.png).
- **Details:** `globals.css` transitioned to a light canvas (`#f5f6f7` / `#ffffff`) with dark sidebar (`#161a1f`), contradicting `docs/v2/ui-design-system.md` (which still documents `#090c10` dark navy tokens), while multiple legacy dark-theme foreground tokens remained unchanged on light surfaces:
  - `#38bdf8` (`code` / CLI snippets) on `#fafafa` → **2.05:1** (requires `4.5:1`)
  - `#0ea5e9` (`.badge-info` `MEDIUM`) on `#ffffff` → **2.77:1**
  - `#b87925` (`.support-status.open`) on `#dfe8f2` → **2.92:1**, on `#ffffff` → **3.62:1**
  - `#e15c19` (CYLAB orange text / `.badge-orange` `Vysoká`) on `#f5f6f7` → **3.38:1**, on `#ffffff` → **3.65:1**
  - `#248c55` (`.service-pill.normal`) on `#ffffff` → **4.24:1**
  - `#64748b` (`.badge-neutral`) on `#f0f2f4` → **4.24:1**, on `#f5f6f7` → **4.40:1**
  - `#667085` (`--text-muted`) on `#f0f2f4` (`--bg-surface`) → **4.43:1** (fails across 15+ routes)
  - Furthermore, CYRIS 2.5.5 ships **zero dark-mode toggle or `prefers-color-scheme: dark`** support (only dark wallboards).
- **Reproduction:** Load `/admin/health`, `/events/:id/support`, `/events/:id/overview`, or `/events/:id/my-work` in Chromium and measure computed text/background luminance ratios.
- **Proposed Fix:** Establish one canonical light-mode token table in `globals.css` with AA-verified foreground tones (`--text-muted: #525d6d` ≥ `5.6:1` on `#f0f2f4`, code `#0f5c8c` on `#fafafa` ≥ `6.8:1`, semantic text tones darkened to ≥ `4.8:1` on badge backgrounds, CYLAB orange `#e15c19` reserved strictly for 2px decorative accents/large icons and darkened to `#b5450e` ≥ `5.1:1` wherever used as text). Reconcile `docs/v2/ui-design-system.md` with the shipped palette and scope an explicit `data-theme="dark"` token layer for `2.7` if dark-room EOC mode is desired.
- **Owner / Milestone:** Lead Architect (`globals.css` tokens) — **2.6** (AA light tokens), **2.7** (optional dark theme).
- **Acceptance Criteria:** Automated contrast check reports `0` text nodes `< 4.5:1` (normal) / `< 3.0:1` (large) across all 63 substantive routes.

#### `P0-02` Raw Database UUIDs Leaked in Operator Headers, Inspectors, Print Sheets & Forms
- **Category:** `UUID/Workflow`
- **Severity:** **P0**
- **Affected Files / Routes:**
  - `apps/web/src/app/events/[eventId]/incidents/[incidentId]/page.tsx:204-205, 391, 574` (`Unit: 01a22e9f`, `Owner: d0670b65`, full `Resource UUID` & `Assigned Lead` UUID in inspector, manual `Resource UUID *` input).
  - `apps/web/src/app/events/[eventId]/cases/[caseId]/page.tsx:477` (`Unit: 01a22e9f`, `Lead: Lead: d0670b65`, `Operator (d0670b65)`, `Unit (01a22e9f)`, 3 full UUIDs in right inspector).
  - `apps/web/src/app/events/[eventId]/medical/print/page.tsx:42` & `briefings/print/page.tsx:37` (official print header renders `Cvičení 40fcad35` instead of exercise name).
  - `apps/web/src/app/events/[eventId]/court/[courtCaseId]/page.tsx:229, 306` (manual `Evidence ID` / `Document ID` text inputs instead of `ResourcePicker`).
  - Legacy panels: `components/EvidencePanel.tsx:102` (`Initial Holder ID (UUID/Code) *`), `components/RegistryPanel.tsx:320, 337` (`Source/Target Resource UUID *`).
- **Evidence:** [19-bps-incident-detail-desktop.png](./ux-audit-screenshots/19-bps-incident-detail-desktop.png), [20-bps-case-detail-desktop.png](./ux-audit-screenshots/20-bps-case-detail-desktop.png), [29-medical-print-sheet.png](./ux-audit-screenshots/29-medical-print-sheet.png).
- **Reproduction:** Open any Incident Detail or Case Detail with an assigned unit/lead, or open `/events/:id/medical/print`.
- **Proposed Fix:** Resolve and return human-readable `owningUnitName`, `leadUserDisplayName`, and `eventName` on detail/print endpoints (or resolve via event context); remove duplicate prefixes (`Tým: Unit:`, `Lead: Lead:`); hide canonical UUIDs inside a collapsible technical metadata disclosure; replace raw UUID form inputs with `ResourcePicker` (already implemented in `components/common/ResourcePicker.tsx`).
- **Owner / Milestone:** Investigation & Specialist Domain PRs — **2.6**.
- **Acceptance Criteria:** Zero 36-char UUIDs or 8-char UUID slices rendered in primary headings, metadata strips, inspector main fields, print headers, or required user text inputs across all operational routes (excluding admin CLI maintenance commands).

#### `P0-03` Multi-Locale Breakdown (`cs`/`en`/`de`/`pl`) — Trilingual/Bilingual Screens & 84 Hardcoded Fallbacks
- **Category:** `i18n`
- **Severity:** **P0**
- **Affected Files / Routes:** **84 `locale === 'cs'` ternary occurrences across 30+ files** (notably `medical/[encounterId]/page.tsx` ×15, `medical/page.tsx` ×10, `TopBar.tsx` ×3, `lab/page.tsx` ×3, `SideNav.tsx` ×2, `AppShell.tsx` ×2, `RecordHeader.tsx`, `DataTable.tsx`, `EventServiceAvailability.tsx`, `EventOperationalHoldNotice.tsx`), plus **untranslated hardcoded English UI** on `incidents/[incidentId]`, `cases/[caseId]`, `evidence/[evidenceId]`, `court/[courtCaseId]`, `registry`, `lab`, `command`, `overview`, `relationships`, and `packages/contracts/src/disruptions.ts:3-21` (`serviceModuleLabels` only defines `{ cs, en }`).
- **Evidence:** [33-medical-detail-locale-de.png](./ux-audit-screenshots/33-medical-detail-locale-de.png) (German `Sanitätsdienst` + hardcoded Czech `Vytisknout zdravotnickou zprávu` + English `Casualty Encounter` simultaneously!), [34-bps-my-work-locale-pl.png](./ux-audit-screenshots/34-bps-my-work-locale-pl.png) (Polish mixed with English + wrong sidebar label `Przegląd platformy` for event `/overview`), [19-bps-incident-detail-desktop.png](./ux-audit-screenshots/19-bps-incident-detail-desktop.png), [20-bps-case-detail-desktop.png](./ux-audit-screenshots/20-bps-case-detail-desktop.png), [31-court-detail-judge-desktop.png](./ux-audit-screenshots/31-court-detail-judge-desktop.png).
- **Reproduction:** Switch user locale to `de` or `pl` (or keep `cs` and open Case Detail / Incident Detail / Court Detail / Medical Detail).
- **Proposed Fix:** Eliminate all 84 `locale === 'cs'` fallbacks and hardcoded Czech/English labels by routing every visible string through `usePreferences().t(...)` and expanding `apps/web/src/lib/i18n.ts` (`cs`, `en`, `de`, `pl`) + `serviceModuleLabels` for `de`/`pl`. Fix the Polish `nav.overview` vs `nav.adminOverview` mapping. Add a CI lint rule rejecting new `locale === 'cs'` checks in `apps/web/src/app` and `components`.
- **Owner / Milestone:** Lead Architect (`i18n.ts` catalog & lint gate) + Domain PRs — **2.6** (`cs`/`en` parity across all operational pages), **2.7** (complete `de`/`pl` parity).
- **Acceptance Criteria:** Zero mixed-language strings in `cs`/`en`/`de`/`pl` on core operational flows (`my-work`, `cases`, `incidents`, `evidence`, `registry`, `lab`, `forensics`, `medical`, `court`, `excon`, `command`); `i18n-consistency.test.ts` covers 100% of extracted keys across all 4 locales.

#### `P0-04` Blocking Native Browser Dialogs (`alert` / `confirm` / `prompt`) Across Operational & Admin Flows
- **Category:** `WCAG 2.2 AA`, `UUID/Workflow`
- **Severity:** **P0**
- **Affected Files / Routes:** **25+ native dialog call sites**:
  - `apps/web/src/app/events/[eventId]/court/[courtCaseId]/page.tsx:164-321` (11 `alert()` calls + `prompt('Enter judicial reasoning...')` on line 251!)
  - `apps/web/src/app/events/[eventId]/forensics/[analysisId]/page.tsx:265-319` (5 `alert()` calls)
  - `apps/web/src/app/events/[eventId]/evidence/[evidenceId]/page.tsx:194-197` (2 `alert()` calls)
  - `apps/web/src/app/admin/events/page.tsx:334-345` (`window.confirm` + 2 `alert()`, hardcoded English)
  - `apps/web/src/app/admin/users/page.tsx:128, 154, 194, 212` (4 `window.confirm`)
  - `apps/web/src/app/admin/settings/identity/page.tsx:91, 108` & `integrations/ai/page.tsx:68`
  - `apps/web/src/app/events/[eventId]/scenario/control/page.tsx:96, 245` & `jsoc/page.tsx:72`
- **Evidence:** Static grep + [31-court-detail-judge-desktop.png](./ux-audit-screenshots/31-court-detail-judge-desktop.png), [04-admin-events-desktop.png](./ux-audit-screenshots/04-admin-events-desktop.png), [05-admin-users-desktop.png](./ux-audit-screenshots/05-admin-users-desktop.png).
- **Reproduction:** Trigger exhibit ruling in `/events/:id/court/:courtCaseId`, archive an event in `/admin/events`, or submit an invalid finding in `/events/:id/forensics/:analysisId`.
- **Proposed Fix:** Replace every `window.alert` with inline `ActionFeedback` / `role="alert"` banners preserving form input, and replace every `window.confirm`/`window.prompt` with an accessible shared `<ConfirmDialog>` / inline labelled reason form (matching the already-shipped pattern documented in `docs/v2/ux-quality.md` for Laboratory Correction: focus trap, `Escape` dismissal, focus return to trigger, pending state, localized validation).
- **Owner / Milestone:** Lead Architect (shared `<ConfirmDialog>` primitive) + Domain PRs — **2.6**.
- **Acceptance Criteria:** `grep -rnE "\b(window\.)?(alert|confirm|prompt)\s*\(" apps/web/src` returns `0` matches; keyboard focus returns to trigger on cancel; failed submissions preserve typed input.

#### `P0-05` Broken Skip-to-Main-Content Link Order (WCAG 2.2 AA 2.4.1 Bypass Blocks)
- **Category:** `WCAG 2.2 AA`
- **Severity:** **P0**
- **Affected Files / Routes:** `apps/web/src/components/layout/AppShell.tsx:130-138` (affects **all 57 AppShell-wrapped routes**).
- **Evidence:** Live keyboard `Tab` audit on `BPS My Work` ([15-bps-my-work-desktop.png](./ux-audit-screenshots/15-bps-my-work-desktop.png)): Tabs 1–12 cycled through `Sbalit navigaci`, `Filtrovat moduly`, and 10 `<SideNav>` links without ever reaching `.workspace-skip-link` because `<SideNav>` precedes `<div className="workspace-main-column"><a className="workspace-skip-link">` in DOM order.
- **Reproduction:** Load any authenticated route, press `Tab` repeatedly from page load, observe focus enters `<SideNav>` before the skip link.
- **Proposed Fix:** Move `<a className="workspace-skip-link" href="#workspace-main">` to be the **very first child** inside `.workspace-shell` (before `<SideNav>`), localized via `t('a11y.skipToMain')` across all 4 locales.
- **Owner / Milestone:** Lead Architect (`AppShell.tsx`) — **2.6**.
- **Acceptance Criteria:** Pressing `Tab` once on any authenticated page focuses `.workspace-skip-link` visibly; pressing `Enter` moves focus to `#workspace-main`.

---

### P1 — High-Impact UX, Accessibility & Runtime Issues (`2.6`–`2.7`)

#### `P1-01` Idle Polling Amplification (13–15 reqs/30s) & Hidden-Tab Polling Leak
- **Category:** `Runtime Perf`
- **Severity:** **P1**
- **Affected Files / Routes:**
  - `apps/web/src/contexts/ReadinessContext.tsx` (polls `/command/readiness` **6× per 30 s = every 5 s** on every authenticated route!).
  - `apps/web/src/components/command/DefconPanel.tsx:92` (`setInterval(() => void load(false), 10000)` — **fires 3× in 30 s even when `document.hidden === true`**!).
  - Additional intervals without visibility gating: `ModuleAvailabilityPanel.tsx:62` (15 s), `OperationalHoldsPanel.tsx:43` (15 s), `ExerciseJobPanel.tsx:23` (5 s), `ExerciseObserverHistoryPanel.tsx:16` (60 s), `excon/intelligence/presentation/page.tsx:32` (15 s), `scenario-data/page.tsx:239` (4 s).
- **Evidence:** Live 30s visible + 30s hidden profiling (`BPS My Work`: `13 visible / 0 hidden`; `EXCON Command`: `15 visible / 3 hidden`).
- **Proposed Fix:** Consolidate all background polling onto `apps/web/src/lib/runtime-polling.ts` (visibility-aware + jitter + single-flight), back off `/command/readiness` to 15–30 s (or bundle readiness + holds + service-status + unread count into a single lightweight `/events/:id/pulse` endpoint or SSE stream in `2.7`), and enforce `0` polling requests when `document.hidden === true`.
- **Owner / Milestone:** Lead Architect (`ReadinessContext`, `runtime-polling.ts`) + Performance Track — **2.6**.
- **Acceptance Criteria:** Idle tab generates `≤ 4` API requests per 30 s visible and `0` API requests per 30 s hidden across `my-work`, `command`, `excon`, and `admin/health`.

#### `P1-02` Severe Layout Shift (`CLS 0.13–0.51`) & Shell-Pushing Operational Hold Banner
- **Category:** `Runtime Perf`, `Hierarchy/Density`
- **Severity:** **P1**
- **Affected Files / Routes:** `apps/web/src/components/layout/EventOperationalHoldNotice.tsx`, `apps/web/src/app/events/[eventId]/layout.tsx`, `support/page.tsx` (`CLS 0.5056`), `excon/intelligence/page.tsx` (`0.3227`), `lab/page.tsx` (`0.2444`), `my-work/page.tsx` (`0.1931` mobile / `0.1329` desktop), `excon/page.tsx` (`0.1825`), `admin/page.tsx` (`0.1648` mobile), `admin/events/[eventId]/data/page.tsx` (`0.1505`).
- **Evidence:** [25-chemlab-queue-hold-desktop.png](./ux-audit-screenshots/25-chemlab-queue-hold-desktop.png) (floating white operational hold card renders **above** both dark SideNav and TopBar, shifting the entire shell down by ~95px!), [12-excon-support-desktop.png](./ux-audit-screenshots/12-excon-support-desktop.png).
- **Reproduction:** Load `/events/:id/lab` while a unit operational hold is active, or load `/events/:id/support` / `/events/:id/excon/intelligence` on a fresh navigation.
- **Proposed Fix:** Render `EventOperationalHoldNotice` **inside** `<main>` (as a compact full-width banner directly under TopBar, never above `.workspace-shell` / `<SideNav>`); replace zero-height async section mounts with fixed-height skeletons matching final list/header geometry.
- **Owner / Milestone:** Lead Architect (`AppShell`, `EventOperationalHoldNotice`) + Support/EXCON PRs — **2.6**.
- **Acceptance Criteria:** `CLS < 0.10` across all 63 substantive routes on desktop and mobile; SideNav and TopBar remain anchored at `y = 0` when an operational hold is active.

#### `P1-03` Duplicate Initial API Fetches on 15 Routes & Ungated 403/401 Requests on Page Load
- **Category:** `Runtime Perf`
- **Severity:** **P1**
- **Affected Files / Routes:**
  - **15 routes double-fetch identical GETs on mount**: `broadcast` (3 duplicated endpoints = 16 API calls), `admin/settings/modules` (2 dup), `login/teams` (2 dup), `login` (`/auth/me` 401 ×2), `admin/events`, `excon`, `jsoc`, `registry`, `evidence`, `documents`, `court`, `court/[id]`, `legal-requests`.
  - **Ungated 403 on normal operator load**: `bps` `/events/:id/tasks` calls `GET /events/:id/memberships` → **403 Forbidden** (`console.error` on every page load).
- **Evidence:** Automated network trace across all 73 runs.
- **Proposed Fix:** Deduplicate in-flight GETs in `api-client.ts` (or stabilize `useEffect` dependencies / remove redundant context+page fetches); gate `getMemberships` in `tasks/page.tsx` on permission check; suppress initial `/auth/me` double call on unauthenticated `/login`.
- **Owner / Milestone:** Lead Architect (`api-client.ts`, `AuthContext`) + Domain PRs — **2.6**.
- **Acceptance Criteria:** `0` duplicate identical GET requests on initial load and `0` unexpected 403 console errors for authorized role views.

#### `P1-04` Mobile Above-the-Fold Collapse (`My Work`) & Desktop `1440px` Right-Edge Table Clipping (`Medical`)
- **Category:** `Hierarchy/Density`, `Anti-Slop`
- **Severity:** **P1**
- **Affected Files / Routes:** `apps/web/src/components/layout/AppShell.tsx:139-150`, `TopBar.module.css`, `events/[eventId]/my-work/page.tsx`, `events/[eventId]/medical/page.tsx`.
- **Evidence:**
  - [17-bps-my-work-mobile.png](./ux-audit-screenshots/17-bps-my-work-mobile.png): At `390×844`, the 2-row TopBar (`~88px`) + persistent `Nápověda k pracovnímu prostoru` strip (`36px`) + 5 wrapped shortcut chips + `Stav služeb` box + tabs + filter + 3× repeated `Moje práce` heading push the very first task card to the bottom edge — **zero complete tasks visible above the fold**.
  - [27-medical-queue-desktop.png](./ux-audit-screenshots/27-medical-queue-desktop.png): Even on **`1440×900` desktop**, the Medical queue table overflows horizontally and clips `PŘIJATO` to `PŘIJ` and slices timestamps off-screen.
  - [28-medical-queue-mobile.png](./ux-audit-screenshots/28-medical-queue-mobile.png): Triage category and status are completely off-screen horizontally on mobile.
- **Proposed Fix:** Move `workspace-help-bar` into the TopBar `?` icon or user menu (reclaiming 34px on every non-admin screen); collapse `My Work` quick links into a compact horizontal scroll strip or disclosure on mobile and remove the redundant 3rd `Moje práce` H2; tighten Medical table column widths (compact triage badge, `white-space: nowrap` only on ID, flexible complaint column) so all columns fit cleanly within `1200px+` without horizontal scroll, and render a stacked card/list layout below `768px` displaying triage badge + patient + complaint immediately.
- **Owner / Milestone:** Lead Architect (`AppShell`/`TopBar`) + My Work & Medical PRs — **2.6**.
- **Acceptance Criteria:** At `390×844`, `My Work` displays at least 2 complete queue items above the fold; at `1440×900`, `Medical Queue` displays all columns with zero horizontal scroll/clipping; at `390×844`, Medical queue items show triage badge + status without horizontal scrolling.

#### `P1-05` Misleading Red System Error for Pending / Unassigned-Role Participants
- **Category:** `UUID/Workflow`, `Hierarchy/Density`
- **Severity:** **P1**
- **Affected Files / Routes:** `apps/web/src/app/events/[eventId]/my-work/page.tsx` (when user has an active `event_membership` but zero assigned roles).
- **Evidence:** [32-pending-user-restricted-desktop.png](./ux-audit-screenshots/32-pending-user-restricted-desktop.png) — renders a red `ErrorState` reading `Operační chyba / Work queues are not available in this exercise` + a futile `Zkusit znovu` button (caused by `GET /tasks/my-work` returning `403`).
- **Reproduction:** Sign in as an enrolled participant with no assigned roles and open `/events/:id/my-work`.
- **Proposed Fix:** Distinguish HTTP `403` / zero-role state from transient `5xx` faults (explicitly required by `docs/v2/ux-quality.md`: *"Separate permission denial, system fault and comprehension error"*). Render a calm neutral info panel explaining the user's current unit membership, that a role assignment is pending from an organizer/admin, and a direct link to `/events/:id/support`.
- **Owner / Milestone:** My Work / Access UX PR — **2.6**.
- **Acceptance Criteria:** Enrolled participant with 0 roles sees a localized informational state with Support link, zero red error boxes, and zero console 403 errors.

#### `P1-06` Semantic Heading, Form Labelling, Accessible Name & Sub-24px Touch Target Gaps (WCAG 2.2 AA)
- **Category:** `WCAG 2.2 AA`
- **Severity:** **P1**
- **Affected Files / Routes:**
  - **Missing `<h1>` (0 `h1`s):** `command/page.tsx`, `registry/[entityType]/[id]/page.tsx`, `lab/[analysisId]/print/page.tsx`, `forensics/[analysisId]/print/page.tsx`.
  - **Duplicate `<h1>` (2 `h1`s):** `admin/events/[eventId]/data`, `admin/events/[eventId]/report`, `admin/settings/integrations/ai`, `excon/intelligence/presentation`, `tasks/[taskId]`, `legal-requests`, `legal-library` (AppShell renders `<h1>` via `title` prop while the page body renders a second `<h1>`).
  - **Skipped heading levels:** `h1 -> h3` on `evaluation/observations`, `evidence/[evidenceId]`, `forensics/[analysisId]`, `court/[courtCaseId]`; `h2 -> h4` on `medical/[encounterId]`.
  - **Unlabelled form controls (8 controls):** `evaluation/observations` (5 controls), `tasks` (2 controls), `overview` (1 `<select>`).
  - **Unnamed interactive elements:** `my-work` (1 unnamed `<a>`), `scenario-data` (1 unnamed `<button>`).
  - **Non-semantic clickable `<div>`:** `evaluation/page.tsx` (×2), `admin/users/page.tsx` (×1).
  - **Target Size `< 24×24px` (WCAG 2.2 AA 2.5.8):** Inspector copy buttons (`15×11px` on Incident/Case/Lab detail), `Nápověda k pracovnímu prostoru` (`185×23px`), mobile `MED-2027-0002` link (`99×18px`), bare `13×13px` checkboxes on `admin/events/[id]/data` and `excon`.
- **Evidence:** Automated DOM audit across 73 runs + [10-excon-command-defcon-desktop.png](./ux-audit-screenshots/10-excon-command-defcon-desktop.png), [19-bps-incident-detail-desktop.png](./ux-audit-screenshots/19-bps-incident-detail-desktop.png), [28-medical-queue-mobile.png](./ux-audit-screenshots/28-medical-queue-mobile.png).
- **Proposed Fix:** Enforce single `<h1>` per page (remove duplicate body `<h1>` when `AppShell title` is set; add `<h1>` where missing); fix `h1→h2→h3` progression; add explicit `<label htmlFor>` / `aria-label` on all 8 unlabelled controls and 2 unnamed buttons/links; ensure minimum `24×24px` interactive hit area (`min-height: 28px; min-width: 28px` desktop, `44×44px` primary mobile targets) on copy buttons, inline links, and checkboxes.
- **Owner / Milestone:** Lead Architect (`RecordInspector`, `AppShell`) + Domain A11y Pass — **2.6**.
- **Acceptance Criteria:** Automated DOM audit reports `h1Count === 1`, `headingSkips === 0`, `unlabelledControls === 0`, `unnamedButtons === 0`, and `0` interactive controls `< 24×24px` (excluding inline prose links) across all 63 routes.

#### `P1-07` Visual Polish & Anti-Slop Regressions: Graph Illegibility, Wallboard White-Box Emblem, Command Form Collision & Competing CTAs
- **Category:** `Anti-Slop`, `Hierarchy/Density`
- **Severity:** **P1**
- **Affected Files / Routes:**
  - `components/common/RelationshipGraph.tsx` ([23-bps-relationships-graph-desktop.png](./ux-audit-screenshots/23-bps-relationships-graph-desktop.png)): Cytoscape still uses dark-theme `#151a24` node pill boxes on a white canvas and auto-fits disconnected components so node labels shrink to unreadable ~4px specks; bottom legend is hardcoded English.
  - `components/command/TeamWallboard.tsx` ([11-command-wallboard-desktop.png](./ux-audit-screenshots/11-command-wallboard-desktop.png)): The left emblem renders inside a jarring **solid `#ffffff` white square** on a pitch-black wallboard, breaking EOC visual discipline; mixed English/Czech labels (`PUBLIC SIGNAL`, `CURRENT DEFCON`, `NOTE`, `LIVE`).
  - `components/command/DefconPanel.tsx` ([10-excon-command-defcon-desktop.png](./ux-audit-screenshots/10-excon-command-defcon-desktop.png)): Label `Pokyn pro všechny týmy` collides directly into the text input with `0px` gap and clipped input text.
  - `events/[eventId]/medical/[encounterId]/page.tsx` ([33-medical-detail-locale-de.png](./ux-audit-screenshots/33-medical-detail-locale-de.png)): **3 simultaneous solid blue primary buttons** (`Set Triage`, `Mark Stabilized`, `Transfer`) compete equally for visual focus.
  - `events/[eventId]/evidence/[evidenceId]/page.tsx` ([22-bps-evidence-detail-desktop.png](./ux-audit-screenshots/22-bps-evidence-detail-desktop.png)): `Print Label` and `Předat důkaz` are duplicated in BOTH the record header AND the bottom of the right inspector, while `Zadat laboratorní rozbor` sits as an unstyled bare text link beside bordered buttons.
- **Proposed Fix:** Update Cytoscape stylesheet to light-surface palette with readable `minZoom`/bounded initial viewport and localized legend; supply transparent/dark-bg wallboard emblem asset; fix `DefconPanel` flex/grid gap (`gap: 8px`, label stacked or proper column); keep **1 primary CTA** per view (`Transfer` or contextual next workflow action) with sibling actions styled as `btn-secondary`; deduplicate Evidence Detail actions so each mutation appears once in the header action group.
- **Owner / Milestone:** Specialist & Command UI PRs — **2.6 / 2.7**.
- **Acceptance Criteria:** Graph labels readable at ≥ `11px` effective render size on initial load; wallboard emblem blends cleanly with `#0a0c10` background; zero colliding inputs on `Command`; max 1 primary CTA button per screen header; zero duplicated action pairs on `Evidence Detail`.

---

### P2 — Medium Quality, Workflow & Polish Gaps (`2.7`–`3.0`)

#### `P2-01` Data-to-UI Binding & Semantic Accuracy Bugs
- **Category:** `UUID/Workflow`, `Hierarchy/Density`
- **Severity:** **P2**
- **Observations:**
  1. **Evidence Detail empty type pill & blank inspector field** ([22-bps-evidence-detail-desktop.png](./ux-audit-screenshots/22-bps-evidence-detail-desktop.png)): Blank grey badge between `IN ANALYSIS` and `FORENSIC CUSTODY`, and empty `CATEGORY / TYPE` card in inspector (`evidenceType` vs `category` field mismatch).
  2. **Chemical Lab Queue shows literal `"Assigned analyst"`** ([25-chemlab-queue-hold-desktop.png](./ux-audit-screenshots/25-chemlab-queue-hold-desktop.png)) instead of the actual assigned user's display name (`RNDr. Klára Benešová, Ph.D.`).
  3. **Medical Print Run Sheet shows `Tým: —`** ([29-medical-print-sheet.png](./ux-audit-screenshots/29-medical-print-sheet.png)) despite `assigned_unit_id` being populated.
  4. **Incident Detail shows `"No detailed impact summary documented."`** ([19-bps-incident-detail-desktop.png](./ux-audit-screenshots/19-bps-incident-detail-desktop.png)) even when `incidents.description` is populated (UI reads `summary` instead of `description`).
  5. **EXCON Console shows `Fáze scénáře: 0 / 2`** ([07-excon-console-desktop.png](./ux-audit-screenshots/07-excon-console-desktop.png)) while `PH-01` is `ACTIVE` (ambiguous whether numerator counts completed vs active phases).
  6. **API `/health` reports `Version 2.0.0`** ([06-admin-health-desktop.png](./ux-audit-screenshots/06-admin-health-desktop.png)) while the web app displays `2.5.5` in the sidebar footer.
  7. **Support Queue card duplicates the date** ([12-excon-support-desktop.png](./ux-audit-screenshots/12-excon-support-desktop.png)): `30. 11. 2026 · 30. 11. 2026 23:42:12`.
- **Proposed Fix:** Align field mappings (`evidenceType`, `description`, assigned user/unit names, API package version), label EXCON phase metric explicitly (`0 dokončených / 2 · Aktivní PH-01`), and deduplicate Support card timestamp.
- **Owner / Milestone:** Domain Bugfix PRs — **2.7**.

#### `P2-02` Navigation, Tab Wrapping, Monospace ID Wrapping & TopBar Context Polish
- **Category:** `Anti-Slop`, `Hierarchy/Density`
- **Severity:** **P2**
- **Observations:**
  1. **Court Detail 9-tab 2-row wrap** ([31-court-detail-judge-desktop.png](./ux-audit-screenshots/31-court-detail-judge-desktop.png)): 9 tabs wrap across 2 rows; group secondary tabs (`Žádosti o podklady`, `Průběh řízení`) or use compact horizontal scroll/segmented sections.
  2. **TopBar breadcrumb over-truncation** ([07-excon-console-desktop.png](./ux-audit-screenshots/07-excon-console-desktop.png), [31-court-detail-judge-desktop.png](./ux-audit-screenshots/31-court-detail-judge-desktop.png)): Breadcrumbs collapse to meaningless stubs (`/ Cvi... / EXC...`, `/ Událo... / So...`) because event selector + DEFCON + search + `New notice` + notification + long display name squeeze the middle flex area.
  3. **`New notice` primary blue button visible on `/admin` when `No Event Selected`** ([03-admin-overview-desktop.png](./ux-audit-screenshots/03-admin-overview-desktop.png)): Hide event-scoped broadcast CTA when outside an active event context.
  4. **Monospace operational IDs wrap mid-code** (`TSK-2027-` / `0001`, `INC-2027-` / `0001`, `PER-2027-` / `0003-ZGL`, `LAB-2027-` / `0001`) across [15-bps-my-work-desktop.png](./ux-audit-screenshots/15-bps-my-work-desktop.png), [10-excon-command-defcon-desktop.png](./ux-audit-screenshots/10-excon-command-defcon-desktop.png), [21-bps-registry-desktop.png](./ux-audit-screenshots/21-bps-registry-desktop.png), [25-chemlab-queue-hold-desktop.png](./ux-audit-screenshots/25-chemlab-queue-hold-desktop.png): Apply `white-space: nowrap` and widen the ID column to `max-content` (`≥ 9.5rem`).
  5. **Admin `SideNav.tsx:133-142` duplicate hrefs & reused icons**: `nav-admin-units`/`nav-admin-capabilities` both target `/admin/units` and `nav-admin-identity`/`nav-admin-settings` both target `/admin/settings/identity`; `Activity` icon is reused across 3 unrelated admin items (`Platform overview`, `System health`, `Module availability`).
- **Owner / Milestone:** Lead Architect (`TopBar`, `SideNav`, `DataTable`) + Court PR — **2.7**.

#### `P2-03` Reduced Motion, CSS Build Hygiene, SSR Lang Flash & Client Redirect Stubs
- **Category:** `WCAG 2.2 AA`, `Runtime Perf`
- **Severity:** **P2**
- **Observations:**
  1. `prefers-reduced-motion` only disables `.animate-spin` in `excon-workspace.css` and `.workspace-state .spin` / `.record-tab-btn` in `globals.css`; `@keyframes command-defcon-spin` (`globals.css:145`) and CSS transitions across 32 modules are not covered by a global reduced-motion rule.
  2. `next build` emits `autoprefixer` warnings (`align-items: start`/`end` instead of `flex-start`/`flex-end`) in `globals.css:1941-1942`, `events.module.css`, `documents.module.css`, `jsoc.module.css`, and `LdapTeams.module.css`.
  3. `/events/[eventId]/court/{decisions,exhibits,filings,hearings}/page.tsx` are `'use client'` `useEffect` redirect wrappers (`88.1 kB` JS each) instead of 5-line Server Component `redirect()` calls.
  4. `apps/web/src/app/layout.tsx:19` hardcodes `<html lang="en">` at SSR; non-English sessions flash `lang="en"` until client `PreferencesContext` hydrates `document.documentElement.lang`.
- **Owner / Milestone:** Lead Architect (`globals.css`, `layout.tsx`) + Court cleanup — **2.7 / 2.8**.

---

## 5. Anti-AI-Slop Evaluation (Operational Software Benchmark)

Evaluated against operational command & institutional design discipline (Palantir Gotham's restrained density, Linear's typographic clarity, IBM Carbon's structured data tables, GOV.UK's plain-language task focus — without copying branding):

| Principle | Current CYRIS 2.5.5 Assessment | Concrete Verdict |
| :--- | :--- | :--- |
| **No ornamental KPI card grids / AI glow** | **Strong progress:** `Admin Overview`, `BPS Overview`, `EXCON Console`, and `Timeline` avoid decorative gradient AI cards and zero-only KPI walls (per `design-reset-2026-11.md`). `Service Status` and `System Health` clearly separate real infrastructure from simulated exercise disruptions. | **Good foundation** |
| **"One Workspace" / no nested card-in-card borders** | **Partially regressed:** `My Work` wraps service status + queue items in nested bordered panels while repeating the page title 3×; `RecordInspector` wraps every single metadata field in its own bordered mini-card (7 stacked bordered cards on `Incident`/`Case` detail instead of a clean definition list `<dl>`). | **Needs tightening (`2.6`)** |
| **Restrained visual signature & surface coherence** | **Inconsistent:** Light canvas (`#f5f6f7`) + dark sidebar (`#161a1f`) clashes with leftover dark-theme cyan `#38bdf8` code blocks, dark Cytoscape pill nodes, a pitch-black DEFCON block dropped inside a white card, and an opaque white square logo on the dark wallboard. | **High-priority fix (`2.6`)** |
| **Button hierarchy (1 primary CTA per view)** | **Violated on key specialist screens:** `Medical Detail` displays 3 competing blue primary buttons; `Evidence Detail` duplicates primary `Předat důkaz` + `Print Label` twice; `Admin Overview` shows `New notice` primary button even with no event selected. | **High-priority fix (`2.6`)** |
| **Plain, domain-accurate copy (no raw UUIDs / mixed languages)** | **Failing:** Raw UUIDs appear in `Incident`/`Case` headers & inspectors and `Medical`/`Briefings` print headers; `de`/`pl` and even `cs` specialist detail views mix 2–3 languages per viewport. | **P0 blocker (`2.6`)** |
| **Information density & mobile ergonomics** | **Mixed:** Desktop tables are mostly clean, but `Medical Queue` clips at `1440px`, monospace IDs wrap mid-code across 4 modules, and `My Work` mobile pushes all tasks below the `844px` fold due to stacked chrome + permanent help strip. | **High-priority fix (`2.6`)** |

---

## 6. Scoped Follow-Up Implementation Ownership Proposals (Issue #99)

To coordinate cleanly with Lead Architect ownership of shared foundations (`globals.css`, shared `components/common/*`, `AppShell`/`SideNav`/`TopBar`, `i18n.ts`, `api-client.ts`, and `browser-release-smoke.mjs`), remediation should be split into **5 non-overlapping PR tracks**:

| Track / PR | Milestone | Owner Scope (Non-Overlapping Files) | Findings Resolved |
| :--- | :---: | :--- | :--- |
| **Track A — Shared Tokens, Shell A11y & Polling Consolidation** | **2.6** | **Lead Architect:** `globals.css`, `AppShell.tsx`, `TopBar.tsx`, `SideNav.tsx`, `EventOperationalHoldNotice.tsx`, `RecordInspector.tsx`, `Badges.tsx`, `ReadinessContext.tsx`, `api-client.ts`, new `<ConfirmDialog>`, `docs/v2/ui-design-system.md` | `P0-01`, `P0-05`, `P1-01` (shell polling), `P1-02` (hold banner & CLS), `P1-03` (dedup/auth), `P1-06` (shell targets/headings), `P2-02` (TopBar/SideNav/ID nowrap), `P2-03` (reduced-motion, autoprefixer) |
| **Track B — Core Investigation & Registry UUID + i18n Cleanup** | **2.6** | `events/[eventId]/{incidents,cases,evidence,registry,relationships,tasks,my-work,overview}/**`, `components/{EvidencePanel,RegistryPanel,RelationshipGraph}.tsx` | `P0-02` (Incidents/Cases/Panels), `P0-03` (Investigation i18n), `P0-04` (Evidence alerts), `P1-03` (Tasks 403), `P1-04` (My Work mobile), `P1-05` (Pending 403 UX), `P1-07` (Graph & Evidence CTAs), `P2-01` (Evidence pill, Incident description) |
| **Track C — Specialist Modules (Medical, Lab, Forensics, Court)** | **2.6** | `events/[eventId]/{medical,lab,forensics,court,legal-requests,legal-library}/**` | `P0-02` (Medical print UUID, Court ID pickers), `P0-03` (Medical/Lab/Court i18n), `P0-04` (Court prompt/alerts, Forensics alerts), `P1-04` (Medical 1440px/mobile table), `P1-06` (Specialist headings/targets), `P1-07` (Medical 3× primary CTAs), `P2-01` (Lab analyst name, Medical print unit), `P2-02` (Court 9-tab layout), `P2-03` (Court SSR redirects) |
| **Track D — EXCON, Command, Wallboard, Support & Admin UX** | **2.6–2.7** | `events/[eventId]/{excon,command,scenario,evaluation,support,jsoc,briefings}/**`, `components/command/**`, `app/admin/**` | `P0-02` (Briefings print UUID), `P0-04` (Admin/Scenario/JSOC confirm/alert), `P1-01` (`DefconPanel` hidden-tab leak), `P1-02` (Support/EXCON CLS), `P1-06` (Command `h1`, Eval labels), `P1-07` (Wallboard white-box emblem, Command label collision), `P2-01` (Phase `0/2`, API `2.0.0`, Support dup date) |
| **Track E — Full 4-Locale Parity (`de`/`pl`) + Automated UX/A11y Regression Gate** | **2.7** | **Lead + QA:** `i18n.ts`, `packages/contracts/src/disruptions.ts`, CI lint rule (ban `locale === 'cs'` & native `alert`/`confirm`/`prompt`), focused contrast/heading/CLS/polling assertions in `browser-release-smoke.mjs`, optional `data-theme="dark"` | `P0-03` (`de`/`pl` full parity), `P0-01` (optional dark theme), regression prevention for `P0`/`P1` invariants |

---

*End of CYRIS 2.5.5 Baseline UX Audit (`a18c4af6`). Generated strictly read-only with zero modifications to application code, packages, configuration, or tests.*
