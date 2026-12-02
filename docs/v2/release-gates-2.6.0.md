# CYRIS 2.6.0 — release gate checkpoint (2 Dec 2026)

## Active evidence reference — #190

Published baseline v2.5.5; main `a18c4af6f7ed2e2251118ba7066b261e6ef46df4`. Reviewed candidate `1cf51dd444523b4c95a8a98a2ec3731a69ff18cf` (before Wave 6); exact [CI 46884282122](https://github.com/RandomUcet/CYRIS_v2/actions/runs/46884282122) 3/3 PASS. Main-target [CI 46888021554](https://github.com/RandomUcet/CYRIS_v2/actions/runs/46888021554) in progress at review; validate build/typecheck/regression and retention/migration steps succeeded, but the overall run is not yet a pass.

| Gate | State | Evidence / remaining action |
|---|---|---|
| R1 | OPEN | Freeze scope after individual disclosure revocation and final blocker review; no unrelated expansion. |
| R2 | DEFERRED, NOT PASS | Production-derived off-host recovery deferred; isolated encrypted four-store restore is not production proof. |
| R3 | PARTIAL | Populated browser smoke and six-domain Wave 5 workflows; individual revocation and final human/operator/role acceptance still open. |
| R4 | PARTIAL | Exact PostgreSQL ACL regression (12 explicit scenarios) and real Typesense test passed; complete final negative authorization/revocation matrix remains. |
| R5 | EVIDENCE PASS | Versioned 2.6.0 consistency passed at reference head; recheck final head. |
| R6 | EVIDENCE PASS | Exact upgrade-images job passed; six published baseline paths and isolated rollback evidenced; rerun final migration after Wave 6. |
| R7 | OPEN | Draft release notes reconciled with current evidence and limitations; final review after scope freeze. |
| R8 | EVIDENCE PASS | Exact 3/3 CI on reference head; base-specific run and eventual final head still require confirmation. |
| R9 | OPEN | Main unchanged; integrate only exact approved final tree. |
| R10 | OPEN | No 2.6.0 publication, final image digests or installer assets verified. |

**3/10 gates have passing candidate evidence, 2 partial, 4 open, 1 deferred.** This is not a product completion percentage or final release authorization. Reevaluate after any new runtime or migration change. Do not count skips as passing tests or count deferred R2 as passed.

- Exact regression: 708 passed / 0 failed / 8 skipped (716 total); eight skips covered by separately executed steps; dedicated worker 14/14 including actual isolated Typesense stale-write test; 23 browser screenshots. Do not sum overlapping suites.
- Exact prior integrated CI [46862334683](https://github.com/RandomUcet/CYRIS_v2/actions/runs/46862334683) documented six upgrade paths (2.4.22 and 2.5.1–2.5.5) and independent four-store encrypted synthetic recovery. New migration requires fresh populated upgrade evidence.
- Wave 5 healthy isolated stack readiness 5/5, short mixed 50/100 user runs 0% errors, 200 mixed 2.83% queue-full and write 8.89%; see [Wave 5 evidence](release-acceptance-2.6.0-wave5.md). Owner target is <=100 active users; 200 is stress headroom, not zero-error release prerequisite. Proposed realistic threshold <1% errors / p95 <=2s with preserved ACL/audit/writes and bounded backlog, not contractual SLA. Validate on intended host; preserve admission protections.
- Wave 6 Justice: separate disclosure provenance, no deletion of independent grants, safe legacy semantics, all authorization consumers, retention/backup and populated upgrade checks. Not yet included/accepted at reference head.
- Physical Spark, target host, sustained realistic workload and complete legal corpus remain unverified. Keep these limitations visible; never infer production acceptance from isolated CI.
- Publication requires final exact CI and approved gate disposition, normal release workflow, verified image digests for both architectures and matching installer assets. No main/production mutation or destructive apply in this checkpoint.

## Historical checkpoint — #184 (superseded)

The following historical evidence is retained for traceability. Its candidate, gate counts and 200-user planning language are not current requirements; the active checkpoint above takes precedence.

This is candidate evidence, not publication approval. Current published baseline: v2.5.5, main a18c4af6. Exact integrated runtime candidate: #184, 88b0c821972e75f8c80d17dbf13f5b142ceca423; CI [46851866110](https://github.com/RandomUcet/CYRIS_v2/actions/runs/46851866110) completed all three mandatory jobs successfully. Do not transfer that evidence to a different runtime tree or a future version bump.

| Gate | State | Evidence / remaining action |
|---|---|---|
| R1 | OPEN | Freeze final scope after #185/#186 review; no unrelated expansion. |
| R2 | DEFERRED, NOT PASS | Production-derived off-host recovery operator-deferred. CI synthetic four-store recovery succeeded on a fresh runner; this does not prove R2. |
| R3 | PARTIAL | Populated browser smoke passed on #184; Wave 3 local evidence available. Wave 4 and final operator/role acceptance still required. |
| R4 | PARTIAL | Regression job passed on #184; review complete negative authorization and role matrix on final head. |
| R5 | OPEN | Existing version consistency test passed for 2.5.5 identity; final 2.6.0 version alignment and identity are not yet done. |
| R6 | PARTIAL | #184 exact candidate image upgrade/rollback job passed; validate final versioned artifacts and required baseline coverage. |
| R7 | OPEN | This is preliminary evidence; complete release notes and limitation review. |
| R8 | PARTIAL | #184 exact 3/3 CI PASS, but #185/#186 and final release tree not yet verified. |
| R9 | OPEN | Main unchanged. Integrate exact verified final tree only. |
| R10 | OPEN | No 2.6.0 release, published image digests or installer assets verified. |

Final release gates: 0/10 fully closed at this checkpoint, 4 partial (R3/R4/R6/R8), 5 open (R1/R5/R7/R9/R10), 1 deferred (R2). This conservative count applies to the *final* 2.6.0 release, not to the quality or completion percentage of the product.

## Exact candidate evidence

- validate: build, typecheck, regression suite, disposable MinIO object recovery, Typesense reconciliation, cross-service reset/removal, populated schema upgrades from 2.4.22/2.5.1/2.5.2, populated browser smoke, deployment-script validation and encrypted isolated backup all passed.
- upgrade-images: exact candidate API/worker/web builds and isolated published-image upgrade/rollback passed.
- independent-recovery: separate hosted runner recovered all four stores from encrypted synthetic snapshot.
- Copilot #160 latest 7e35118aef260ffdada2f9560a648a5eac234770, CI 46772272539 all 3/3 PASS. This successor adds only benchmark documentation; retain its actual measured results without implying healthy-service/production evidence.
- #185 first CI 46852952736: upgrade success, validate cancelled during browser smoke, independent recovery skipped. Targeted retry accepted; no pass claim until completion.
- #186 Wave 4 local verification reported by Antigravity; remote exact CI 46857829453 pending at checkpoint.

## Outstanding performance and infrastructure gates

Mixed stress at 200 users remains unacceptable; paced separate-profile results also include 503s. Actual worker was not running and readiness failed in Copilot's earlier diagnostic, so no healthy-stack capacity proof. Re-run with all isolated dependencies healthy, actual worker, controlled arrival rates, exact server counters, and reported role/route p95/p99 and errors. Do not weaken admission protections. Physical DGX Spark, intended host validation, full legal corpus coverage and operator acceptance remain separate outstanding checks. No production deployment or destructive actions.

See [benchmark](load-benchmark.md), [Wave 3 operator evidence](operator-acceptance-2.6.0-wave3.md), [release train](release-train-3.0.md), and MASTER #125.
