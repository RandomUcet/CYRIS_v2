import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { argon2id, hash } from 'argon2';
import { closeDatabaseConnection, getDbClient, sql } from '@cyris/db';

async function main() {
  const { DATABASE_URL, CYRIS_TEST_DATABASE_ISOLATED, CYRIS_SUPPORT_FIXTURE, CYRIS_BROWSER_FIXTURE_PASSWORD } = process.env;
  if (!DATABASE_URL || CYRIS_TEST_DATABASE_ISOLATED !== 'true' || !CYRIS_SUPPORT_FIXTURE || !CYRIS_BROWSER_FIXTURE_PASSWORD) {
    throw new Error('Isolated support fixture settings required');
  }
  const database = new URL(DATABASE_URL);
  if (database.hostname !== '127.0.0.1' || !['/cyris_browser_smoke', '/cyris_support_queue'].includes(database.pathname)) {
    throw new Error('Unexpected support fixture database');
  }

  const event = randomUUID();
  const foreign = randomUUID();
  const requester = randomUUID();
  const responder = randomUUID();
  const alternate = randomUUID();
  const teamRole = randomUUID();
  const requesterRole = randomUUID();
  const request = randomUUID();
  const otherRequest = randomUUID();
  const foreignRequest = randomUUID();
  const suffix = event.slice(0, 8);
  const requesterEmail = `requester-${suffix}@example.invalid`;
  const responderEmail = `responder-${suffix}@example.invalid`;
  const alternateEmail = `alternate-${suffix}@example.invalid`;
  const passwordHash = await hash(CYRIS_BROWSER_FIXTURE_PASSWORD, { type: argon2id });
  await getDbClient().transaction(async tx => {
    await tx.execute(sql`
      INSERT INTO events(id, slug, name, status, default_locale, default_timezone) VALUES
        (${event}, ${'support-browser-' + suffix}, 'Koordinační centrum', 'ACTIVE', 'cs', 'Europe/Prague'),
        (${foreign}, ${'support-other-' + suffix}, 'Oddělená operace', 'ACTIVE', 'cs', 'Europe/Prague')
    `);
    await tx.execute(sql`
      INSERT INTO roles (id, event_id, name, slug) VALUES
        (${teamRole}, ${event}, 'Koordinátor podpory', 'support-coordinator'),
        (${requesterRole}, ${event}, 'Člen týmu', 'support-participant')
    `);
    for (const [roleId, permissions] of [
      [teamRole, ['event.read', 'scenario.manage']],
      [requesterRole, ['event.read']],
    ] as const) {
      for (const permission of permissions) {
        await tx.execute(sql`INSERT INTO role_permissions(id, role_id, permission_key, scope)
          VALUES (gen_random_uuid(), ${roleId}, ${permission}, 'EVENT')`);
      }
    }
    for (const [user, email, name, roleId] of [
      [requester, requesterEmail, 'Eliška Veselá', requesterRole],
      [responder, responderEmail, 'David Horák', teamRole],
      [alternate, alternateEmail, 'Dana Hájková', teamRole],
    ] as const) {
      const membership = randomUUID();
      await tx.execute(sql`INSERT INTO users (id, email, display_name) VALUES (${user}, ${email}, ${name})`);
      await tx.execute(sql`INSERT INTO user_identities (id, user_id, provider_type, provider_subject, password_hash)
        VALUES (gen_random_uuid(), ${user}, 'LOCAL', ${email}, ${passwordHash})`);
      await tx.execute(sql`INSERT INTO user_preferences (user_id, locale, timezone) VALUES (${user}, 'cs', 'Europe/Prague')`);
      await tx.execute(sql`INSERT INTO event_memberships (id, event_id, user_id) VALUES (${membership}, ${event}, ${user})`);
      await tx.execute(sql`INSERT INTO role_assignments (id, role_id, membership_id) VALUES (gen_random_uuid(), ${roleId}, ${membership})`);
    }
    for (const [id, eventId, owner, assigned, category, subject, state, time] of [
      [request, event, requester, responder, 'NAVIGATION', 'Výpadek přehledu pokynů', 'OPEN', '2026-12-06T07:25:00Z'],
      [otherRequest, event, alternate, alternate, 'TECHNICAL', 'Potvrzení přístupu k tabuli', 'OPEN', '2026-12-06T07:30:00Z'],
      [randomUUID(), event, requester, responder, 'TECHNICAL', 'Obnovení pracovního přístupu', 'ANSWERED', '2026-12-06T07:45:00Z'],
      [randomUUID(), event, requester, null, 'TASK', 'Chybějící přehled úkolů', 'OPEN', '2026-12-06T08:03:00Z'],
      [randomUUID(), event, requester, responder, 'NAVIGATION', 'Uzavřený dotaz k tabuli', 'RESOLVED', '2026-12-06T08:10:00Z'],
      [randomUUID(), event, alternate, alternate, 'NAVIGATION', 'Uzavřený dotaz jiného žadatele', 'RESOLVED', '2026-12-06T08:13:00Z'],
      [foreignRequest, foreign, requester, responder, 'OTHER', 'Cizí operační žádost', 'OPEN', '2026-12-06T07:35:00Z'],
      [randomUUID(), foreign, requester, responder, 'NAVIGATION', 'Uzavřený dotaz jiné operace', 'RESOLVED', '2026-12-06T08:18:00Z'],
    ] as const) {
      await tx.execute(sql`INSERT INTO support_requests
        (id, event_id, requester_id, assigned_to_user_id, category, subject, status, updated_at)
        VALUES (${id}, ${eventId}, ${owner}, ${assigned}, ${category}, ${subject}, ${state}, ${time})`);
    }
    for (const [actor, kind, body, time] of [
      [requester, 'PARTICIPANT', 'Pokyn ke změně frekvence se v přehledu nezobrazuje.', '2026-12-06T07:04:00Z'],
      [responder, 'EXCON', 'Ověřuji zveřejnění pokynu pro vaši jednotku. Zatím zůstaňte na současné frekvenci.', '2026-12-06T07:15:00Z'],
      [requester, 'PARTICIPANT', 'Po obnovení přehledu je stále vidět jen předchozí pokyn.', '2026-12-06T07:25:00Z'],
    ] as const) {
      await tx.execute(sql`INSERT INTO support_messages (id, request_id, author_id, author_kind, body, created_at)
        VALUES (gen_random_uuid(), ${request}, ${actor}, ${kind}, ${body}, ${time})`);
    }
  });
  await writeFile(CYRIS_SUPPORT_FIXTURE, JSON.stringify({
    event, foreign, request, foreignRequest, otherRequest, requesterEmail, responderEmail, alternateEmail, alternate,
  }), { mode: 0o600, flag: 'wx' });
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Support fixture failed');
  process.exitCode = 1;
}).finally(closeDatabaseConnection);
