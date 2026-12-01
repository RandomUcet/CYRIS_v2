import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('AG-UX13: AppShell places workspace-skip-link BEFORE SideNav in DOM order (WCAG 2.4.1) and localizes 4 locales', () => {
  const src = read('../components/layout/AppShell.tsx');
  const skipIdx = src.indexOf('className="workspace-skip-link"');
  const navIdx = src.indexOf('<SideNav');
  assert.ok(skipIdx > 0 && navIdx > 0, 'Both skip link and SideNav must exist');
  assert.ok(skipIdx < navIdx, 'Skip link must appear before SideNav in DOM order for first-Tab keyboard access');
  assert.ok(src.includes('Zum Hauptinhalt springen'));
  assert.ok(src.includes('Przejdź do głównej treści'));
});

test('AG-UX14: TopBar, SideNav, and Documents remove participant-facing exercise leaks and support 4 locales', () => {
  const topBar = read('../components/layout/TopBar.tsx');
  assert.ok(!topBar.includes('Stupeň připravenosti cvičení'));
  assert.ok(!topBar.includes('Exercise readiness'));
  assert.ok(!topBar.includes('New exercise notice'));
  assert.ok(!topBar.includes('Send exercise notice'));
  assert.ok(topBar.includes('Bereitschaftsstufe'));
  assert.ok(topBar.includes('Poziom gotowości'));
  assert.ok(topBar.includes('In CYRIS suchen'));
  assert.ok(topBar.includes('Szukaj w CYRIS'));

  const sideNav = read('../components/layout/SideNav.tsx');
  assert.ok(sideNav.includes('EINSATZBEREICH'));
  assert.ok(sideNav.includes('STANOWISKO OPERACYJNE'));
  assert.ok(sideNav.includes('Modul suchen…'));
  assert.ok(sideNav.includes('Znajdź moduł…'));

  const docs = read('../app/events/[eventId]/documents/page.tsx');
  assert.ok(!docs.includes("t('roles.exercise')"));
});
