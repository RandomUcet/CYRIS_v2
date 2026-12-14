import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('AG-UX16/17/18: command workspace uses single h1, direct detail links, and bounded stress slices', () => {
  const src = read('../app/events/[eventId]/command/page.tsx');
  assert.match(src, /<h1 className=\{styles\.heading\}>\{copy\.heading\}<\/h1>/, 'command must render a single H1 heading');
  assert.doesNotMatch(src, /<h2 className=\{styles\.heading\}>/, 'command must not demote main title to H2');
  assert.match(src, /\/events\/\$\{eventId\}\/incidents\/\$\{inc\.id\}/, 'command incident row must navigate to incident detail');
  assert.match(src, /\/events\/\$\{eventId\}\/tasks\/\$\{task\.id\}/, 'command priority task row must navigate to task detail');
  assert.match(src, /COMMAND_LIST_LIMIT/, 'command must bound critical incidents and priority tasks under stress');
  assert.match(src, /COMMAND_ACTIVITY_LIMIT/, 'command must bound recent activity items under stress');
});

test('AG-UX17/18: tasks list paginates large datasets and preserves URL filters; task detail has single h1 and back links', () => {
  const tasks = read('../app/events/[eventId]/tasks/page.tsx');
  assert.match(tasks, /TASKS_PAGE_SIZE\s*=\s*50/, 'tasks must paginate at 50 rows/page under 1,000-task stress');
  assert.match(tasks, /data-table-pagination/, 'tasks must render pagination bar when exceeding page size');
  assert.match(tasks, /router\.replace\(/, 'tasks must sync filters to URL query params');

  const detail = read('../app/events/[eventId]/tasks/[taskId]/page.tsx');
  assert.doesNotMatch(detail, /<AppShell\s+title=/, 'task detail must not emit a duplicate AppShell H1 alongside task title H1');
  assert.match(detail, /<h1>\{task\.title\}<\/h1>/, 'task detail must keep task title as the single H1');
  assert.match(detail, /href=\{taskQueueReturnHref\(eventId, search\)\}/, 'task detail must provide an event-local link back to the filtered queue');
  assert.match(detail, /medical_encounter:\s*'medical'/, 'task detail must resolve medical source links');
  assert.match(detail, /court_case:\s*'court'/, 'task detail must resolve court source links');
});

test('AG-UX15/17/18: cases, evidence, and incidents paginate tables, sync URL filters, and scope permissions with !viewAs', () => {
  for (const [label, rel, perm] of [
    ['cases', '../app/events/[eventId]/cases/page.tsx', 'case.create'],
    ['evidence', '../app/events/[eventId]/evidence/page.tsx', 'evidence.create'],
    ['incidents', '../app/events/[eventId]/incidents/page.tsx', 'incident.create'],
  ]) {
    const src = read(rel);
    assert.match(src, /pageSize=\{50\}/, `${label} DataTable must paginate at 50 rows`);
    assert.match(src, /pageResetKey=/, `${label} DataTable must reset page when filters change`);
    assert.match(src, /useSearchParams\(/, `${label} must initialize filters from URL params`);
    assert.match(src, /router\.replace\(/, `${label} must sync filters to URL`);
    assert.ok(
      src.includes(`!viewAs && hasPermission('${perm}', eventId)`),
      `${label} must scope ${perm} to eventId and block in viewAs preview`
    );
  }

  const indicators = read('../app/events/[eventId]/forensics/indicators/page.tsx');
  assert.ok(
    indicators.includes("!viewAs && hasPermission('indicator.create', eventId)"),
    'forensics indicators must scope indicator.create to eventId and block in viewAs preview'
  );

  const evaluation = read('../app/events/[eventId]/evaluation/page.tsx');
  assert.ok(
    evaluation.includes("!viewAs && hasPermission('evaluation.manage', eventId)"),
    'evaluation must scope evaluation.manage to eventId and block in viewAs preview'
  );
  assert.ok(
    evaluation.includes("!viewAs && hasPermission('evaluation.lock', eventId)"),
    'evaluation must scope evaluation.lock to eventId and block in viewAs preview'
  );
});

test('AG-UX17: registry syncs ?tab/?q URL continuity and localizes table headers across 4 locales', () => {
  const reg = read('../app/events/[eventId]/registry/page.tsx');
  assert.match(reg, /useSearchParams\(/, 'registry must read initial tab/q from URL search params');
  assert.match(reg, /router\.replace\(/, 'registry must sync active tab/filter to URL');
  assert.doesNotMatch(reg, /header:\s*'Full Name'/, 'registry must not hardcode English Full Name column header');
  assert.doesNotMatch(reg, /header:\s*'National ID \/ Passport'/, 'registry must not hardcode English National ID / Passport header');
  assert.match(reg, /regCopy\.cols/, 'registry must pull localized table column headers from regCopy.cols');
});

test('AG-UX17: unsaved draft beforeunload guard wired into lab and forensics analysis workspaces', () => {
  const hook = read('../hooks/useUnsavedChangesGuard.ts');
  assert.match(hook, /beforeunload/, 'useUnsavedChangesGuard must bind beforeunload');

  const lab = read('../app/events/[eventId]/lab/[analysisId]/page.tsx');
  assert.match(lab, /useUnsavedChangesGuard\(/, 'lab detail must protect unsaved draft edits');

  const forensics = read('../app/events/[eventId]/forensics/[analysisId]/page.tsx');
  assert.match(forensics, /useUnsavedChangesGuard\(reportDirty\)/, 'forensics detail must protect unsaved reportDirty edits');
});

test('AG-UX16/19/20: status/priority i18n completeness, camelCase print status lookup, and zero participant exercise leaks', () => {
  const i18n = read('../lib/i18n.ts');
  for (const key of [
    'priority.medium',
    'status.underCare',
    'status.received',
    'status.triaged',
    'status.stabilized',
    'status.deceased',
    'status.secured',
    'status.inTransit',
    'status.requested',
    'status.contained',
    'status.investigating',
    'status.resolved',
    'status.reported',
    'status.acknowledged',
  ]) {
    const matches = i18n.match(new RegExp(`'${key.replace('.', '\\.')}':`, 'g')) ?? [];
    assert.equal(matches.length, 4, `${key} must be defined in all 4 locales (en, cs, de, pl)`);
  }

  for (const rel of [
    '../app/events/[eventId]/medical/[encounterId]/print/page.tsx',
    '../app/events/[eventId]/medical/print/page.tsx',
    '../app/events/[eventId]/lab/[analysisId]/print/page.tsx',
    '../app/events/[eventId]/forensics/[analysisId]/print/page.tsx',
  ]) {
    const src = read(rel);
    assert.match(
      src,
      /\.replace\(\/_\(\[a-z\]\)\/g/,
      `${rel} must convert SNAKE_CASE statuses to camelCase for status.* i18n lookup`
    );
  }

  const badges = read('../components/common/Badges.tsx');
  assert.doesNotMatch(badges, /EVENT:\s*'Cvičení'/, 'ClassificationBadge must not leak Cvičení to participants');
  assert.doesNotMatch(badges, /EVENT:\s*'Exercise'/, 'ClassificationBadge must not leak Exercise to participants');
  assert.match(badges, /EVENT:\s*'Operace'/, 'ClassificationBadge must label EVENT scope as Operace in Czech');
  assert.match(badges, /EVENT:\s*'Operation'/, 'ClassificationBadge must label EVENT scope as Operation in English');

  const court = read('../app/events/[eventId]/court/court-i18n.ts');
  assert.match(court, /'breadcrumb\.event':\s*\{\s*cs:\s*'Operace'/, 'court breadcrumb must use Operace, not Cvičení');
  assert.doesNotMatch(court, /'disclosures\.recipientUser':.*cvičení/i, 'court disclosure recipient label must not leak cvičení');
  assert.match(court, /SIMULATION \/ EXERCISE ONLY/, 'court print external safety banner must be strictly preserved');
});
