import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const pageSrc = read('../app/events/[eventId]/communications/page.tsx');
const copySrc = read('../app/events/[eventId]/communications/communications-copy.ts');
const cssSrc = read('../app/events/[eventId]/communications/communications.module.css');

test('communications workspace parses cleanly as strict TSX/TS', () => {
  for (const [name, code, kind] of [
    ['communications/page.tsx', pageSrc, ts.ScriptKind.TSX],
    ['communications-copy.ts', copySrc, ts.ScriptKind.TS],
  ]) {
    const sf = ts.createSourceFile(name, code, ts.ScriptTarget.ES2022, true, kind);
    assert.equal(sf.parseDiagnostics.length, 0, `${name} has parse diagnostics`);
  }
});

test('communications-copy covers CS/EN/DE/PL completely without English spread fallback', () => {
  assert.doesNotMatch(copySrc, /\.\.\.EN\b/, 'PL dictionary must not fall back to ...EN');
  const sf = ts.createSourceFile('communications-copy.ts', copySrc, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const dicts = new Map();
  sf.forEachChild((node) => {
    if (ts.isVariableStatement(node)) {
      for (const decl of node.declarationList.declarations) {
        if (
          ts.isIdentifier(decl.name) &&
          ['CS', 'EN', 'DE', 'PL'].includes(decl.name.text) &&
          decl.initializer &&
          ts.isObjectLiteralExpression(decl.initializer)
        ) {
          dicts.set(
            decl.name.text,
            decl.initializer.properties
              .filter((p) => ts.isPropertyAssignment(p) && ts.isIdentifier(p.name))
              .map((p) => p.name.text)
              .sort()
          );
        }
      }
    }
  });
  assert.deepEqual([...dicts.keys()].sort(), ['CS', 'DE', 'EN', 'PL']);
  const enKeys = dicts.get('EN');
  for (const loc of ['CS', 'DE', 'PL']) {
    assert.deepEqual(dicts.get(loc), enKeys, `Key mismatch in ${loc}`);
  }
});

test('communications guards late folder switches, isolates drafts, supports mobile back and keyboard nav, and keeps View As read-only', () => {
  assert.match(pageSrc, /activeViewRef\.current !== requestView/);
  assert.match(pageSrc, /const switchView = \(/);
  assert.match(pageSrc, /const closeDetailToList = \(/);
  assert.match(pageSrc, /setReplyDrafts\(\(\{ \[sentKey\]: _sent, \.\.\.remaining \}\) => remaining\)/);
  assert.match(pageSrc, /handleThreadKeyDown/);
  assert.match(pageSrc, /handleDetailKeyDown/);
  assert.match(pageSrc, /mobileDetailOpen/);
  assert.match(pageSrc, /directoryState === 'failed'/);
  assert.match(pageSrc, /outboundState === 'failed'/);
  assert.match(pageSrc, /readOnlyPreviewNotice/);
  assert.match(pageSrc, /threadItemUnread/);
  assert.match(pageSrc, /folderKey = JSON\.stringify\(\[eventId, activeView, searchQuery, page, effectiveUnreadOnly\]\)/);
  assert.match(pageSrc, /listCommunicationThreads\(eventId, folder, q, targetPage, PAGE_SIZE, effectiveOnlyUnread\)/);
  assert.doesNotMatch(pageSrc, /threads\.filter\(\(t\) => t\.unread\)/, 'Unread filtering must run server-side across all inbox pages');
  assert.match(cssSrc, /\.splitGridDetailOpen/);
  assert.match(cssSrc, /\.mobileBackBtn/);
  assert.match(cssSrc, /#E15C19/);
  assert.doesNotMatch(cssSrc, /#2563eb|#1d4ed8/i, 'Generic blue accents must be replaced with CYLAB tokens');
});
