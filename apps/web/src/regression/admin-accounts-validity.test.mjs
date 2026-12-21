import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

const sourcePath = new URL('../components/admin/AdminAccountsManager.tsx', import.meta.url);
const src = readFileSync(sourcePath, 'utf8');

test('AdminAccountsManager parses as valid TSX', () => {
  const result = ts.transpileModule(src, {
    fileName: 'AdminAccountsManager.tsx',
    compilerOptions: {
      jsx: ts.JsxEmit.Preserve,
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
    reportDiagnostics: true,
  });
  const errors = (result.diagnostics ?? []).filter(
    (d) => d.category === ts.DiagnosticCategory.Error
  );
  assert.equal(errors.length, 0, errors.map((e) => e.messageText).join('\n'));
});

test('create flow defaults to TEMPORARY (72h), resets on open/cancel/success, and preserves drafts on error', () => {
  assert.match(src, /const DEFAULT_CREATE_MODE:\s*AdminAccountValidityMode\s*=\s*'TEMPORARY';/);
  assert.match(src, /const DEFAULT_CREATE_HOURS\s*=\s*72;/);
  assert.match(src, /useState<AdminAccountValidityMode>\(DEFAULT_CREATE_MODE\)/);
  assert.match(src, /useState\(DEFAULT_CREATE_HOURS\)/);

  // resetCreateForm restores defaults
  const resetStart = src.indexOf('function resetCreateForm()');
  assert.ok(resetStart > 0);
  const resetBlock = src.slice(resetStart, src.indexOf('}', resetStart) + 1);
  assert.match(resetBlock, /setCreateEmail\(''\)/);
  assert.match(resetBlock, /setCreateName\(''\)/);
  assert.match(resetBlock, /setCreateMode\(DEFAULT_CREATE_MODE\)/);
  assert.match(resetBlock, /setCreateHours\(DEFAULT_CREATE_HOURS\)/);

  // open, close, Escape, and success all invoke resetCreateForm
  assert.match(src, /function openCreateModal\(\)[\s\S]*?resetCreateForm\(\);[\s\S]*?setCreateOpen\(true\);/);
  assert.match(src, /function closeCreateModal\(\)[\s\S]*?setCreateOpen\(false\);[\s\S]*?resetCreateForm\(\);/);
  assert.match(src, /useDialogAccessibility\(createOpen, \(\) => \{\s*if \(!busy\) closeCreateModal\(\);/);
  assert.match(src, /setCredentials\(res\.data\);[\s\S]*?setCreateOpen\(false\);[\s\S]*?resetCreateForm\(\);/);

  // Create error branch keeps modal open and does not reset form values
  const createStart = src.indexOf('async function handleCreate(');
  const createEnd = src.indexOf('async function handleToggleActivate(');
  const createBody = src.slice(createStart, createEnd);
  const errorBranch = createBody.slice(
    createBody.indexOf('if (!res.ok || !res.data)'),
    createBody.indexOf('setCredentials(')
  );
  assert.doesNotMatch(errorBranch, /resetCreateForm|setCreateOpen\(false\)/);
  assert.match(errorBranch, /setActionError\(/);

  // TEMPORARY radio appears before PERMANENT in the create modal
  const createModal = src.slice(src.indexOf('id="create-account-title"'), src.indexOf('{validityTarget && ('));
  const tempRadioIdx = createModal.indexOf("checked={createMode === 'TEMPORARY'}");
  const permRadioIdx = createModal.indexOf("checked={createMode === 'PERMANENT'}");
  assert.ok(tempRadioIdx > 0 && permRadioIdx > tempRadioIdx, 'TEMPORARY option must precede PERMANENT');
});

test('pagination clamps via API response page and all four modals surface actionError', () => {
  assert.match(src, /if \(res\.data\.page !== page\)\s*\{\s*setPage\(res\.data\.page\);/);
  const errorAlerts = src.match(/\{actionError && <p role="alert" className="roster-action-error">\{actionError\}<\/p>\}/g) ?? [];
  // 1 main inline + 4 modals (create, validity, enroll, confirm)
  assert.equal(errorAlerts.length, 5, 'Expected actionError alert inline and in all 4 modals');
});

test('AdminAccountsManager COPY covers cs, en, de, pl with full key parity', () => {
  const sf = ts.createSourceFile('AdminAccountsManager.tsx', src, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  let copyNode = null;
  sf.forEachChild((node) => {
    if (ts.isVariableStatement(node)) {
      for (const decl of node.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.name.text === 'COPY' && decl.initializer && ts.isObjectLiteralExpression(decl.initializer)) {
          copyNode = decl.initializer;
        }
      }
    }
  });
  assert.ok(copyNode, 'COPY object not found');
  const keysByLocale = new Map();
  for (const prop of copyNode.properties) {
    if (ts.isPropertyAssignment(prop) && ts.isIdentifier(prop.name) && ts.isObjectLiteralExpression(prop.initializer)) {
      keysByLocale.set(
        prop.name.text,
        prop.initializer.properties
          .filter((p) => ts.isPropertyAssignment(p) && ts.isIdentifier(p.name))
          .map((p) => p.name.text)
          .sort()
      );
    }
  }
  assert.deepEqual([...keysByLocale.keys()].sort(), ['cs', 'de', 'en', 'pl']);
  const enKeys = keysByLocale.get('en');
  for (const locale of ['cs', 'de', 'pl']) {
    assert.deepEqual(keysByLocale.get(locale), enKeys, `Key mismatch in locale ${locale}`);
  }
});

test('admin users workspace integrates RecordInspector, mobile cards, clear filters, and 4-locale copy without window.confirm', () => {
  assert.match(src, /<RecordInspector\b/);
  assert.match(src, /apiClient\s*\.getAdminAccount\(/);
  assert.match(src, /compact=\{\{/);
  assert.match(src, /clearFilters/);

  const files = [
    ['PlatformAdministrators.tsx', '../components/admin/PlatformAdministrators.tsx'],
    ['TeamPreviewAccess.tsx', '../components/admin/TeamPreviewAccess.tsx'],
    ['LdapTeamAssignments.tsx', '../components/admin/LdapTeamAssignments.tsx'],
    ['admin/users/page.tsx', '../app/admin/users/page.tsx'],
  ];
  for (const [name, rel] of files) {
    const code = readFileSync(new URL(rel, import.meta.url), 'utf8');
    const result = ts.transpileModule(code, {
      fileName: name,
      compilerOptions: {
        jsx: ts.JsxEmit.Preserve,
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
      },
      reportDiagnostics: true,
    });
    const errors = (result.diagnostics ?? []).filter(
      (d) => d.category === ts.DiagnosticCategory.Error
    );
    assert.equal(errors.length, 0, `${name}: ${errors.map((e) => e.messageText).join('\n')}`);
    assert.doesNotMatch(code, /window\.confirm\(/, `${name} must not use window.confirm`);
    if (name !== 'admin/users/page.tsx') {
      for (const locale of ['cs', 'en', 'de', 'pl']) {
        assert.match(code, new RegExp(`\\b${locale}:\\s*\\{`), `${name} missing locale ${locale}`);
      }
    } else {
      assert.doesNotMatch(code, /<LocalTestAccounts\b/, 'admin/users/page.tsx must not duplicate LocalTestAccounts');
      assert.match(code, /compact=\{\{/);
      assert.match(code, /confirmBusy/);
      assert.match(code, /confirmError/);
    }
  }
});
