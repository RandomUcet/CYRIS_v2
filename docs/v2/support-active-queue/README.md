# Support queue and handover acceptance

This slice addresses the support queue in [#202 UX-28](https://github.com/RandomUcet/CYRIS_v2/issues/202) and follows the recovery ownership in [#125](https://github.com/RandomUcet/CYRIS_v2/issues/125) and [#201](https://github.com/RandomUcet/CYRIS_v2/issues/201).

The queue opens on active requests. Authorized responders can filter to active requests assigned to themselves. The resolved and all-request views are still available. The operation-wide waiting count and handover revision use the full authorized queue, independent of status, category, search, or pagination. Participants retain their own conversations, and the same authorization applies to explicitly selected requests.

## Browser evidence

Headless Chromium exercised the same synthetic Czech operation on a v2.6.0-equivalent support route and on the candidate. At 1,440 px, the distance from the workspace title to the queue dropped from 157 px to 82 px. The baseline showed a resolved request on entry and repeated the date inside each message. The candidate showed a single localized date and time per message, displayed the current responder, and left resolved requests behind an explicit filter. The script checked horizontal overflow at 1,440 and 390 px.

The candidate flow ran as two responders and one participant. After the first responder reassigned the request, the second responder found it in their own assigned queue and sent a reply. The participant saw the reply and closed the request. The script checked that the participant could only read their own requests and could not use the responder-only filter or select a request in a different operation. Queue and handover controls were checked in Czech, English, German and Polish. The browser check covered the handover entry point. The focused service suite covered sharing drafts, session revocation, and stale ticket data.

| View | Baseline | Candidate |
| --- | --- | --- |
| Responder, 1,440 px | [Before](before-1440.png) | [After](after-1440.png) |
| Responder, 390 px | [Before](before-390.png) | [After](after-390.png) |
| Participant receives a reply, 390 px | | [Reply](participant-reply-390.png) |

## Reproduce in isolation

Run the baseline and candidate web apps against the same disposable database with schema migrations applied. The fixture accepts only loopback PostgreSQL and a database named `cyris_browser_smoke` or `cyris_support_queue`. Use a new fixture file for each run. Keep `DATABASE_URL` and `CYRIS_BROWSER_FIXTURE_PASSWORD` in the local environment. The candidate browser journey updates the fixture and resolves the test request.

```bash
export CYRIS_TEST_DATABASE_ISOLATED=true TSX_TSCONFIG_PATH=tsconfig.tests.json
export CYRIS_SUPPORT_FIXTURE=/tmp/cyris-support-fixture.json
export CYRIS_BROWSER_ARTIFACTS=/tmp/cyris-support-captures
export CYRIS_BROWSER_PLAYWRIGHT_PATH=/absolute/path/to/playwright/index.mjs
export CYRIS_BROWSER_CHROMIUM_PATH=/usr/bin/chromium
corepack pnpm build:packages
corepack pnpm exec node --import tsx scripts/support-queue-browser-fixture.ts

CYRIS_SUPPORT_BASELINE=1 CYRIS_SUPPORT_ORIGIN=http://127.0.0.1:3000 node scripts/support-queue-browser-smoke.mjs
CYRIS_SUPPORT_ORIGIN=http://127.0.0.1:3207 node scripts/support-queue-browser-smoke.mjs
```

The local API and web type checks, package build, API build and 16 focused support and workspace tests passed. To repeat the suite, set `CYRIS_TEST_DATABASE_URL` and `CYRIS_TEST_REDIS_URL` to the isolated services.

```bash
corepack pnpm exec node --import tsx --test \
  apps/api/src/regression/support-inbox-filters.test.ts \
  apps/api/src/modules/support/*.test.ts \
  apps/web/src/regression/participant-workspaces-ux.test.mjs
```
