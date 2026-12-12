import assert from 'node:assert/strict';
import test from 'node:test';
import { relationshipTypeLabel } from './investigation-copy.js';

test('common stored case and evidence links render localized labels without changing codes', () => {
  const localizations = {
    cs: ['Připojeno k', 'Vyšetřuje', 'Získáno z'],
    en: ['Attached to', 'Investigates', 'Extracted from'],
    de: ['Angehängt an', 'Untersucht', 'Extrahiert aus'],
    pl: ['Dołączono do', 'Bada', 'Pozyskano z'],
  };
  const codes = ['ATTACHED_TO', 'INVESTIGATES', 'EXTRACTED_FROM'];
  for (const [locale, expected] of Object.entries(localizations)) {
    assert.deepEqual(codes.map(code => relationshipTypeLabel(locale, code)), expected);
    assert.equal(relationshipTypeLabel(locale, 'CUSTOM_LINK'), 'custom link');
  }
});
