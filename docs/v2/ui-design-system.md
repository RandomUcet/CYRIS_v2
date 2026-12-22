# CYRIS Design System & CYLAB Product Identity

> **Cybertron Registry & Intelligence System (CYRIS)** — Operational exercise management platform developed by **CYLAB** for **CzechCybertron**.
> **Visual Language (v2.7.3 — CYRIS Signature Balanced):** Graphite outer frame (`#2b2d30` / `#313131`), narrow topbar, collapsible sidebar with layered `C` artwork in free bottom space, signal orange (`#e15c19`) chamfered active navigation, chamfered main work sheet, dark-orange (`#b93d0a`) chamfered primary actions, and petrol (`#1d6076` light / `#8cc9da` dark) links and focus markers. The Login and Operation Selection screens remain visually unchanged.

---

## 1. Visual Foundations & Semantic Tokens (`apps/web/src/app/globals.css`)

### Brand & Shell Palette
- **CYLAB Signal Orange (`--cylab-orange`):** `#E15C19` (dark `#F06E2D`). Used for the CYLAB/CYRIS brand marks (keeping the orange `Y` on dark surfaces via `public/brand/cylab-dark.svg`), active chamfered sidebar item, and active tab underline.
- **Primary Action Fill (`--btn-primary-bg`):** `#B93D0A` (hover `#9A3208`), chamfered corner (`clip-path`), maintaining high contrast with white text.
- **CYLAB Graphite (`--cylab-graphite`):** `#313131` (shell outer frame, narrow topbar, collapsible sidebar with subtle static `SidebarArtwork`). Topbar popovers keep independent surface/text tokens so dropdown menus remain high-contrast in both themes.
- **Operational Links & Focus (`--accent-primary`):** Petrol `#1D6076` in light mode, `#8CC9DA` in dark mode.
- **Calm Work Surfaces:** Light canvas `#F3F4F6` with `#FFFFFF` chamfered `.workspace-main-sheet`; Dark canvas `#141618` with `#1D2024` sheet, high-contrast neutral text, restrained borders, and zero neon glow or decorative gradients.
- **Semantic Status Colors:** Success (`#10B981`/`#34D399`), Warning (`#F59E0B`/`#FBBF24`), Danger (`#EF4444`/`#F87171`), Info (`#0EA5E9`/`#38BDF8`), Restricted (`#8B5CF6`/`#A78BFA`), Neutral (`#64748B`/`#94A3B8`).

### Typography, Density & Geometry
- **Sans-serif:** `system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif` (13px base body, tabular numerals for counts).
- **Monospace:** `ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace` for readable operational identifiers (`CASE-0001`, `INC-0001`, `TSK-0001`, `LAB-0001`, `FOR-0001`). Raw UUIDs are never primary user-facing identifiers.
- **Anti-Slop Gate:** No glassmorphism, neon glows, oversized KPI hero tiles, nested card-in-card grids, or mixed-language chrome across CS/EN/DE/PL.

---

## 2. Reusable Foundations & Interaction Rules

| Component / Pattern | Location | Contract |
| --- | --- | --- |
| App Shell & Rail | `AppShell.tsx`, `SideNav.tsx`, `TopBar.tsx`, `SignInArtwork.tsx` | Graphite outer frame, collapsible rail (`210px`/`52px`) with bottom `SidebarArtwork`, chamfered main sheet, mode switch cleanly separating **Operation** and **Administration**, `44px` mobile hit targets. |
| Binary Switch | `BinarySwitch.tsx`, `BinarySwitch.module.css` | Unified immediate binary toggle modeled on the LDAP toggle: lucide `ToggleRight`/`ToggleLeft` (18px), green outline/text (`Povoleno`/`Zapnuto`) and gray (`Zakázáno`/`Vypnuto`), `role="switch"`, `aria-checked`, keyboard + focus, double-click lock, server-truth updates + error reporting. Used only for immediate binary settings (not form checkboxes, bulk selects, or consents). |
| List-First & Detail Workspaces | `OperationalWorkspace.module.css`, `FilterBar.tsx`, `DataTable.tsx`, `RecordInspector.tsx` | Cases, Incidents, Evidence, and Registry open full-width list-first without auto-opening the first record. Detail views use horizontal content-driven tabs with chamfered active underlines. |
| Return-to-List State | `lib/list-location.ts`, `hooks/useListScrollMemory.ts` | URL query keeps only whitelisted bounded filter params (no secrets/drafts). Scroll memory is isolated by `userId:viewAsId:eventId:listKey:query` and restored on both in-app Back and browser Back across Cases, Incidents, Evidence, Registry, Tasks, and My Work. |
| Clean Admin & LDAP Overview | `admin/settings/identity/page.tsx`, `LdapProviderForm.tsx` | Overview table shows strictly **Provider, Type, Status (`BinarySwitch`), Actions**. Endpoint URLs and stored-credential indicators live inside the editor; plaintext secrets are never exposed. |
| EXCON Quick-Release Hardening | `excon/page.tsx`, `lib/excon-workspace.ts` | Re-validates scope, permissions, read-only mode, operational holds, snapshot freshness, and target state at confirmation; distinguishes paused scenario clock from operational holds; prevents double-submits and never auto-retries ambiguous outcomes. |
| Light / Dark / System & 4-Locale | `PreferencesContext.tsx`, `i18n.ts` | Persisted theme switching (`cyris_theme`) and CS/EN/DE/PL coverage across shell, tables, dialogs, and switches. |
