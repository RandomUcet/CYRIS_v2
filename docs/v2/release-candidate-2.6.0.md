# CYRIS 2.6.0 integration candidate — 1 Dec 2026

Candidate only, not a release. Main and production unchanged.

Parents: #128 b6a197e (stack #115–119, #122, #126/#124 and compact operational pause), #120 cdd3717 (baseline UX audit and 34 pre-change screenshots), #121 fdc776f (licences), #123 55ecb6b (overload diagnosis), #127 0cdb9d6 (isolated legal ingestion adapter). Incoming 65 files are path-disjoint against main a18c4af and the stack; independent source blobs retained. Individual CI success on #120/121/123/127 and #126 does not establish combined-tree acceptance. #128 was running when candidate prepared. No persistent legal corpus/worker synchronization (AG phase 2 separate), no production Spark proof, no 200-user capacity claim. UX screenshots are historical baseline, not acceptance of current UI. R2 production off-host restore explicitly deferred.

Next: exact combined CI, review security and functional workflow acceptance (especially legal disclosure, custody, role boundaries and compact pause), confirm upgrade/digest and release gates using applicable evidence, reconcile remaining historical branches. Review candidate with MASTER #125. No deployment or destructive production changes.
