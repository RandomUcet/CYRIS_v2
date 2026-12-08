# Laboratory analysis detail

Compared `56a8746` and `54f1f1c` against the same laboratory records in Chromium 156. The fixture used the canonical chemical laboratory analyst, laboratory lead and requester profiles in an isolated PostgreSQL 17.12 database. All accounts and records shown are synthetic.

At 390 px, the analyst can reach the current action on entry and request details when needed. Closing details returns focus to their trigger. At 1440 px, a lead sees the approval action ahead of allocation. Lifecycle steps, tabs, key inspector labels and the report editor use the selected Czech, English, German or Polish locale.

## Reproduce the workflow

1. In a disposable event, provision a chemical laboratory analyst, a laboratory lead for the same unit, and a requester from another unit using the canonical profiles. Create a laboratory request with an eligible assigned analyst and a linked synthetic sample. Prepare one analysis in progress and one completed analysis awaiting approval.
2. Open the in-progress analysis on a 390 px viewport as the analyst. Verify that details are initially closed and the current action fits the viewport. Open and close details, then verify focus return. Try to complete the analysis with an empty conclusion, enter a conclusion, switch tabs and return, then complete the report.
3. Open an analysis awaiting approval at 1440 px as the lead. Verify that approval is ahead of assignment. In the requester session, verify the draft is withheld. Approve the submitted report as the lead, then confirm the requester receives its conclusion and a print link. Verify that a technician cannot approve and that the same analysis cannot be read through the other event.
4. Switch the lead’s preferences among Czech, English, German and Polish and verify the approval, protocol tab and inspector labels.

## Verification

The focused Chromium run against the API and PostgreSQL passed the role journeys, all four locale checks and both viewport checks.

Connect the repository test harness to a disposable loopback database with `CYRIS_TEST_DATABASE_URL` and `CYRIS_TEST_DATABASE_ISOLATED=true`, then run these targeted checks.

```sh
pnpm build:packages
pnpm --filter @cyris/api build
pnpm --filter @cyris/web typecheck
TSX_TSCONFIG_PATH="$PWD/tsconfig.tests.json" node --import tsx --test \
  apps/api/src/modules/laboratory/laboratory-assignment.test.ts \
  apps/api/src/modules/laboratory/laboratory-notifications.integration.test.ts \
  apps/api/src/regression/tasks-authorization.test.ts
```

All 36 tests passed with zero failures or skips. Web route compilation and `git diff --check` passed. Allocation, physical receipt, timeline body and shared shell copy still have their own localization gaps.

| Role and viewport | Baseline | Updated |
|---|---|---|
| Technician, 390 × 844 | [Baseline mobile](before-technician-cs-mobile.png) | [Updated mobile](after-technician-cs-mobile.png) |
| Lead, 1440 × 900 | [Baseline desktop](before-lead-cs-desktop.png) | [Updated desktop](after-lead-cs-desktop.png) |
