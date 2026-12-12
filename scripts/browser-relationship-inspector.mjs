import assert from 'node:assert/strict';

export async function checkRelationshipInspector(browser, base) {
  const event = '0edc0b10-2a56-45a1-8678-7d93c1e3be31';
  const user = '0edc0b10-2a56-45a1-8678-7d93c1e3be32';
  const date = '2026-12-10T12:15:00Z';
  const routePath = '/events/' + event + '/relationships';
  const fixture = {
    id: 'synthetic-link', relationshipType: 'RELATED_TO',
    sourceResourceId: 'case-001', targetResourceId: 'evidence-001',
    source: {type: 'case', title: 'Prověření skladu', identifier: 'SP-001'},
    target: {type: 'evidence', title: 'Předávací záznam', identifier: 'EV-001'},
  };
  const ctx = await browser.newContext({serviceWorkers: 'block', locale: 'cs-CZ', viewport: {width: 390, height: 844}});
  const writes = [];
  try {
    await ctx.addCookies([{name: 'cyris_session', value: 'synthetic-relationships', url: base}]);
    await ctx.route(base + '/api/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (route.request().method() !== 'GET') {
        writes.push(path);
        return route.abort();
      }
      if (path === '/api/auth/me') return route.fulfill({json: {
        user: {id: user, email: 'investigator@example.invalid', displayName: 'Vyšetřovatel'},
        memberships: [{eventId: event, status: 'ACTIVE', permissions: ['case.read'], roleNames: [], unitIds: []}],
        platformPermissions: [],
      }});
      if (path === '/api/events') return route.fulfill({json: [{id: event, name: 'Ukázková operace', status: 'ACTIVE', startsAt: date}]});
      if (path === '/api/preferences/me') return route.fulfill({json: {locale: 'cs', timezone: 'Europe/Prague'}});
      if (path === '/api' + routePath) return route.fulfill({json: [fixture]});
      return route.fulfill({status: 404, json: {message: 'Not mocked'}});
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(12000);
    await page.goto(base + routePath, {timeout: 55000, waitUntil: 'domcontentloaded'});
    await page.getByRole('button', {name: 'Tabulka vazeb', exact: true}).click();
    const inspector = page.getByRole('complementary', {name: 'Detail subjektu'});
    const heading = inspector.getByRole('heading', {name: 'Detail subjektu', exact: true});
    const opener = page.getByRole('table').getByRole('button', {name: fixture.source.title, exact: true});
    await opener.focus();
    await opener.press('Enter');
    await inspector.getByRole('heading', {name: fixture.source.title, exact: true}).waitFor();
    assert.ok(await heading.evaluate(el => document.activeElement === el));
    let rect = await heading.boundingBox();
    assert.ok(rect && rect.y >= 0 && rect.y < 844, 'inspector is in the phone viewport');
    await inspector.getByRole('button', {name: /Předávací záznam/}).click();
    await inspector.getByRole('heading', {name: fixture.target.title, exact: true}).waitFor();
    assert.ok(await heading.evaluate(el => document.activeElement === el));
    await inspector.getByRole('button', {name: 'Zavřít detail', exact: true}).click();
    assert.ok(await opener.evaluate(el => document.activeElement === el));
    rect = await opener.boundingBox();
    assert.ok(rect && rect.y >= 0 && rect.y < 844, 'return to the original row on close');

    // With both panes side by side, selecting a row does not move keyboard focus away.
    await page.setViewportSize({width: 1440, height: 900});
    await opener.press('Enter');
    await inspector.getByRole('heading', {name: fixture.source.title, exact: true}).waitFor();
    assert.ok(await opener.evaluate(el => document.activeElement === el));
    assert.deepEqual(writes, []);
    console.log('Relationship inspector opens in view on a phone, restores the row on close, and keeps desktop focus.');
  } finally {
    await ctx.close();
  }
}
