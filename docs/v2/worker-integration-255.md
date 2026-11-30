# Worker integration candidate — 2.5.5 development

Base: 2.5.4 main 661c7836; exact Antigravity #91 cf67962d independently green (46272557868). Verified 21 source paths are disjoint from 144 main changes since 2.5.3. Preserve exact worker changes except three search files: reject missing/drifted event metadata and stale EVENT→UNIT or UNIT→different-unit projections; verify UNIT scope using canonical domain projections for bounded page hits. Added isolated PostgreSQL stale scope regressions. Current page hit count adjustment is not an authoritative global count across unverified pages; review count leakage and canonical permission equivalence before merge. Additional UNIT projection queries require measurement. No production, version bump, release or main merge. Exact combined CI and review pending. Antigravity performance wave #99 remains separate.

## Count boundary follow-up

Search responses now report `total` as the number of authorized results on the returned page; the unverified Typesense `found` count is never read. This deliberately changes the meaning of the existing numeric field without changing its shape. The current SearchDialog consumes results only. Pages can be sparse or empty while the index converges; do not infer global totals or last-page status. A DB-independent service regression exercises visible-only, hidden-only, mixed and empty pages. Canonical permission equivalence and UNIT-query performance remain pending; this is not a full release gate or an assertion of zero pagination side channels.

## Canonical metadata follow-up

Reject hits whose indexed requiredPermission differs from the canonical projection type's permission (unknown types fail closed). Foundation events, roles and units now also require the correct visibility and units must carry exactly their own canonical ID in unitIds. Tests cover stale event-wide unit, foreign unit grant, stale permission and platform-role visibility. The mapping is explicit and must be kept synchronized with future projection providers. This protects against metadata drift, not a proof of full domain ACL equivalence or freshness of all indexed content. No extra DB queries for these checks.
