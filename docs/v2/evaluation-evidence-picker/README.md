# Evaluation observation record picker

Verified the implementation at `5115435` with synthetic accounts and records in isolated PostgreSQL 17.12, Typesense 27.1, the API, and Chromium 156. The browser exercised the evidence and incident pickers, keyboard selection, saving an observation, opening its linked evidence, and reviewer visibility. It checked the field label in Czech, English, German and Polish and confirmed that the authoring form fit the 390 px viewport without horizontal overflow.

## Reproduce the workflow

1. Migrate a disposable CYRIS database and start the web app, API and search service. Give the fixture author event read, evaluation read and observe, evidence read, and incident read in a single event. Give a second account event read and evaluation read in the same event.
2. Create visible evidence and an incident with a shared search term in that event. Add matching restricted evidence owned by another user and matching evidence in another event. Run `pnpm --filter @cyris/api search:reindex` against the isolated services.
3. Open `/events/<eventId>/evaluation/observations` as the author. Search the term in the incident picker, select the result with Arrow Down and Enter, then switch to evidence. Confirm the type change clears the selection and only the permitted evidence appears. Select it, enter a note and save. Check that the saved observation displays the evidence identifier and title and opens its detail page.
4. Open the same observation as the reviewer. Confirm the note is visible and the reference and authoring controls are absent. Change the author’s language preference to check the localized labels without changing the saved note.

## Verification

With `CYRIS_TEST_DATABASE_URL` set to the disposable loopback database, its standard CYRIS configuration loaded and `CYRIS_TEST_DATABASE_ISOLATED=true`, run the targeted PostgreSQL tests.

```sh
pnpm build:packages
TSX_TSCONFIG_PATH="$PWD/tsconfig.tests.json" node --import tsx --test \
  apps/api/src/regression/evaluation-observation-records.integration.test.ts \
  apps/api/src/modules/search/search-authoritative-read.integration.test.ts
```

Three tests passed with zero failures or skips. They cover same-event resource authority, permission revocation, after-action readback, preserved stored references, and readable legacy registry and document links. API and web type checks, the API build and `git diff --check` passed.

The captures show the changed authoring workflow. Navigation and shared search-result descriptions still contain mixed-language labels.

| Capture | Viewport |
|---|---|
| [Czech evidence selector](picker-desktop-cs.png) | 1440 × 900 |
| [Saved Czech observation](saved-mobile-cs.png) | 390 × 844 |
| [Czech reviewer with evaluation read only](reviewer-desktop-cs.png) | 1440 × 900 |
| [Polish authoring fields](picker-desktop-pl.png) | 1440 × 900 |
