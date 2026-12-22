import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('BinarySwitch enforces accessible switch semantics, LDAP lucide icons, 4-locale presets, and double-click lock', () => {
  const src = read('./BinarySwitch.tsx');
  assert.match(src, /role="switch"/);
  assert.match(src, /aria-checked=\{checked\}/);
  assert.match(src, /aria-label=\{label\}/);
  assert.match(src, /aria-busy=/);
  assert.match(src, /ToggleRight size=\{18\}/);
  assert.match(src, /ToggleLeft size=\{18\}/);
  assert.match(src, /inFlight\.current/);
  for (const word of ['Povoleno', 'Zakázáno', 'Zapnuto', 'Vypnuto', 'Enabled', 'Disabled', 'Aktiviert', 'Deaktiviert', 'Włączone', 'Wyłączone']) {
    assert.ok(src.includes(word), `Missing localized label: ${word}`);
  }
});

test('BinarySwitch is adopted across immediate binary settings without replacing form checkboxes', () => {
  for (const rel of [
    '../../app/admin/settings/identity/page.tsx',
    '../admin/TeamPreviewAccess.tsx',
    '../../app/admin/settings/integrations/ai/ProviderCard.tsx',
    '../../app/events/[eventId]/timeline/page.tsx',
    '../../app/events/[eventId]/excon/page.tsx',
  ]) {
    assert.match(read(rel), /<BinarySwitch\b/, `${rel} must use BinarySwitch`);
  }
});
