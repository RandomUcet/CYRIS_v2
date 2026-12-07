import { test } from 'node:test';
import assert from 'node:assert/strict';
import { overviewActivityLabel, overviewCopy } from './overview-copy.js';

test('overview headings, briefing periods and known activity codes follow the selected language', () => {
  const values = ['en', 'cs', 'de', 'pl'].map(locale => [
    overviewCopy(locale)('incidents'),
    overviewCopy(locale)('lastTwoHours'),
    overviewActivityLabel(locale, 'task.created'),
  ]);
  assert.deepEqual(values, [
    ['Active incidents', 'Last 2 hours', 'Task created'],
    ['Aktivní incidenty', 'Poslední 2 hodiny', 'Úkol vytvořen'],
    ['Aktive Vorfälle', 'Letzte 2 Stunden', 'Aufgabe erstellt'],
    ['Aktywne incydenty', 'Ostatnie 2 godziny', 'Utworzono zadanie'],
  ]);
});

test('unknown activity values remain intact and unsupported locale falls back to English', () => {
  for (const value of ['custom.record', '__proto__', 'Team briefing']) {
    assert.equal(overviewActivityLabel('cs', value), value);
  }
  assert.equal(overviewCopy('xx')('overview'), 'Overview');
  assert.equal(overviewActivityLabel('xx', 'task.created'), 'Task created');
});
