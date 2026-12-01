import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('AG-UX08: Communications center removes hardcoded dark Tailwind classes, supports 4 locales, and preserves confirmation & audience preview guards', () => {
  const page = readFileSync(new URL('../app/events/[eventId]/broadcast/page.tsx', import.meta.url), 'utf8');
  const copy = readFileSync(new URL('../app/events/[eventId]/broadcast/broadcast-copy.ts', import.meta.url), 'utf8');
  const notif = readFileSync(new URL('../components/layout/NotificationCenter.tsx', import.meta.url), 'utf8');

  assert.ok(!page.includes('bg-slate-900'), 'broadcast/page.tsx must not hardcode dark bg-slate-900');
  assert.ok(!page.includes('text-slate-100'), 'broadcast/page.tsx must not hardcode text-slate-100');
  assert.ok(page.includes('previewExerciseBroadcastAudience'), 'audience preview guard missing');
  assert.ok(page.includes('window.confirm('), 'send/schedule/cancel confirmations missing');
  assert.ok(page.includes('activeTab'), 'tabbed history/plans workspace missing');
  assert.ok(notif.includes('Array.isArray(res.data.newItems)'), 'NotificationCenter defensive array guard missing');

  for (const loc of ['cs:', 'en:', 'de:', 'pl:']) {
    assert.ok(copy.includes(loc), `Missing locale ${loc} in broadcast-copy.ts`);
  }
});
