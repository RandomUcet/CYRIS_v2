# CYRIS 3.0.0 — proposed release train to CzechCybertron 2027

Planning checkpoint: 30 November 2026. This is a proposed version allocation and acceptance plan, not a calendar promise or assertion that a capability is complete. Retain all 22 master backlog IDs; this file does not supersede the master roadmap or ledger. Existing functionality must remain compatible or receive an explicit migration path. No production mutation from engineering/QA branches.

## Release train

| Milestone | Tracks (primary acceptance; dependencies continue across releases) | Exit criteria |
|---|---|---|
| 2.5.5 | REL-01, SEC-01, UX-01–03, QA-01 | Stabilization. Exact #112 tree passed all 3 CI jobs (ec82421, 46468133237); #113 medical preservation still requires exact verification. Record 200-user saturation and skipped tests; avoid disabling admission or ACL. Version and immutable assets, upgrades, rollback and browser workflows verified on final head. |
| 2.6.0 | DOM-01–04, UX-02, SEC-01 | End-to-end multidisciplinary record workflows; investigator → evidence custody/checklists → specialist assignment/approval → original requester/team report and notification; medical handoff/receipt/expert report, prosecutor/defence/judge and controlled disclosure; licence issuer/holder/date/history. Each role passes list/detail/action/search/direct URL and print acceptance, including negative tests. |
| 2.7.0 | EX-01–02, AI-01–03, UX-03–04 | EXCON scenario phases/inject prerequisites, approvals, delivery/acknowledgement; DEFCON transition-only sound, clock and distinct exercise/platform states; DGX Spark generation quality and measured queue/inference/publication; contextual architect and bounded assistant/observer; no silent fallback or hidden scenario leakage. |
| 2.8.0 | OPS-01–03, ADM-01, INT-01, REL-01, SEC-01 | Independent monitoring/alerts, host collector, maintenance action catalog, tested recovery and deployment; test account/session expiry and directory fallback; retention with writer isolation, dependency review and real off-host recovery before full apply; read-only CYLAB telemetry distinct from simulated JSOC. |
| 2.9.0 | EX-03, QA-01, UX-01–04, all earlier tracks | AAR rubrics/stats, audit/report exports/print and retention; four-locale visual and keyboard review across roles and devices; mixed-role load/failure/recovery test, synthetic and actual Spark acceptance, operator manuals and pilot rehearsal. No unapproved P0/P1 blocker. |
| 3.0.0 | All 22 tracks | Final exact-head regression, no unresolved critical workflow/security/data-loss regressions, approved target capacity measured on intended hardware, production-derived independent restore and update/rollback evidence, user/operator pilot acceptance and published signed-off release evidence. |

## Non-negotiable invariants

- Preserve all historical requirements and capabilities. Every optimization must show equivalent authorized results or explicitly documented behavior/contract changes. No dropped records, skipped ACL, disabled audit, or automatic publication of drafts.
- User-facing validation includes canonical role, active grants, revocation, View As, foreign event, restricted records, and stale index cases.
- Security, integrity, completeness, workflow correctness and accessibility precede throughput; keep overload limits until measurements justify a bounded change. A 503 is a failure even if intentional backpressure; do not hide it.
- Medical, court, evidence, laboratory and audit workflows require actual synthetic end-to-end tests, not only source string assertions.
- Distinguish implemented / verified in stated environment / integrated / published / operator-accepted. Never count an externally deferred gate as passed.
- Separate active release fixes from next milestone branches; do not repeatedly cancel long exact-head CI.

## Planning horizon (not a delivery commitment)

A realistic planning range is roughly 8–16 focused development weeks from this checkpoint for a feature-complete, pilot-tested 3.0.0 if scope remains stable, reviews and CI are available, and physical host/Spark access is supplied. Allow extra contingency for unresolved cross-domain and production acceptance; availability, not elapsed wall time alone, governs completion. Use acceptance gates, not estimated percentages or number of commits, as the release definition. Maintenance and further improvements continue after 3.0.0.

## Current blockers and immediate return actions

- #113 medical destination preservation: exact CI 46472247600 running; do not integrate without real browser result.
- 2.5.5 exact benchmark ec82421, run 46468186343: 0% errors through 100 synthetic concurrent users; 200 users warm 33.14% 503, no 500/timeouts, ~3 s drain. Investigate separately using classified failures, admission/DB/Redis evidence and repeatable same-runner comparisons; no capacity claim at 200.
- R2 production-derived off-host recovery is operator-deferred, not passed. Real host, storage, Spark, and intended hardware tests require access/operator cooperation.
- Verify API compatibility for registry page envelope and page-local search count; document integration migration. Do not silently restore unbounded queries.
- Existing legacy locale strings and human visual review remain open; the new keys alone are not complete localization.

Primary sources: [master roadmap](roadmap-2027.md), [delivery ledger](delivery-ledger.md), [2.5.5 release scope](../releases/2.5.5.md), [capability map](cyris-capability-map.md), [benchmark](load-benchmark.md).
