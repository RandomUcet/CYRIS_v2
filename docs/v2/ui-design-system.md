# CYRIS Design System & CYLAB Product Identity

> **Cybertron Registry & Intelligence System (CYRIS)** — Operational exercise management platform developed by **CYLAB** for **CzechCybertron**.
> **Product Personality:** Shared visual DNA with the CYLAB ecosystem (restrained light neutral canvas, CYLAB graphite `#313131` navigation chrome, `#E15C19` orange brand marker), paired with CYRIS's distinct operational steel-blue secondary accent (`#1E607A`), split inspectors, dense tables, and strict separation between simulated exercise records and real platform administration.

---

## 1. Visual Foundations & Semantic Tokens (`apps/web/src/app/globals.css`)

### Brand & Ecosystem DNA (Shared with CYLAB)
- **CYLAB Brand Orange (`--cylab-orange`):** `#E15C19` (`#C94E12` hover; `#E86A2C` in dark mode). Reserved strictly for brand recognition (initial `C` signal mark in `CyrisWordmark` / `icon.svg`), active navigation section accent, brand rules (`.login-brand`), and the primary brand CTA on Sign-in.
- **CYLAB Graphite (`--cylab-graphite`):** `#313131` (`#3B3B3B` elevated, `#454545` hover, `#4A4A4A` border). Used for the collapsible application navigation rail and authentication header bar.
- **Work Surfaces (Light Default):** Neutral cool canvas `--bg-canvas: #F5F6F7`, working panel `--bg-panel: #FFFFFF`, subtle secondary surface `--bg-surface: #F0F2F4`, crisp borders (`#E7EAEE` subtle, `#D9DEE5` default, `#B8C1CC` strong).

### CYRIS-Specific Operational Palette
- **Operational Accent (`--accent-primary`):** Steel-blue / petrol `#1E607A` (`#174B60` hover, `rgba(30, 96, 122, 0.11)` active tint, `#1E607A` focus ring, `--btn-primary-bg: #1E607A`). Distinguishes operational navigation, links, active contextual selection, and interactive focus from CYLAB brand orange and from semantic statuses.
- **Functional Status Colors (Never Blended with Brand Orange):**
  - Success / Clear: `--status-success: #10B981` (`#34D399` in dark mode)
  - Warning / Caution: `--status-warning: #F59E0B` (`#FBBF24` in dark mode)
  - Danger / Critical / Blocked: `--status-danger: #EF4444` (`#F87171` in dark mode)
  - Info / Telemetry: `--status-info: #0EA5E9` (`#38BDF8` in dark mode)
  - Restricted / Judicial Seal: `--status-restricted: #8B5CF6` (`#A78BFA` in dark mode)
  - Neutral / Archived: `--status-neutral: #64748B` (`#94A3B8` in dark mode)
- **Dark Theme (`:root[data-theme="dark"]`):** Deep graphite canvas (`#17191C`), elevated panels (`#1F2226`), subtle surface (`#262A2F`), crisp borders (`#353B43`), high-contrast slate text (`#F1F5F9` / `#B8C0CC`), `#222426` sidebar (`--bg-sidebar-hover` `#35383C`), `#E86A2C` orange, `#4EA3C4` link/focus accent, and `#1D6480` primary action fill (`--btn-primary-bg`, maintaining WCAG AA+ white-text contrast on `btn-primary` and `.topbar-broadcast-trigger`).

### Typography, Spacing & Geometry
- **Sans-serif:** `system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif` (13px base body, tabular numerals for counts, compact 18–22px page titles).
- **Monospace:** `ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace` for readable operational identifiers (`CASE-0001`, `INC-0001`, `FOR-0001`, `LAB-0001`, `MORAVA-T01`) — raw database UUIDs are **never** primary user-facing identifiers.
- **Density Scale:** `4px` (`--space-1`) to `24px` (`--space-6`), table row target `--table-row-height: 36px`, modest radii (`2px` xs, `4px` sm, `6px` md). Borders replace heavy shadows (`--shadow-sm: none`, max `0 2px 10px` on overlays/cards).

### Explicitly Forbidden Patterns (Anti-Slop Gate)
- No excessive border-radius (`>= 12px` card wrappers), glassmorphism, decorative neon glows, or gradient fills.
- No nested card-in-card dashboard grids or oversized KPI hero tiles with placeholder metrics.
- No overloaded badge walls, inconsistent button heights inside a toolbar, or mixed-language chrome across CS/EN/DE/PL.
- Never blur simulated exercise data (casualties, DEFCON, injects, JSOC synthetic logs) with live platform controls (operational holds, TLS/origin readiness, real local tester account suspension).

---

## 2. Reusable Foundations

| Component / Pattern | Location | Contract & Standards |
| --- | --- | --- |
| App Shell & Rail | `AppShell.tsx`, `SideNav.tsx`, `SideNav.module.css` | Collapsible (`210px` / `52px`), `#313131` CYLAB graphite, 1 expanded module group at a time, mode switch cleanly separates **Operation** from **Administration**, keyboard-accessible module filter, `44px` minimum mobile hit targets. |
| Top Utility Bar | `TopBar.tsx`, `TopBar.module.css` | Compact `44px` utility bar with active exercise badge, readiness indicator, `Cmd+K` global search (`CommandPalette`), quick broadcast, locale/theme preferences, and account menu. |
| Record Header & Tabs | `OperationalWorkspace.module.css` | Single sticky/top title row with human-readable ID pill, single status pill, primary workflow action bar, and horizontal section tabs that reflow cleanly at `390px`. |
| Tables & Filters | `AdminWorkspace.module.css`, workspace lists | Single-line compact search + filter strip restoring keyboard focus on reset, distinct error vs empty states (`role="alert"` vs `EmptyState`), monospace primary code column + human name. |
| Contextual Inspectors | Split drawer / right rail (`380px`) | Keep list context visible while inspecting/acting; Escape returns focus to trigger cleanly; print views share exact canonical record authorization. |

---

## 3. Priority Reference Screens — Architectural & Visual Direction

### Track A — Implemented / P0 Reference Foundations (`ag/cylab-design-foundation`)
1. **Sign-in (`apps/web/src/app/page.tsx`, `.login-card`):** Compact `420px` rectangular surface (`6px` radius, `1px` border), CYLAB graphite header (`#313131`) with crisp white+orange `CyrisWordmark`, `3px` `#E15C19` top/bottom signal rule, local/LDAP/OIDC selector preserving clean focus states, high-contrast `#E15C19` primary Sign-in CTA, and restrained `CzechCybertron · CylabLogo` footer.
2. **Shared Shell, Theme Switching & 4-Locale Consistency (`SideNav.module.css`, `TopBar.tsx`, `PreferencesContext.tsx`, `DataTable.tsx`, `admin/layout.tsx`, `i18n.ts`):**
   - Tokenized CYLAB graphite sidebar (`--bg-sidebar-hover`) + `#1E607A` / `#4EA3C4` active operational states on light `#F5F6F7` and `:root[data-theme="dark"]` `#17191C` canvases.
   - End-to-end **Light / Dark / System** appearance preference in `PreferencesContext` (`cyris_theme` localStorage persistence + `prefers-color-scheme: dark` sync + `document.documentElement.dataset.theme`), exposed via a 4-locale segmented toggle (`pref.theme*`) inside the `TopBar` user menu (with `pref.language` Polish `Język` fix).
   - 4-locale (`cs`/`en`/`de`/`pl`) coverage on shared `DataTable` pagination controls and `AdminLayout` access boundaries.
   - Verified on `1440px` desktop + `390px` mobile across Sign-in, My Work, Tasks, Cases, Forensics, Communications, EXCON, and Admin System Health (`0` page errors, `0` 5xx responses, `0px` horizontal overflow).

### Track B — P0 Beta Administration Spec (Coordinate with UI Owner for `#373`)
3. **Platform User Administration (`/admin/users` + unified `#373` account workflow):**
   - Unified filterable table: columns `Display Name & Email`, `Auth Source` (`LOCAL` · Temporary vs `LOCAL` · Permanent vs `LDAP` vs `OIDC`), `Account Status` (`ACTIVE`, `SUSPENDED`, `DISABLED`, `EXPIRED`), `Validity / Expires`, `Assigned Exercises / Roles`, `Actions`.
   - Duplicate display names always show secondary email disambiguation line (never plain `"Jan Novák"` ambiguity).
   - Single administrator creation drawer supporting **Temporary (1–168h, default)** and explicit **Permanent** local tester mode (`validityMode: 'PERMANENT'`), bounded pagination (no `100`-account ceiling), one-time `no-store` credential reveal box on create / password reset, and explicit `Suspend` / `Reactivate` / `Revoke Sessions` row actions with confirmation & audit notice.

### Track C — Operational Workspace Blueprints (Iterative Conformance)
4. **Participant Dashboard & My Work (`/events/[eventId]/my-work`):** Urgent tasks & unread briefings at top without giant KPI hero cards; expandable request/result tracker with monospace IDs and direct record deep links.
5. **Exercise Overview (`/events/[eventId]/overview`):** Operation status, own unit summary, briefing acknowledgement bar, and quick workspace links.
6. **Tasks & Assignments (`/tasks`, `/tasks/[taskId]`):** Compact split/list table (`Task #`, `Title`, `Priority`, `Assignee/Unit`, `Status`, `Due`), contextual claim/acknowledge/start/complete toolbar, linked source provenance.
7. **Cases & Incidents (`/cases`, `/incidents`):** Tabbed single-surface dossier combining summary, linked evidence, attached Legal Research Notes, related tasks, and paginated activity timeline.
8. **Evidence & Forensic / Lab Workspaces (`/evidence`, `/forensics`, `/lab`):** Strict separation between requester intake manifest and analyst protocol/findings/conclusion until lead approval; explicit custody checklist and `SIMULACE / EXERCISE ONLY` watermark on print templates.
9. **Communications & Briefings (`/communications`, `/briefings`):** Split folder rail (`Inbox`, `Drafts`, `Sent`, `Archive`, `Authorized Outbound Email`) + conversation view with per-user read/archive state, outbound PII attestation, and clear `QUARANTINED` / reconciliation badges; print-ready briefing sheet.
10. **EXCON, Platform Admin & System Health (`/excon`, `/excon/availability`, `/admin`, `/admin/health`):** Strict visual separation between **real platform controls** (write-lock operational holds, real `/health/ready` store probes, trusted origin status) and **exercise simulation controls** (scenario phases, injects, DEFCON readiness, Spark synthetic generation).
