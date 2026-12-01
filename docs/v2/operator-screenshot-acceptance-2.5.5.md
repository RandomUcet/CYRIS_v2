# Operator acceptance — deployed v2.5.5, 30 Nov 2026

17 operator-provided screenshots, Czech locale, light theme, desktop. Do not copy personal account information or full scenario briefs into fixtures. A screenshot demonstrates layout or visible text, not API success or authorization correctness. Operator separately reports nonfunctional modules and legal requests.

| ID | Evidence / screen | Acceptance | State |
| --- | --- | --- | --- |
| UI55-01 | 225825 Communication center | Composer and queue/history visible side by side, no clipped send controls, locale, explicit confirmation and recipient count | source proposed |
| UI55-02 | 225835 My Work | Useful next action, role-specific empty state, no repeated title or event terminology | partial source proposed |
| UI55-03 | 225849 Briefings | Localized labels and read/acknowledge actions, full-width aligned, print and delivery verified | source proposed; print pending |
| UI55-04 | 225858 Legal requests | Create from central queue, pick judicial case, select team, deliver, show in recipient queue, respond and return authorized approved report, notification, revision | partial source proposed; end-to-end P0 |
| UI55-05 | 225907 Service status | Align to workspace, unknown vs available, scoped service rows, no fabricated uptime | source proposed |
| UI55-06 | 225916 Support | Compact list/detail, readable timestamps, clear action and reassignment, active and archived queues | queued |
| UI55-07 | 225924 Command | Consistent DEFCON, translated severity/timeline, authorized crisis workspace independent of EXCON | queued |
| UI55-08 | 225932 EXCON | Unified operational center, actual controls, consistent labels | PR #118 source pending |
| UI55-09 | 225941 Run sheet | Consolidate actions, remove redundant links/large helper blocks, phase/inject lifecycle | partial #118 |
| UI55-10 | 225952 Generator | Compact history, full prompt on demand, persistent job actions and Spark timing | partial source proposed |
| UI55-11 | 230008 AAR | Localized UI, permission-scoped publish, no silent failure, populated objective and observation evidence | partial source proposed |
| UI55-12 | 230050 Availability | Two aligned panels, no needless scroll, explicit actual write lock vs app restriction | PR #118 source pending |
| UI55-13 | 230105 Users | Human-friendly identifiers, separate actions, roles and membership clarity | partial source proposed |
| UI55-14 | 230112 Roles | Localized display names and descriptions, technical identifiers secondary | partial source proposed |
| UI55-15 | 230122 Permission detail | Dedicated readable permission matrix rather than tiny nested scroll, scope clarity | source proposed |
| UI55-16 | 230137 Units | Human-readable names prioritized, compact actions, localized types | partial source proposed |
| UI55-17 | 230148 Events | Consolidated event controls, secondary action menu, lifecycle and audit | queued |

Legal request P0: existing service requires COURT_READ on the associated case plus request rights and recipient scope; a notification alone cannot grant access. Do not loosen whole-case visibility. Implemented source proposal: targeted request-only recipient projection and direct reply route; preserve revocation, unit membership, linked report approval and requester access checks. Verify existing My Work and notification projection with actual role profiles. Existing global queue had no create action and reply picker only offered evidence/document despite supporting other report types. This patch adds canonical case selection and reuses the existing panel; specialist links use matching search type. Assigned responders can now use event inbox and My Work without case access; the case link is hidden when denied. New notifications use the inbox. The request content is explicitly addressed, not an automatic case or report disclosure. End-to-end role fixture, actual permission profiles, existing notification links, report release and browser acceptance remain open.

Cross-cutting: every supported locale (cs/en/de/pl), seeded realistic populated plus empty/loading/error/stale, normal and narrow viewport, light/dark, keyboard and role matrix. Keep operational participant labels immersive; preserve internal provenance and external document marking. No visual acceptance until screenshots and actual actions pass. Spark legal corpus AI-04 continues in #119. Track exact commit CI; no production mutation.

Supplemental legal-request-responder template: exactly COURT_REQUEST_READ/RESPOND at EVENT scope, no case, evidence or report grant. Review exposes it for relevant canonical specialist teams; explicit admin selection, exact template validation, active membership checks and audit via existing assignment path. Existing definitions and assignments are untouched. For existing events initialize missing templates then select appropriate staff in team profile review. Custom teams require explicit role management. Browser and role-specific tests pending.

Role matrix expands across all columns, shows localized known stock names and common permissions in four languages, retains technical key and actual grant scope. Custom names and unknown keys remain literal; descriptions and remaining keys still need locale coverage. No visual acceptance yet.

Roster now collapses synthetic local-account identifiers (still available on demand); unit table prioritizes names and keeps technical codes secondary; My Work empty state offers only available work views and workspace-resolved links. Full locale and browser review remain required.
