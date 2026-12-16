import assert from 'node:assert/strict';

export async function checkCommandReportReadiness(browser, base) {
  const event = 'ad577a03-3fe0-47ac-9276-3af97f662f21';
  const user = 'ad577a03-3fe0-47ac-9276-3af97f662f22';
  const now = new Date().toISOString();
  const reportId = 'ad577a03-3fe0-47ac-9276-3af97f662f23';
  const report = { id: reportId, eventId: event, title: 'Archived exercise picture', documentNumber: 'SIT-01',
    originalFilename: 'fixture-sitrep.md', documentType: 'SITREP', status: 'DRAFT', visibility: 'EVENT',
    byteSize: 64, sha256: '0'.repeat(64), textExtractionStatus: 'NO_TEXT', createdAt: now, versions: [] };
  const duplicate = { ...report, id: 'ad577a03-3fe0-47ac-9276-3af97f662f24', documentNumber: 'SIT-02' };
  const context = await browser.newContext({ locale: 'en-US', viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  try {
    await context.addCookies([{ name: 'cyris_session', value: 'fixture-only', url: base }]);
    let mode = 'ok';
    const writes = [];
    const detailReads = [];
    await context.route(base + '/api/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/command/sitrep') && route.request().method() === 'POST') {
        writes.push(route.request().postDataJSON());
        return route.fulfill({ status: 201, json: report });
      }
      if (route.request().method() !== 'GET') return route.abort();
      if (path === '/api/auth/me') return route.fulfill({ json: { user: { id: user, email: 'fixture@example.invalid', displayName: 'Fixture lead' }, memberships: [{ eventId: event, status: 'ACTIVE', permissions: ['command.read', 'event.read', 'document.read'], roleNames: [], unitIds: [] }], platformPermissions: [] } });
      if (path === '/api/events') return route.fulfill({ json: [{ id: event, name: 'Synthetic exercise', status: 'ACTIVE', startsAt: now }] });
      if (path === '/api/preferences/me') return route.fulfill({ json: { locale: 'en', timezone: 'Europe/Prague' } });
      if (path.endsWith('/operational-holds/current')) return route.fulfill({ json: { eventId: event, generatedAt: now, holds: [] } });
      if (path.endsWith('/documents')) return route.fulfill({ json: { items: [duplicate], total: 1, page: 1, limit: 20 } });
      if (path.endsWith('/documents/' + reportId)) {
        detailReads.push(path);
        return route.fulfill({ json: report });
      }
      if (path.endsWith('/command/operational-picture')) {
        if (mode === 'denied') return route.fulfill({ status: 403, json: { message: 'Fixture' } });
        if (mode === 'outage') return route.fulfill({ status: 503, json: { message: 'Fixture' } });
        if (mode === 'partial') return route.fulfill({ json: { eventId: event, generatedAt: now } });
        return route.fulfill({ json: { eventId: event, generatedAt: now, criticalIncidents: [], priorityTasks: [],
          recentActivities: [{ id: user, title: 'Synthetic received update', activityType: 'document.created', occurredAt: now }], medicalSummary: null } });
      }
      return route.fulfill({ status: 404, json: { message: 'Fixture' } });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(13000);
    await page.goto(base + '/events/' + event + '/command', { waitUntil: 'domcontentloaded', timeout: 50000 });
    const update = page.getByText('Synthetic received update', { exact: true });
    const open = page.getByRole('button', { name: 'Produce SITREP', exact: true });
    await update.waitFor();
    await open.click();
    const dialog = page.getByRole('dialog', { name: 'Produce Situation Report' });
    const save = dialog.getByRole('button', { name: 'Generate & Archive SITREP', exact: true });
    const refresh = dialog.getByRole('button', { name: 'Refresh report data', exact: true });
    const notes = dialog.locator('#sitrep-summary-input');
    const draft = 'Draft survives the interrupted exercise data refresh.';
    await notes.fill(draft);
    assert.equal(await notes.inputValue(), draft, 'The newly opened dialog must accept input without stealing focus');
    const unavailable = dialog.getByText('Load the current picture before saving. Your draft is kept.', { exact: true });
    const medicalOmitted = dialog.getByText(/The medical summary is unavailable and will not be included/);
    await medicalOmitted.waitFor();
    assert.equal(await notes.inputValue(), draft, 'Initial picture refresh must retain the draft');
    const refreshPicture = async (nextMode, expectedStatus) => {
      mode = nextMode;
      await Promise.all([
        page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/command/operational-picture') && response.status() === expectedStatus),
        refresh.click(),
      ]);
    };
    await refreshPicture('outage', 503);
    await unavailable.waitFor();
    await page.getByText(/Showing the last verified picture/).waitFor();
    assert.equal(await save.isDisabled(), true);
    assert.equal(await medicalOmitted.count(), 0);
    assert.equal(writes.length, 0);
    assert.equal(await notes.inputValue(), draft, 'Outage must retain the draft');
    await refreshPicture('partial', 200);
    await unavailable.waitFor();
    assert.equal(await save.isDisabled(), true);
    await refresh.waitFor();
    assert.equal(await notes.inputValue(), draft, 'Partial picture must retain the draft');
    await refreshPicture('denied', 403);
    await update.waitFor({ state: 'hidden' });
    await unavailable.waitFor();
    assert.equal(await save.isDisabled(), true);
    assert.equal(await notes.inputValue(), draft, 'Denied picture refresh must retain the draft');
    assert.equal(writes.length, 0);
    await refreshPicture('ok', 200);
    await medicalOmitted.waitFor();
    await save.click();
    await dialog.getByRole('status').filter({ hasText: 'SIT-01' }).waitFor();
    assert.equal(writes.length, 1);
    assert.equal(writes[0].includeMedicalSummary, false);
    assert.equal(writes[0].summary, draft);
    const openReport = dialog.getByRole('link', { name: 'Open saved report', exact: true });
    await openReport.waitFor();
    assert.equal(await save.count(), 0, 'A saved report is not a second editable form');
    await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Open saved report');
    await openReport.press('Enter');
    const exactReport = page.getByRole('dialog', { name: report.title, exact: true });
    await exactReport.getByText('SIT-01', { exact: true }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('document'), reportId);
    assert.deepEqual(detailReads, ['/api/events/' + event + '/documents/' + reportId]);
    assert.equal(writes.length, 1, 'Opening the archive must not create another report');

  } finally { await context.close(); }
}
