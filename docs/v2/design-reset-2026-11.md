# CYRIS product design reset — coordination checkpoint

Approved direction, 2026-11-29. User screenshots show 2.5.2; implementation based on PR #89 integration. Never commit production screenshots, identities or endpoints.

- Identity: replace unrelated 3D turquoise symbol with a restrained flat CYLAB-family wordmark. Proposed CYRIS mark, not a change to official CYLAB logo; validate with owner. Keep actual version visible; no repeated partner marks inside workspaces.
- Navigation: platform administration and exercise workspaces stay separate. Render only server-resolved authorized routes; multi-item sections open one at a time, active route opens its own group automatically, singleton items remain direct links. Search spans authorized groups and expands matches. Rail opens requested group. Preserve role boundaries, View As and route resolver.
- Next: harmonize page headers, filters, tables, human-readable capability names and status indicators. Keep technical codes secondary. Real health, simulated availability, operational holds and DEFCON must remain unmistakably separate.
- EXCON: action-oriented overview, scenario time, attention queue, run sheet, notices and after-action evidence. No decorative zero-only KPI grids. Never obscure warning, stale state or permission.
- Specialist workflows: evidence custody, laboratory result return, medical documentation, justice requests, JSOC training data, helpdesk, print. Preserve existing domain functions and APIs.
- Acceptance: keyboard focus, active group disclosure, search, 390/768/1440px viewport, Czech/English, long labels. Review populated and empty states. Verify no links lost from authorized resolver.
- Coordination: PR #89 integration is base; PR #90 owns runtime and global CSS changes. Use scoped CSS module for navigation; do not overwrite concurrent runtime changes. Lead must review exact combined head CI before merging. QA only focused checks for actual defects, not broad duplicate test scaffolding.
- Status: first navigation/brand implementation, not visually accepted; no build or browser verification performed in this execution. Do not declare release ready from source inspection.

## Administration pass
Shared page layout aligns platform overview, events, units and role catalog at the same left edge; removes duplicate role title; compact health strip retains real infrastructure semantics. Capability codes remain accessible via disclosure, not a wall of chips. Role names precede internal codes. No API/mutation/permission changes intended. Browser/typecheck acceptance still pending.

## Global context and EXCON pass
Compact toolbar labels, accessible names for icon-only actions, text-readable readiness and responsive wrapping. EXCON prioritizes real holds and attention, moves upcoming scheduled work before aggregate counts, preserves both scenario and real time. Zero denominators are not presented as 0% progress. Scoped CSS avoids concurrent runtime changes. Pending exact-head CI and authenticated browser verification.

## Work queue and registry pass
Work views and record lists now prioritize tasks; guidance stays available below the queue, service restriction information stays above views. Registry category navigation uses selected-state controls instead of competing primary buttons; localized category labels, responsive headers and search. Brand regression tests previously asserted retired coordinates; preserve two checks with measured current geometry and aligned favicon. CI verification pending.

## Specialist and display pass
Shared scoped operational layout applied to laboratory, digital forensics, court, medical, overview and display directory. Work views use pressed state, not competing primary actions; medical triage semantic colors stay unchanged. JSOC keeps simulation warning visible and collapses guidance; presentation keeps no-data progress absent. Overview no longer implies ACTIVE if no event is available. Existing mutation and authorization flows retained. No claim of completed visual acceptance: prior CI cancelled both jobs; rerun exact head and integrate with latest #89 before merging.

## Investigation and wallboard pass
Cases, incidents and evidence share the operational header. Team wallboard removes background gradients, decorative glow and scanlines, retaining actual team emblems, clocks, readiness text, stale state, and audio logic. Initial implementation now spans all 11 design domains; full browser acceptance and exact combined CI remain outstanding. This does not certify every specialist detail or production readiness.

## Stabilization checkpoint
Combined integration candidate had no CI jobs/checks (run 46220152649 failed before exposed jobs). Local Git clone was also blocked by DNS and pnpm/Docker are unavailable. Do not waive full CI. Brand presentation is now scoped independently of retired turquoise global rules; small-screen toolbar keeps event status visible, including stale DEFCON; rail expansion clears a retained search and stale group IDs recover when access changes. Existing authenticated specialist smoke additionally exercises active nav, one disclosure, filtering and Escape. These assertions are not yet executed.
