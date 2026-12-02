# CYRIS 2.6.0 — release gate checkpoint (2 Dec 2026)

## Active evidence reference — #190 promoted from #197

Published baseline v2.5.5; main a18c4af6 at promotion. Scope frozen in [MASTER #125](https://github.com/RandomUcet/CYRIS_v2/issues/125). Independently accepted runtime reference `4860dbffbcddffae1f56a74e771e01c51e25d5ab`: [CI 46920081939](https://github.com/RandomUcet/CYRIS_v2/actions/runs/46920081939) 3/3 PASS; 715 main PASS / 0 FAIL / 8 SKIP (separate coverage), 14/14 worker, 3/3 populated schema upgrades including canonical 0047, 23 browser screenshots, six image upgrades/encrypted rollback and independent synthetic four-store recovery. The prior fixture failure on CI 46901744153 was corrected. Antigravity Wave 7 independent acceptance on this exact SHA is recorded in MASTER #125 (21/21 PostgreSQL checks, 28/28 live domain checks, four-locale disclosure UI, no reproducible release-blocking defect). Main-target revalidation after promotion remains required.

| Gate | State | Evidence / remaining action |
|---|---|---|
| R1 | SCOPE FROZEN | MASTER freeze decision; only confirmed defects and release finalization. |
| R2 | DEFERRED, NOT PASS | Production-derived off-host recovery explicitly deferred; synthetic recovery is not production evidence. |
| R3 | EVIDENCE PASS | Independent Wave 7 isolated operator/browser acceptance, 28/28 six-domain checks; target-host acceptance remains external. |
| R4 | EVIDENCE PASS | Canonical single/batch ACL regression, populated upgrade and independent 21/21 security checks; no reproducible release blocker. |
| R5 | EVIDENCE PASS | Version consistency proven on #190 and #197 runtime reference. |
| R6 | EVIDENCE PASS / RECHECK | Six published baseline image upgrades and rollback plus three populated schema rehearsals passed on #197; final artifact verification pending. |
| R7 | DOCUMENTED | Release notes reconciled with exact CI and independent Wave 7 review; publication metadata remains pending. |
| R8 | EVIDENCE PASS / RECHECK | Exact #197 3/3 PASS; main-target CI on promoted documentation head pending. |
| R9 | RELEASE OPERATION | Main unchanged; integrate only approved exact tree. |
| R10 | RELEASE OPERATION | Publish normal release workflow, verify both architecture digests and installer assets. |

Do not use the count of gates as a product completion percentage; retain implementation evidence independently of exact-head revalidation and publication operations. No new scope or criteria are introduced.

- Wave 5 short mixed tests at 50/100 users had 0% errors. 200 is stress headroom, not zero-error release prerequisite; 200 mixed 2.83% queue-full and write 8.89% remain recorded. See [Wave 5 evidence](release-acceptance-2.6.0-wave5.md). Proposed <=100 realistic target: <1% errors, p95 <=2s with preserved ACL/audit/writes and bounded backlog, not contractual SLA.
- Wave 6: immutable audit history does not authorize access. Imported valid legacy receipts have history_only=true; canonical single/batch regression confirms no resurrection and no duplicated ACL authority. Fresh independent grants remain individually revocable. Final populated migration and independent review passed on the exact runtime reference.
- Wave 7 independent short mixed workload: 50 users 6,493 requests, 100 users 6,407 requests, zero errors/sheds, median p95 258.31/404.61 ms, zero failed/pending outbox events after drain. Three 10-second repeats per stage; not a production SLA.
- Physical Spark, intended host, sustained realistic load, full legal corpus and production-derived recovery remain separately disclosed limitations. No production mutation or destructive apply. Never infer production acceptance from isolated CI.
- Preserve historical evidence below.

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
