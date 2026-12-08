# EXCON platform readiness and scenario state

This slice addresses the separation of platform readiness and scenario posture in [#202 UX-24](https://github.com/RandomUcet/CYRIS_v2/issues/202). The EXCON infrastructure badge now uses PostgreSQL, Redis, Typesense and storage. Incomplete readiness is shown as unavailable. Platform administrators can open System health from the badge for integration diagnostics. An operation with zero monitored attention items no longer reserves a warning panel, and active exercise holds appear once with their affected modules. Run sheet, broadcasts, data preparation and availability remain in the scoped workspace navigation. The contextual row keeps the clock and DEFCON actions, command and support.

## Browser acceptance

The compiled v2.6.0-equivalent API used an unavailable loopback SMTP port. `/health/ready` returned HTTP 200, `ok`, four core dependencies `up` and optional mail `down`. The baseline browser route replayed this actual response. The candidate browser route fetched it from the API directly. Both views opened the same otherwise empty synthetic operation as the synthetic administrator. The baseline marked infrastructure degraded and displayed a warning heading with no items. The candidate marked infrastructure operational and removed the empty panel.

Chromium verified all four destinations remained in the workspace navigation and the duplicate shortcuts were absent from the contextual row. The candidate submitted an authorized `PAUSE` to the scenario clock and observed the persisted paused state. The infrastructure badge stayed operational. The administrator then resumed the clock. The same mutation returned `403` for a synthetic participant. The 390 px workspace fit without horizontal overflow.

| State | Capture |
| --- | --- |
| Baseline with optional mail unreachable, 1,440 px | [Before](before-1440.png) |
| Candidate with optional mail unreachable, 1,440 px | [After](after-1440.png) |
| Candidate with the scenario clock paused, 390 px | [Paused](paused-390.png) |

To reproduce, start an isolated v2.6.0 API with the four core services available and `SMTP_HOST=127.0.0.1` with an unused `SMTP_PORT`. Use an empty active operation and synthetic administrator and participant accounts. Point the baseline and candidate web apps at readiness responses from that API. Compare the badge, then pause and resume the operation as administrator and attempt the same clock mutation as the participant.

Web typecheck and 16 targeted tests passed. The focused readiness coverage includes optional integration failure, failure of each core dependency, and absent or incomplete readiness data.

```bash
TSX_TSCONFIG_PATH=tsconfig.tests.json corepack pnpm exec node --import tsx --test \
  apps/web/src/lib/excon-workspace.test.ts \
  apps/web/src/regression/{central-defcon-control,excon-controls-ux,excon-ops-center,operation-control-navigation}.test.mjs
corepack pnpm --filter @cyris/web typecheck
```
