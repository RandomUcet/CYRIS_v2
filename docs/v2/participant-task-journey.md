# Participant task journey acceptance

The v2.6.0 baseline (`56a8746`) dropped the team view and page after entering a task and choosing **Moje práce**. Reopening the same record required selecting the team work view and navigating to page two again. The recovery uses an event-local return URL. It preserves view, selected team, record type and page, and renders urgency and deadline directly in the queue.

The task detail highlights the next authorized action and shows the requesting team, assignee, source incident and submitted result. A typed but unsaved result is protected by a confirmation when leaving through the task links. The reassignment picker uses the task's authorization and target validation. Its response contains identifiers and labels needed by the picker.

## Browser evidence

| View | v2.6.0 | Recovery |
| --- | --- | --- |
| Team work page 2, desktop | [Before](participant-task-journey/before-queue-1440.png) | [After](participant-task-journey/after-queue-1440.png) |
| Team work page 2, phone | [Before](participant-task-journey/before-queue-390.png) | [After](participant-task-journey/after-queue-390.png) |
| Assigned task, desktop | [Before](participant-task-journey/before-detail-1440.png) | [After](participant-task-journey/after-detail-1440.png) |
| Assigned task, phone | [Before](participant-task-journey/before-detail-390.png) | [After](participant-task-journey/after-detail-390.png) |
| Requester opens the completed task | | [Desktop](participant-task-journey/requester-result-1440.png) · [Phone](participant-task-journey/requester-result-390.png) |

Headless Chromium ran against a real isolated Next.js, API and worker stack, with PostgreSQL 17.12, Redis 7, Typesense 27.1, the pinned S3-compatible Silo image and Mailpit capture. All accounts, tasks, results and linked records are synthetic. Health readiness returned 200 with all five dependencies up.

- A canonical BPS participant with a supplemental unit task-read grant opened the second page of the task-filtered team queue and acknowledged and started the assigned task. The participant visited the authorized incident, returned to the task, retained the drafted completion text when choosing to stay, submitted the result and returned to the same team, type and page. This used one return click. The baseline needed at least two further navigation actions to rebuild the team view and page.
- A canonical crisis coordinator found the result from **Moje žádanky a výsledky** and reassigned another task even though the membership directory returned 403. The assignee without assignment permission received 403 from the task-specific options endpoint. An event mismatch returned 404.
- Czech task actions and the rendered result were verified. The same record and localized history labels also rendered in English, German and Polish. Desktop and phone checks used widths of 1440 and 390. Browser acceptance covered this journey and synthetic data.

## Reproduce

1. Use the existing [CI browser fixture setup](../../.github/workflows/ci.yml) with a new loopback database named `cyris_browser_smoke`, local Redis, Typesense and S3. Start the API and web at the same local origins as the CI browser smoke. Set the normal fixture and Playwright environment variables. A locally installed Chromium can be selected with `CYRIS_BROWSER_CHROMIUM_PATH`.
2. Run `pnpm exec tsx scripts/browser-release-fixture.ts` on the empty migrated database. Set `CYRIS_TASK_JOURNEY_FIXTURE` to a new private JSON path and run `pnpm exec tsx scripts/participant-task-journey-fixture.ts`.
3. To verify the baseline first, run the v2.6.0 web and API with the baseline web origin on port 3002 and run `CYRIS_TASK_JOURNEY_BASELINE=1 node scripts/participant-task-journey.mjs`. Its checks are read-only.
4. Run `node scripts/participant-task-journey.mjs` against the branch web on port 3000. It changes the synthetic task state. To repeat the full journey, start with a fresh fixture database.
5. The URL-state regression tests run with `pnpm exec tsx --test apps/web/src/lib/my-work-location.test.ts`. Authorization and scope integration tests live in `apps/api/src/regression/tasks-authorization.test.ts`.

Broader route and role acceptance remains tracked in the [product recovery ledger](product-recovery-ledger.md).
