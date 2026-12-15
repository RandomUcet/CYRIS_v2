import assert from 'node:assert/strict';

export async function checkCommandReportReadiness(browser, base) {
  const event = 'ad577a03-3fe0-47ac-9276-3af97f662f21';
  const user = 'ad577a03-3fe0-47ac-9276-3af97f662f22';
  const now = new Date().toISOString();
  const context = await browser.newContext({ locale: 'en-US', viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  try {
    await context.addCookies([{ name: 'cyris_session', value: 'fixture-only', url: base }]);
    let mode = 'ok';
    const writes = [];
    await context.route(base + '/api/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/command/sitrep') && route.request().method() === 'POST') {
        writes.push(route.request().postDataJSON());
        return route.fulfill({ json: { documentNumber: 'SIT-01' } });
      }
      if (route.request().method() !== 'GET') return route.abort();
      if (path === '/api/auth/me') return route.fulfill({ json: { user: { id: user, email: 'fixture@example.invalid', displayName: 'Fixture lead' }, memberships: [{ eventId: event, status: 'ACTIVE', permissions: ['command.read', 'event.read'], roleNames: [], unitIds: [] }], platformPermissions: [] } });
      if (path === '/api/events') return route.fulfill({ json: [{ id: event, name: 'Synthetic exercise', status: 'ACTIVE', startsAt: now }] });
      if (path === '/api/preferences/me') return route.fulfill({ json: { locale: 'en', timezone: 'Europe/Prague' } });
      if (path.endsWith('/operational-holds/current')) return route.fulfill({ json: { eventId: event, generatedAt: now, holds: [] } });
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
    await notes.fill('Draft survives the interrupted exercise data refresh.');
    const unavailable = dialog.getByText('Load the current picture before saving. Your draft is kept.', { exact: true });
    const medicalOmitted = dialog.getByText(/The medical summary is unavailable and will not be included/);
    await medicalOmitted.waitFor();
    mode = 'outage';
    await refresh.click();
    await unavailable.waitFor();
    await page.getByText(/Showing the last verified picture/).waitFor();
    assert.equal(await save.isDisabled(), true);
    assert.equal(await medicalOmitted.count(), 0);
    assert.equal(writes.length, 0);
    mode = 'partial';
    await refresh.click();
    await unavailable.waitFor();
    assert.equal(await save.isDisabled(), true);
    mode = 'denied';
    await refresh.click();
    await update.waitFor({ state: 'hidden' });
    await unavailable.waitFor();
    assert.equal(await save.isDisabled(), true);
    assert.equal(await notes.inputValue(), 'Draft survives the interrupted exercise data refresh.');
    assert.equal(writes.length, 0);
    mode = 'ok';
    await refresh.click();
    await medicalOmitted.waitFor();
    await save.click();
    await dialog.getByRole('status').filter({ hasText: 'SIT-01' }).waitFor();
    assert.equal(writes.length, 1);
    assert.equal(writes[0].includeMedicalSummary, false);
    assert.equal(writes[0].summary, 'Draft survives the interrupted exercise data refresh.');
  } finally { await context.close(); }
}
