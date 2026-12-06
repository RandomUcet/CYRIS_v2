# Evaluator after-action metrics

Compared `7427f18` and `c033c21` on the same isolated PostgreSQL 17.12 fixture with Chromium 156. The fixture used 121 synthetic observations and ten task records. The baseline reported 100 observations and generated an A4 document with no extractable report text. The updated view reports 121 observations, 28 scored observations and the latest 25 notes. The evaluator can read six non-cancelled tasks, four of which have a completed status. The report counts two readable cancelled tasks separately.

The after-action print uses the existing A4 sheet and includes the report scope, both denominators, the team scoring table and recent evidence. The captured report has three A4 pages. The workspace and print both localize all five stored observation types. A second evaluator without task and evidence access could print the observation note and evaluation totals. The task metric and linked evidence title and identifier were absent from that evaluator’s print.

## Reproduce the workflow

1. Provision two evaluator accounts with evaluation read in a disposable event. Give one evaluator record access for tasks and evidence. Use observations with and without teams or scores, including a score of zero. Create more than 100 observations, giving one recent note an authorized evidence reference.
2. Provide completed, active and cancelled task records in the event. Include a task restricted to another account and a task from a different event. Open `/events/<eventId>/evaluation/after-action` as the evaluator with records access. Compare the total, scored and team counts with the fixture. Verify that only readable non-cancelled task records enter the completion denominator.
3. Print to A4, then repeat as the evaluator without records access. Verify that the second report contains the authorized note and scoring totals. Check the absence of the task metric and inaccessible evidence details. Verify that an account lacking evaluation publish cannot publish results.

## Verification

On the disposable loopback database, set `CYRIS_TEST_DATABASE_URL` and `CYRIS_TEST_DATABASE_ISOLATED=true` alongside the normal CYRIS test environment. Run the targeted checks with the repository package builds.

```sh
pnpm build:packages
pnpm --filter @cyris/api typecheck
pnpm --filter @cyris/web typecheck
pnpm --filter @cyris/api build
TSX_TSCONFIG_PATH="$PWD/tsconfig.tests.json" node --import tsx --test --test-concurrency=1 \
  apps/api/src/regression/evaluator-after-action-metrics.integration.test.ts \
  apps/api/src/regression/evaluation-observation-records.integration.test.ts
node --test apps/web/src/regression/operator-screenshot-functional.test.mjs \
  apps/web/src/regression/print-experience-ux11.test.mjs
```

Both PostgreSQL tests and all seven print and publication regression tests passed, with zero skips. The PostgreSQL fixture crossed the task batch boundary and covered access revocation and foreign-event isolation. Chromium exercised Czech, English, German and Polish labels and checked that the metric sections fit a 390 px viewport. `pdftotext -layout` verified the printed denominators, authorized evidence, reviewer redaction and all five observation type labels in each locale.

| Capture | View |
|---|---|
| [Baseline](baseline-screen-cs.png) | Czech desktop, 1440 × 900 |
| [Updated metrics](after-screen-cs.png) | Czech desktop, 1440 × 900 |
| [Printed report](after-print-cs.png) | First A4 page, rendered from the browser PDF |
