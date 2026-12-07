# Durable staging for official legal editions

Migration `0049_legal_corpus_edition_staging` adds one staging slot for the Czech statutory corpus. A plan records the active snapshot ID, its activation UUID, the official edition-header checksum and up to four exact edition keys. Each key records its official effective interval and the reason it is being retrieved. The slot holds up to 12 MiB of normalized provision JSON for one edition and 32 MiB for the whole plan.

A worker holding the collection lease freezes the plan through `prepareEditionStaging`. After retrieval, `stageOfficialEdition` validates the complete official batch, its content hashes and its exact match to the frozen edition. An identical replay reuses the saved receipt. A conflicting body, parser warning, mixed edition, expired lease or different snapshot activation fails before the body is saved. `getEditionStagingCheckpoint` exposes the recorded keys and their receipts without returning provision text. Its `complete` field reports staging completion and `baseIsActive` reports whether the pinned activation is still current.

When a worker stops after staging an edition, the next lease owner can read the durable checkpoint by collection and fetch only keys without a verification receipt. It can reuse the recorded window without another header discovery. A rollback assigns a new activation UUID even when the previous snapshot becomes active again. Staging tied to the prior activation then fails closed. Preparing a plan against a new activation replaces the superseded staging slot while retaining the existing snapshot and its provisions.

## Verification

- All 26 focused tests passed. PostgreSQL integration checks cover lease takeover, duplicate replay, mixed-edition and conflicting-body rejection, preservation of the searchable base, and stale checkpoints after rollback and reactivation. [PostgreSQL integration tests](../../packages/db/src/legal-corpus/legal-corpus.postgres.integration.test.ts)
- In an isolated live-source rehearsal, e-Sbírka supplied both adjacent `141/1961` editions, 574 provisions each and 2,642,713 bytes of normalized JSON in total. One lease staged the January edition and another resumed the checkpoint and staged the November edition. The active PostgreSQL snapshot retained 5,353 provisions scoped to 6 December 2026. A search dated 31 October still returned zero official provisions after both staging receipts were complete.
- The migration applied to the populated isolated 0048 snapshot. It retained the active snapshot, the earlier 39-provision failed historical job and the completed dated import.

Complete staging for a single core act can be promoted against the exact base activation while preserving the original verified day. An all-act verification workflow is needed to publish additional dates. [Same-date activation](legal-corpus-edition-promotion.md) · [Official edition discovery](legal-corpus-edition-refresh.md)
