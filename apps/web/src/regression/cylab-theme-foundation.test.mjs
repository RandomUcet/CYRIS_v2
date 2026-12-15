import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('globals.css defines :root[data-theme="dark"] with higher specificity, dark status tokens, and graphite sidebar hover', () => {
  const css = read('../app/globals.css');
  assert.match(css, /:root\s*\{[\s\S]*color-scheme:\s*light;/);
  assert.match(css, /:root\[data-theme="dark"\]\s*\{[\s\S]*color-scheme:\s*dark;/);
  assert.match(css, /:root\[data-theme="dark"\]\s*\{[\s\S]*--status-success:\s*#34d399;/);
  assert.match(css, /:root\[data-theme="dark"\]\s*\{[\s\S]*--status-danger:\s*#f87171;/);
  assert.match(css, /--btn-primary-bg:\s*#1d6480;/);
  assert.match(css, /button\.btn-primary,\s*a\.btn-primary\s*\{[\s\S]*var\(--btn-primary-bg\)/);
  assert.match(css, /\.topbar-broadcast-trigger\{[^}]*var\(--btn-primary-bg\)/);
  assert.match(css, /\.app-sidebar a:hover\s*\{background:var\(--bg-sidebar-hover\)\}/);
  assert.doesNotMatch(css, /\.app-sidebar a:hover\s*\{background:var\(--bg-surface-hover\)\}/);
  assert.doesNotMatch(css, /code\s*\{[^}]*#38bdf8/);
  assert.doesNotMatch(css, /\.priority-MEDIUM\s*\{[^}]*#38bdf8/);
});

test('PreferencesContext persists cyris_theme and syncs document.documentElement.dataset.theme', () => {
  const src = read('../contexts/PreferencesContext.tsx');
  assert.match(src, /STORAGE_KEY_THEME\s*=\s*'cyris_theme'/);
  assert.match(src, /document\.documentElement\.dataset\.theme\s*=\s*next/);
  assert.match(src, /prefers-color-scheme:\s*dark/);
  assert.match(src, /setTheme:\s*\(theme:\s*ThemePreference\)\s*=>\s*void/);
});

test('TopBar renders localized 3-option appearance switcher without hardcoded cyan pill background', () => {
  const topBar = read('../components/layout/TopBar.tsx');
  assert.ok(!topBar.includes('rgba(56, 189, 248, 0.15)'));
  assert.match(topBar, /t\('pref\.theme'\)/);
  assert.match(topBar, /t\('pref\.themeLight'\)/);
  assert.match(topBar, /t\('pref\.themeDark'\)/);
  assert.match(topBar, /t\('pref\.themeSystem'\)/);
  assert.match(topBar, /data-theme-option=\{value\}/);
  assert.match(topBar, /zIndex:\s*60/);
});

test('DataTable and AdminLayout cover cs/en/de/pl without binary Czech/English fallback', () => {
  const table = read('../components/common/DataTable.tsx');
  assert.ok(table.includes('Tabellennavigation'));
  assert.ok(table.includes('Stronicowanie tabeli'));

  const adminLayout = read('../app/admin/layout.tsx');
  assert.ok(adminLayout.includes('Verwaltung'));
  assert.ok(adminLayout.includes('Administracja'));
  assert.ok(adminLayout.includes('Powrót do obszaru roboczego'));
});

test('Incident triage detail/list align with canonical statuses, bind description, and expose zero UUID slices', () => {
  const detail = read('../app/events/[eventId]/incidents/[incidentId]/page.tsx');
  assert.ok(!detail.includes('owningUnitId.slice(0, 8)'));
  assert.ok(!detail.includes('leadUserId.slice(0, 8)'));
  assert.ok(!detail.includes("value=\"REPORTED\""));
  assert.ok(!detail.includes("value=\"TRIAGED\""));
  assert.match(detail, /value="NEW"/);
  assert.match(detail, /value="ACTIVE"/);
  assert.match(detail, /description:\s*editDescription/);
  assert.match(detail, /useUnsavedDraft/);

  const list = read('../app/events/[eventId]/incidents/page.tsx');
  assert.ok(!list.includes("value: 'REPORTED'"));
  assert.match(list, /IncidentStatusSchema\.options/);
  assert.match(list, /initialStatus/);
});

test('Lab queue aborts stale fetches, isolates unit lookup, and renders analystName', () => {
  const lab = read('../app/events/[eventId]/lab/page.tsx');
  assert.match(lab, /AbortController/);
  assert.match(lab, /Promise\.allSettled/);
  assert.match(lab, /item\.analystName/);
  assert.match(lab, /useUnsavedDraft/);
});

test('FilterBar tokens and WorkspaceNavigation legal-requests localization cover all 4 locales', () => {
  const filterBar = read('../components/common/FilterBar.tsx');
  assert.ok(!filterBar.includes('rgba(2, 132, 199, 0.1)'));
  assert.match(filterBar, /var\(--accent-subtle\)/);

  const nav = read('../lib/workspace-navigation.ts');
  assert.ok(nav.includes('Evidence & expert requests'));
  assert.ok(nav.includes('Beweis- und Gutachtenanfragen'));
  assert.ok(nav.includes('Wnioski o dowody i opinie'));
});

test('DEFCON cross-tab sync, ReadinessContext, and TeamWallboard use BroadcastChannel and 4-locale copy', () => {
  const hook = read('../hooks/useDefconReadiness.ts');
  assert.match(hook, /broadcastDefconUpdate/);
  assert.match(hook, /BroadcastChannel/);
  assert.match(hook, /cyris-defcon-sync/);

  const defconPanel = read('../components/command/DefconPanel.tsx');
  assert.match(defconPanel, /broadcastDefconUpdate\(eventId\)/);

  const readiness = read('../contexts/ReadinessContext.tsx');
  assert.ok(readiness.includes('Změna stupně pohotovosti'));
  assert.ok(readiness.includes('Bereitschaftsstufe geändert'));
  assert.ok(readiness.includes('Zmiana poziomu gotowości'));

  const wallboard = read('../components/command/TeamWallboard.tsx');
  assert.ok(wallboard.includes('DEFCON-Skala'));
  assert.ok(wallboard.includes('Włącz alerty DEFCON'));
  assert.match(wallboard, /defconLevelChanged\(previous\.current, state\)/);
});

test('Briefings organizer creation supports unit targeting, immediate release, and unsaved draft retention', () => {
  const briefings = read('../app/events/[eventId]/briefings/page.tsx');
  assert.match(briefings, /hasPermission\('scenario\.manage', eventId\)/);
  assert.match(briefings, /hasPermission\('scenario\.release', eventId\)/);
  assert.match(briefings, /createScenarioInject/);
  assert.match(briefings, /releaseScenarioInject/);
  assert.match(briefings, /useUnsavedDraft/);
  assert.match(briefings, /useDialogAccessibility/);
});

test('Relationships workspace syncs filter context in URL params and pre-populates RelationshipComposer', () => {
  const rel = read('../app/events/[eventId]/relationships/page.tsx');
  assert.match(rel, /useSearchParams/);
  assert.match(rel, /usePathname/);
  assert.match(rel, /initialSource=\{composerSource\}/);
  assert.match(rel, /linkFromSelected/);

  const composer = read('../components/common/RelationshipComposer.tsx');
  assert.match(composer, /initialSource\?: SearchResultItem \| null/);
  assert.match(composer, /prevEventIdRef/);
});

test('Licence workspace and view-model replace raw .slice(0, 8) UUID fallbacks', () => {
  const vm = read('../components/registry/licence-view-model.ts');
  assert.ok(!vm.includes('.slice(0, 8)'));

  const section = read('../components/registry/LicenceWorkspaceSection.tsx');
  assert.ok(!section.includes('.slice(0, 8)'));
});

test('Operational holds sync cross-tab via BroadcastChannel and surface restored/expired hold history', () => {
  const notice = read('../components/layout/EventOperationalHoldNotice.tsx');
  assert.match(notice, /broadcastOperationalHoldUpdate/);
  assert.match(notice, /BroadcastChannel/);
  assert.match(notice, /cyris-hold-sync/);

  const panel = read('../components/admin/OperationalHoldsPanel.tsx');
  assert.match(panel, /broadcastOperationalHoldUpdate\(eventId\)/);
  assert.match(panel, /<details[\s\S]*historyHeading/);
});

test('Cases and Registry provide PrintSheet print views and Case edit draft preservation without UUID slices', () => {
  const caseDetail = read('../app/events/[eventId]/cases/[caseId]/page.tsx');
  assert.match(caseDetail, /useUnsavedDraft/);
  assert.match(caseDetail, /cases\/\$\{caseId\}\/print/);

  const casePrint = read('../app/events/[eventId]/cases/[caseId]/print/page.tsx');
  assert.match(casePrint, /<PrintSheet/);
  assert.ok(!casePrint.includes('.slice(0, 8)'));

  const regDetail = read('../app/events/[eventId]/registry/[entityType]/[id]/page.tsx');
  assert.match(regDetail, /registry\/\$\{entityType\}\/\$\{id\}\/print/);

  const regPrint = read('../app/events/[eventId]/registry/[entityType]/[id]/print/page.tsx');
  assert.match(regPrint, /<PrintSheet/);
  assert.ok(!regPrint.includes('.slice(0, 8)'));
});

test('Briefings scheduled delivery, Communications UUID cleanup, and TriageBadge semantic styling are wired', () => {
  const briefings = read('../app/events/[eventId]/briefings/page.tsx');
  assert.match(briefings, /SCHEDULED_TIME/);
  assert.match(briefings, /AUTO_RELEASE/);

  const comms = read('../app/events/[eventId]/communications/page.tsx');
  assert.ok(!comms.includes('.slice(0, 8)'));

  const triage = read('../components/medical/TriageBadge.tsx');
  assert.ok(!triage.includes('bg-slate-800'));
  assert.ok(!triage.includes('bg-rose-950'));
  assert.match(triage, /var\(--status-danger-bg\)/);
  assert.ok(triage.includes('OKAMŽITÝ'));
  assert.ok(triage.includes('SOFORT'));
  assert.ok(triage.includes('NATYCHMIASTOWY'));
});

test('EXCON team checklists page, link, and runtime Evidence/Lab checklist wiring are complete', () => {
  const editor = read('../app/events/[eventId]/excon/checklists/page.tsx');
  assert.match(editor, /hasPermission\('scenario\.manage', eventId\)/);
  assert.match(editor, /publishTeamChecklist/);
  assert.match(editor, /deactivateTeamChecklist/);
  assert.match(editor, /listTeamChecklistExecutions/);
  assert.ok(editor.includes('Týmové kontrolní seznamy'));
  assert.ok(editor.includes('Historie provedených kontrolních seznamů'));
  assert.ok(editor.includes('Team-Checklisten'));
  assert.ok(editor.includes('Listy kontrolne zespołów'));

  const excon = read('../app/events/[eventId]/excon/page.tsx');
  assert.match(excon, /base \+ '\/excon\/checklists'/);

  const evidence = read('../app/events/[eventId]/evidence/page.tsx');
  assert.match(evidence, /getActiveTeamChecklist/);
  assert.match(evidence, /activeChecklist\.templateId/);

  const evidencePrint = read('../app/events/[eventId]/evidence/[evidenceId]/print/page.tsx');
  assert.match(evidencePrint, /checklist\.templateTitle/);

  const labDetail = read('../app/events/[eventId]/lab/[analysisId]/page.tsx');
  assert.match(labDetail, /getActiveTeamChecklist/);
  assert.match(labDetail, /TeamChecklistSubmissionSchema/);
  assert.match(labDetail, /activeIntakeSteps/);

  assert.match(editor, /FORENSIC_INTAKE/);
  const forensicDetail = read('../app/events/[eventId]/forensics/[analysisId]/page.tsx');
  assert.match(forensicDetail, /getActiveTeamChecklist/);
  assert.match(forensicDetail, /FORENSIC_INTAKE/);
  assert.match(forensicDetail, /intakeChecklistSnapshot/);

  const adminUsers = read('../app/admin/users/page.tsx');
  assert.match(adminUsers, /AdminAccountsManager/);
});
