# Engineering knowledge workflow

## Source of truth

GitHub is the coordination and review source. Use [MASTER #125](https://github.com/RandomUcet/CYRIS_v2/issues/125), [roadmap](roadmap-2027.md), [delivery ledger](delivery-ledger.md), [product recovery ledger](product-recovery-ledger.md), [capability map](cyris-capability-map.md) and [specialist coordination](specialist-coordination.md). Do not fork another competing master backlog. Link historical IDs to the existing ledger, preserving missing / partial / implemented / integrated / verified / released / operator-accepted distinctions, evidence and owner.

## Separate workspaces

Antigravity and Copilot have separate local Git worktrees. A separate detached reference checkout tracks a reviewed main revision. Codex Web, ChatGPT, Dot and scheduled roles have separate cloud environments; a local Mac index is not automatically visible there. Do not share a writable graph or automatically switch an active checkout. Claude Code is not a required participant.

## Local pilot

Graphify 0.9.130 with SQL support was installed and exercised by the owner on macOS. The reference run at 1981afa8 (v2.7.0) reported 1,108 code files, 9,398 nodes, 31,380 edges, 354 communities. 129 code files had no extracted symbols; documents were intentionally excluded. These are historical owner-reported pilot results, not full coverage or proof of token savings.

For an approved local checkout, after confirming the installation and reviewing ignore rules, use:

```sh
git rev-parse HEAD
git status --short --branch
GRAPHIFY_BACKEND=none graphify extract . --code-only
graphify cluster-only . --no-label --no-viz
```

Record the indexed SHA and whether source changes were present; an index from a dirty tree is local-only. Rebuild after switching revisions or completing a coherent change. Use scoped navigation for ordinary code questions; open and verify source files, including those absent from the graph. Use direct test discovery and execution for acceptance. No external semantic backend, live DB connection, automatic hook or cloud upload is required.

## Sharing and measurement

Keep generated graph, wiki, cache, visualization and machine-local configuration outside commits. Never share credentials, private records, restricted handbook text or unreviewed artifacts. Prefer small reviewed architecture notes with commit provenance and links to canonical documentation for cloud contributors. Cloud Graphify installation is optional only if the environment supports approved dependencies. Do not add a mandatory CI job or require graph access to proceed.

Benchmark a small set of ordinary architecture and maintenance questions with and without graph assistance: correctness against source, total context/tokens if measurable, elapsed time, and tool calls. Graphify's naive whole-corpus benchmark is not an end-to-end agent saving. Do not reduce test or review scope solely because the graph suggests a small impact.

## Current coordination

Public beta #366/#373 and defensive foundation #374 remain priorities. Respect active claims and existing stacked PRs. Historical completeness reconciliation belongs in the existing delivery ledger, and CI optimization is tracked by #35. This documentation does not create new product functionality, change release requirements, or authorize deployment.
