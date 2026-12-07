import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

async function loadCopyModule() {
  const source = read('../app/admin/admin-overview-copy.ts');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return import('data:text/javascript;base64,' + Buffer.from(transpiled).toString('base64'));
}

test('AG-UX02 admin console copy supports cs, en, de, pl and derives honest alerts without fake green states', async () => {
  const { getAdminCopy, buildPlatformAlerts, formatUptime } = await loadCopyModule();

  for (const loc of ['cs', 'en', 'de', 'pl']) {
    const c = getAdminCopy(loc);
    assert.ok(c.infraCardTitle.length > 0, `${loc}: infraCardTitle`);
    assert.ok(c.aiCardTitle.length > 0, `${loc}: aiCardTitle`);
    assert.ok(c.corpusCardTitle.length > 0, `${loc}: corpusCardTitle`);
    assert.ok(c.infraSeparationNote.length > 0, `${loc}: infraSeparationNote`);
    assert.ok(c.searchOperationsAria && c.clearOperationsFilters, `${loc}: operation search and reset`);
    assert.notEqual(c.searchOperationsAria, c.filterOperationsAria);
    assert.ok(c.operationsUnavailable && c.retryOperations);
    for (const dep of ['postgres', 'redis', 'typesense', 'storage', 'mail']) {
      assert.ok(c.depNames[dep], `${loc}: depNames.${dep}`);
    }
  }

  assert.notEqual(getAdminCopy('de').infraCardTitle, getAdminCopy('en').infraCardTitle);
  assert.notEqual(getAdminCopy('pl').infraCardTitle, getAdminCopy('en').infraCardTitle);
  assert.notEqual(getAdminCopy('cs').infraCardTitle, getAdminCopy('en').infraCardTitle);

  assert.equal(formatUptime(undefined), '—');
  assert.equal(formatUptime(3660), '1h 1m');
  assert.equal(formatUptime(90000), '1d 1h');

  const en = getAdminCopy('en');

  // Unverified health produces explicit danger alert pointing to /admin/health
  const unverified = buildPlatformAlerts({
    copy: en,
    canViewHealth: true,
    canViewIntegrations: false,
    canViewCorpus: false,
    health: null,
    readiness: null,
    healthProblem: true,
    providers: null,
    corpus: null,
  });
  assert.equal(unverified.length, 1);
  assert.equal(unverified[0].severity, 'danger');
  assert.equal(unverified[0].href, '/admin/health');

  // Degraded Typesense + degraded AI + corpus fallback produces actionable alerts with exact links
  const degraded = buildPlatformAlerts({
    copy: en,
    canViewHealth: true,
    canViewIntegrations: true,
    canViewCorpus: true,
    health: { status: 'ok', version: '2.6.0', uptime: 120, timestamp: '' },
    readiness: {
      status: 'down',
      dependencies: {
        postgres: { status: 'up', latencyMs: 3 },
        redis: { status: 'up', latencyMs: 2 },
        typesense: { status: 'down', latencyMs: 1200 },
        storage: { status: 'up', latencyMs: 8 },
        mail: { status: 'down' },
      },
    },
    healthProblem: false,
    providers: [{ id: '1', name: 'DGX Spark', enabled: true, status: 'DEGRADED' }],
    corpus: {
      sync: { paused: false, active: true, hasError: true },
      index: { status: 'UNAVAILABLE', inSync: false },
      job: null,
    },
  });
  assert.equal(degraded.length, 4);
  assert.ok(degraded.some((a) => a.id === 'infra-critical-down' && a.severity === 'danger' && a.href === '/admin/health'));
  assert.ok(degraded.some((a) => a.id === 'infra-mail-down' && a.severity === 'warning'));
  assert.ok(degraded.some((a) => a.id === 'ai-degraded' && a.href === '/admin/settings/integrations/ai'));
  assert.ok(degraded.some((a) => a.id === 'corpus-attention' && a.severity === 'danger'));

  // Scoped non-platform user sees zero unauthorized alerts
  const scoped = buildPlatformAlerts({
    copy: en,
    canViewHealth: false,
    canViewIntegrations: false,
    canViewCorpus: false,
    health: null,
    readiness: null,
    healthProblem: true,
    providers: null,
    corpus: null,
  });
  assert.equal(scoped.length, 0);
});

test('AG-UX02 /admin page is valid TSX and preserves authorization, smoke selectors, and route separation', () => {
  const page = read('../app/admin/page.tsx');
  const sf = ts.createSourceFile('page.tsx', page, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  assert.deepEqual(
    sf.parseDiagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, ' ')),
    [],
  );
  // Required smoke and security contracts
  assert.ok(page.includes('aria-labelledby="admin-operations"'));
  assert.ok(page.includes('id="admin-operations"'));
  assert.ok(page.includes('aria-labelledby="admin-tools"'));
  assert.ok(page.includes('canAccessAdminRoute(link.href'));
  assert.ok(page.includes("hasPermission('scenario.manage',eventId)"));
  assert.ok(page.includes('/excon'));
  assert.ok(page.includes('/admin/health'));
  assert.ok(!page.includes('/scenario/control'));
});

test('admin overview keeps critical alerts above operations and detailed telemetry below', () => {
  const page = read('../app/admin/page.tsx');
  const alerts = page.indexOf('className={styles.alertStack}');
  const operations = page.indexOf('aria-labelledby="admin-operations"');
  const tools = page.indexOf('aria-labelledby="admin-tools"');
  const telemetry = page.indexOf('className={styles.telemetryBand}');
  assert.ok(alerts >= 0 && alerts < operations);
  assert.ok(operations < tools && tools < telemetry);
});


test('operation filters cover all lifecycle stages and search accents, status and slug', async () => {
  const { getAdminCopy, OPERATION_FILTERS, operationFilterLabels, filterAdminOperations } = await loadCopyModule();
  const statusList=['DRAFT','PREPARATION','ACTIVE','CLOSED','ARCHIVED'];
  const records=statusList.map(status=>({status,name:'Říční štáb',slug:'river-'+status.toLowerCase()}));
  assert.deepEqual([...OPERATION_FILTERS].sort(),['ALL',...statusList].sort());
  for(const locale of ['cs','en','de','pl']){
    const labels=operationFilterLabels(getAdminCopy(locale));
    for(const status of statusList){
      assert.ok(labels[status]);
      assert.deepEqual(filterAdminOperations(records,status,'',labels).map(r=>r.status),[status]);
    }
  }
  const labels=operationFilterLabels(getAdminCopy('cs'));
  assert.deepEqual(filterAdminOperations(records,'ALL','  ricni priprava ',labels).map(r=>r.status),['PREPARATION']);
  assert.deepEqual(filterAdminOperations(records,'ALL','river-closed stab',labels).map(r=>r.status),['CLOSED']);
  assert.deepEqual(filterAdminOperations(records,'ACTIVE','priprava',labels),[]);
  const future = {status:'FUTURE_STATE',name:'Future fixture',slug:'future'};
  assert.deepEqual(filterAdminOperations([...records,future],'ALL','future_state',labels),[future]);
});

test('admin operations does not render a failed list as empty and can retry just the list', () => {
  const page = read('../app/admin/page.tsx');
  const context = read('../contexts/EventContext.tsx');
  const failure = page.indexOf(') : eventsLoadError ? (');
  assert.ok(failure >= 0 && failure < page.indexOf(') : ordered.length === 0 ? ('));
  assert.ok(page.includes('onClick={() => void refreshEvents()}'));
  assert.ok(context.includes('if (request !== eventsRequest.current) return;'));
  assert.ok(context.includes('setEventsLoadError(true)') && context.includes('setEventsLoadError(false)'));
});
