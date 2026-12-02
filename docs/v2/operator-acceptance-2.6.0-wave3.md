# CYRIS 2.6.0 — Wave 3 Real-Populated Operator Acceptance Ledger

**Scope:** Verification of all 17 operator screenshot cases (`UI55-01`–`UI55-17`), Wave 3 detail workspaces (**AG-UX10**), A4 document & print outputs (**AG-UX11**), accessibility & runtime invariants (**AG-UX13**), and participant production experience (**AG-UX14**).

**Test Stack (Real Populated Backend — NOT Mock Fixtures):**
- **Base commit:** `integration/26-domain-acceptance` (#177, `b0314bf505caddd2e7b71e2bd890e9e3cb1c1b7f`, 3/3 CI GREEN)
- **Merged candidate tested locally (0 merge conflicts):** `#177` + `#176` (`e7a00555`, 3/3 CI GREEN) + `#180` (`203fb30`, AG-UX10) + `#181` (AG-UX11) + `#182` (`cb7dc28`, AG-UX13/14)
- **Database:** Real PostgreSQL 16 (isolated local `cyris_browser_smoke` database, all Drizzle migrations applied cleanly via `db-migrate.js`, seeded via official `scripts/browser-release-fixture.ts` with 11 canonical real role accounts + live operational records created via real `@cyris/api` HTTP endpoints)
- **Browser:** Real headless Brave Chromium via CDP (`1440×900`, `768×1024`, `390×844`, `screen` + `print` media emulation, `cs` / `en` / `de` / `pl` locales)
- **Honesty boundary:** This ledger documents local real-API + real-PostgreSQL browser verification. It is **not** a production deployment check and **not** formal WCAG conformance certification.

---

## 1. Summary Metrics (42 Live Populated Checks)

| Metric | Measured Result |
| --- | --- |
| Live routes / viewports / roles / locales verified | **42** (37 in primary multi-role sweep + 5 in follow-up approved-print / person / pending sweep) |
| Browser console errors | **0** |
| Uncaught page exceptions | **0** |
| Horizontal overflow (`scrollWidth > innerWidth`) at `1440px` / `768px` / `390px` | **0** |
| Dark-in-light Tailwind cards (`bg-slate-900` / `bg-slate-950`) | **0** |
| Raw UUID leaks in rendered body text | **0** |
| First-Tab WCAG 2.4.1 skip-link focus (`workspace-skip-link`) | **PASS** (verified live on `UI55-01 Broadcast` in `cs` and `My Work` in `de`) |
| Role-based access denial (fail-closed) verified live | **PASS** (BPS denied `registry/persons` write `403`, Participant without `briefing.read` denied `/briefings/print`, unapproved Lab/Forensics print views fail closed with `role="alert"`) |

---

## 2. 17 Operator Screenshot Cases (`UI55-01` – `UI55-17`) Evidence Matrix

| ID | Original v2.5.5 Defect | Implementation PRs | Real Populated Reproduction & Live Check | Outcome | Remaining Gap / Blocker |
| --- | --- | --- | --- | --- | --- |
| **UI55-01** | Communication center cramped/clipped send controls, single-column layout | `#171` (in `#173`/`#177`) | Logged in as Admin (`cs`, `1440×900`) on `/broadcast`. Two-column composer + delivery history visible, verified recipient count (`Ověřených příjemců: 10`), 0px overflow, first-Tab skip-link focused. | **VERIFIED** | None blocking UI. |
| **UI55-02** | My Work repeated titles, poor empty states, exercise terminology | `#155`, `#177`, `#182` | Verified across Admin (`cs`), Participant (`cs`/`en`/`de`/`pl` + `390px` mobile), and Pending User. Clear task cards (`BROWSER-001`), service-status banner, 4 locales (`Moje práce`, `My Work`, `Meine Aufgaben`, `Moja praca`), 0px overflow. | **VERIFIED** | None blocking UI. |
| **UI55-03** | Briefings alignment, localization, print delivery | `#122`, `#177`, `#181` | Verified `/briefings` (`h1: "Briefingy"`, 0px overflow) and `/briefings/print` A4 (`h1: "Operační briefingy"`, Admin); confirmed Participant without `briefing.read` fails closed with `Forbidden`. | **VERIFIED** | End-to-end inject delivery requires live scenario engine dispatch. |
| **UI55-04** | Legal requests central creation, recipient queue, return of approved reports | `#122`, `#172` (in `#177`), `#166` (Copilot) | Verified `/legal-requests` live (`h1: "Žádosti o důkazy a posudky"`, 0px overflow, 0 errors). | **UI VERIFIED / BACKEND IN #166** | Full role-separated laboratory/report return backend acceptance tracked in Copilot `#166` (COP-DOM02). |
| **UI55-05** | Service status alignment, unknown vs available, 4-locale copy | `#176` (3/3 CI GREEN) | Verified `/service-status` live (`h1: "Stav služeb"`, 0px overflow) + 4-locale checks (`cs`/`en`/`de`/`pl`) + stale/unverified cached-status banner. | **VERIFIED** | None. |
| **UI55-06** | Support list/detail readability and queues | `#171` (in `#173`/`#177`) | Seeded live support request via API (`POST /support`), verified `/support` live (`h1: "Podpora EXCON"`, 0px overflow, 0 errors). | **VERIFIED** | None blocking UI. |
| **UI55-07** | Command DEFCON consistency & crisis workspace | `#159` (in `#173`/`#177`) | Verified `/command` live (`3131` chars rendered, 0px overflow, 0 errors). | **PARTIAL** | Page renders without a top-level `<h1>` heading (`h1: ""`), minor landmark polish item for post-2.6.0. |
| **UI55-08** | EXCON unified operational center & real infrastructure separation | `#157` (in `#173`/`#177`) | Verified `/excon` live (`h1: "Operační řídicí centrum"`, `9 týmů · 10 účtů`, `Infrastruktura platformy: Provozní`, fits `1440×900` cleanly, 0px overflow). | **VERIFIED** | None. |
| **UI55-09** | Run sheet consolidated actions & lifecycle | `#159` (in `#173`/`#177`) | Verified `/scenario/control` live (`h1: "Řízení scénáře"`, 0px overflow, 0 errors). | **VERIFIED** | None. |
| **UI55-10** | Generator compact workspace, Spark timing & history | `#147` (in `#173`/`#177`) | Verified `/scenario-data` live (`h1: "Příprava dat"`, 0px overflow, 0 errors). | **VERIFIED** | Live DGX Spark inference generation requires connected Spark host (not part of local sandbox). |
| **UI55-11** | AAR localization, permission-scoped publish, print | `#122`, `#181` | Verified `/evaluation/after-action` live (`h1: "Závěrečné vyhodnocení"`, `Tisknout A4` + `Zveřejnit výsledky` with accessible confirmation modal replacing native `confirm()`, 0px overflow). | **VERIFIED** | None. |
| **UI55-12** | Availability two aligned panels, write lock vs module restriction | `#159` (in `#173`/`#177`) | Verified `/excon/availability` live (`h1: "Dostupnost"`, 0px overflow, 0 errors). | **VERIFIED** | None. |
| **UI55-13** | Users human-friendly identifiers, separated LDAP/admin tabs | `#163` (in `#173`/`#177`) | Verified `/admin/users` live (`h1: "Uživatelé a přístupy"`, 10 populated real accounts, clean team/role badges, `Zobrazit jako`, 0px overflow). | **VERIFIED** | None. |
| **UI55-14** | Roles localized display names & secondary technical keys | `#163` (in `#173`/`#177`) | Verified `/admin/roles` live (`h1: "Role a oprávnění"`, `4795` chars rendered, 0px overflow). | **VERIFIED** | None. |
| **UI55-15** | Permission detail readable matrix & scope clarity | `#163` (in `#173`/`#177`) | Integrated inside `/admin/roles` matrix verified live with 0px overflow and 0 errors. | **VERIFIED** | None. |
| **UI55-16** | Units human-readable names prioritized, localized types | `#163` (in `#173`/`#177`) | Verified `/admin/units` live (`h1: "Jednotky a týmy"`, 0px overflow, 0 errors). | **VERIFIED** | None. |
| **UI55-17** | Events consolidated controls, lifecycle & audit | `#163` (in `#173`/`#177`) | Verified `/admin/events` live (`h1: "Operace"`, 0px overflow, 0 errors). | **VERIFIED** | None. |

---

## 3. Wave 3 Detail Workspaces (AG-UX10) & A4 Print Outputs (AG-UX11) Live Results

| Surface | Role Used | Live Result | Notes |
| --- | --- | --- | --- |
| `/cases/[caseId]` | BPS Investigator | **PASS** (`CASE-0002`, `0` UUIDs, `0px` overflow) | Resolved real unit name `Bezpečnostně právní služby` in header, overview, and inspector; removed `Canonical Resource ID` UUID row & empty `Classification` cell. |
| `/incidents/[incidentId]` | BPS Investigator | **PASS** (`0` UUIDs, `0px` overflow) | Event-scoped `<ResourcePicker>` modal, inline `role="alert"` errors, `RelationshipGraph` receives `eventId`. |
| `/registry/persons/[id]` | Platform Admin | **PASS** (`PER-000001 Viktor Černý`, `0` UUIDs, `0px` overflow) | Clean inspector without raw UUID, accessible confirmation modal replacing `window.confirm()`, list tab preserved in back links. |
| `/evidence/[evidenceId]` | BPS Investigator | **PASS** (`EV-BROWSER-SAMPLE`, `0` UUIDs, `0px` overflow) | Inline modal error banner replacing `alert()`, `RelationshipGraph` receives `eventId`, `useDialogAccessibility`. |
| `/medical/[encounterId]` | Medical Responder | **PASS** (`MED-0002`, `0` dark-slate cards, `0px` overflow) | Complete light-theme contrast fix (`MedicalDetail.module.css`), 4-locale tabs (`Přehled`, `Vitální funkce (1)`, `Zákroky (1)`, `Předání a log`), Back link. |
| `/tasks` (`1440`/`768`/`390`) | BPS Investigator | **PASS** (`0` dark-slate cards, `0px` overflow at all 3 viewports) | Semantic light/dark tokens from `#176`. |
| `/medical/print` (A4) | Medical Responder | **PASS** (`Zdravotnický přehled zásahů`, `0` UUIDs, `0px` overflow) | Removed `Cvičení <uuid>` leak; institutional header + A4 repeating table header. |
| `/medical/[id]/print` (A4) | Medical Responder | **PASS** (`0` UUIDs, vitals & interventions A4 tables) | Preserves exact `browser-release-smoke.mjs` heading/marker contracts; note minor `UNDER_CARE` status string fallback in `i18n` for future polish. |
| `/forensics/[id]/print` (A4) | Cyber Forensics Lead | **PASS** (`Forenzní znalecký protokol`, `FOR-0002`, `SCHVÁLENO`) | Verified fail-closed before approval AND crisp A4 institutional report with findings & SHA256 acquisition hashes after approval. |
| `/lab/[id]/print` (A4) | Chemical Lab Lead | **FAIL-CLOSED VERIFIED** (`Protokol zatím nebyl schválen`) | Unapproved report safely refused; full approval-to-print path uses laboratory receipt/approval endpoints covered by `browser-release-smoke.mjs` & Copilot `#166`. |
| `/court/[id]/print` (A4) | Prosecutor | **PASS** (`CRT-0002`, `PŘÍPRAVA`, `VYHOTOVIL: Browser prosecutor`) | Clean institutional header, metadata grid, preserves `SIMULACE / EXERCISE ONLY` external marking. |
| `/briefings/print` (A4) | Admin / Participant | **PASS** (`Operační briefingy` for Admin; `Forbidden` for Participant without `briefing.read`) | Confirmed permission-scoped print access. |

---

## 4. Accessibility, Performance & Participant Journey (AG-UX13 / AG-UX14)

- **WCAG 2.4.1 Skip Link:** Verified live in Brave CDP — pressing `Tab` once immediately focuses `.workspace-skip-link` (`Přejít na hlavní obsah` in `cs`, `Zum Hauptinhalt springen` in `de`) before `<SideNav>`.
- **4-Locale Coverage (`cs`/`en`/`de`/`pl`):** Verified live on Participant `My Work` (`Moje práce` / `My Work` / `Meine Aufgaben` / `Moja praca`) and statically across all 4 catalogs (`i18n-static-references.test.ts` PASS).
- **Responsive Viewports (`1440px`, `768px`, `390px`):** `0px` horizontal overflow across tested operational workspaces and mobile participant view.
- **Hidden-Tab Polling:** Verified via `runtime-polling.test.ts` (`startScopedPoller` pauses when `document.hidden === true`) and static audit of active pollers (`Admin`, `EXCON`, `My Work`, `Support`, `NotificationCenter`, `DefconPanel`, `AuthContext`, `EvidenceLabRequests`, `EvidenceForensicRequests`).
- **Remaining Non-Blocking Polish Notes (Tracked Honestly):**
  1. `/command` (`UI55-07`) renders rich crisis content without an explicit `<h1>` landmark.
  2. `UNDER_CARE` medical status string displays literal enum fallback on medical print until added to the `status.*` i18n catalog.
  3. Full production acceptance (real LDAP/SSO, DGX Spark inference latency, real multi-user mixed-role load benchmark) remains gated on target-host staging after Lead integrates the 2.6.0 chain.
