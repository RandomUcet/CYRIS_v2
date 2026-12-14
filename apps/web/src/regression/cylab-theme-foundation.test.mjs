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
