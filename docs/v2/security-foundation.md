# CYRIS defensive security baseline (draft)

Scope: the CYRIS platform itself, not the simulated incidents within exercises. This profile is an engineering proposal, not a penetration test, certification, or claim of current production compliance. Source inspiration: Ondřej Hušek, Cybersecurity Handbook for AI Agents, edition 1.0, supplied with owner-confirmed permission. The original source is not redistributed here. Relevant modules: core/evidence-and-secrets.md, core/severity.md, core/safety-rails.md, domains/identity-auth.md, domains/api.md, domains/web-apps.md, domains/network-tls-dns-email.md, domains/cicd-supply-chain.md, domains/backup-recovery.md, domains/logging-ir.md, domains/personal-data.md, domains/ai-agents-llm.md. No third-party handbook tool execution is authorized by this profile.

## Two parallel workstreams

- 2.7.1 public beta: #366 / #367 and #373. Security controls relevant to internet-facing access are release blockers, not deferred enhancements.
- Longer-term #374: harden the platform, establish repeatable evidence, then consider platform-admin security dashboards only when genuine evidence exists. No fabricated security score.

## Control register

Statuses are UNASSESSED, EVIDENCE_PENDING, VERIFIED, NEEDS_REMEDIATION, or NOT_APPLICABLE (with justification). Initial status is deliberately UNASSESSED until a reviewer records evidence at an exact revision and environment. Severity and priority are separate: severity describes the impact of a substantiated finding; priority reflects the owner's remediation order. A candidate is not a confirmed finding.

| ID | Control objective | Acceptance evidence | Initial status |
|---|---|---|---|
| CYR-SEC-01 | Approved HTTPS origins and authenticated proxy transport; retain internal access | Configuration review and isolated two-host browser acceptance; site TLS review separately | UNASSESSED |
| CYR-SEC-02 | Local account lifecycle and least privilege; temporary and explicitly permanent validity | Ordinary administrator create/disable and role-scoped sign-in regressions; session revocation evidence | UNASSESSED |
| CYR-SEC-03 | Identity source separation and bounded sessions; secure credential issuance | Existing LDAP/local authentication contracts, cookie configuration and logout regression | UNASSESSED |
| CYR-SEC-04 | Event, unit and resource authorization independent of the UI | Standard role-based authorization regression, isolated fictional fixtures | UNASSESSED |
| CYR-SEC-05 | Credentials, personal data and logs protected | Review of redaction, data inventory, access and retention; evidence contains no secret values | UNASSESSED |
| CYR-SEC-06 | Reproducible, traceable and least-privileged delivery | Workflow permission inventory, dependency and image inventory, digest verification, SBOM plan | UNASSESSED |
| CYR-SEC-07 | Recoverable platform with separately protected backups | Review existing backup and recovery evidence; agree RPO/RTO with owner; isolated restore only | UNASSESSED |
| CYR-SEC-08 | Auditable security events and operational response | Ordinary authentication/account lifecycle audit evidence and documented escalation/retention | UNASSESSED |
| CYR-SEC-09 | AI data and instruction boundaries | Source/provenance review, data minimization, approval controls; no autonomous offensive tools | UNASSESSED |
| CYR-SEC-10 | Secure container, service and secret configuration | Read-only configuration and architecture review; isolated deployment evidence | UNASSESSED |

## Evidence record

Every control review or finding references its ID, component, exact commit, isolated/installed environment, reviewer, timestamp, scope, outcome, sanitized evidence reference and next action. For findings also record impact, severity, owner priority, remediation owner, status and independent verification. Never store passwords, tokens, private keys, live personal data or full environment dumps. Preserve original evidence; corrections are new records. Report real compromise indicators privately to the authorized owner; do not investigate live infrastructure through this workflow.

## Change and release gates

1. Read the current MASTER #125 and claim a nonoverlapping task before editing. Work in a separate branch; preserve existing safety, access and rollback boundaries.
2. Review relevant control objectives and affected interfaces. Do not treat a UI check or a green build as a security assessment.
3. Run focused normal positive/negative functional and authorization regression tests with synthetic accounts/data, plus existing CI. No live scans, exploit development, offensive agent orchestration or execution of unreviewed external scripts.
4. An independent reviewer records the exact candidate revision and evidence for the affected controls. Findings remain open until verified; unassessed controls stay visible.
5. The public beta gate requires accepted #366/#373, combined candidate CI, isolated functional acceptance, upgrade/rollback evidence, and separate owner-approved target checks for HTTPS and actual sign-in. No production changes, merges, tags or publication are authorized by this document.
6. Plan additional dependency/SBOM, static code and configuration checks separately, evaluate false positives, and define ownership before enforcing new mandatory checks. Preserve existing controls while adding new ones.

## Ownership

Lead: risk decisions and candidate coordination. Backend: account lifecycle and API invariants. UI: consistent administration and accessible feedback. QA: independent functional acceptance. Security: defensive code/configuration review and evidence. DevOps: delivery, TLS and recovery review. Antigravity: isolated integration/upgrade verification, no overlapping edits without coordination.

This document is the first proposed profile, not a completed security audit. It does not import the full handbook, configure runtime agents, create user accounts or change production.
