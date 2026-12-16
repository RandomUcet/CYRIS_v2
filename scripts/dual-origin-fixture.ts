import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { argon2id, hash } from 'argon2';
import {
  addMissingEventTemplates,
  closeDatabaseConnection,
  getDbClient,
  sql,
} from '@cyris/db';
import { bootstrapSystem } from './system-bootstrap.js';

async function main() {
  const url = process.env.DATABASE_URL;
  const output = process.env.CYRIS_DUAL_ORIGIN_FIXTURE_PATH;
  const password = process.env.CYRIS_DUAL_ORIGIN_FIXTURE_PASSWORD;

  if (
    process.env.CYRIS_TEST_DATABASE_ISOLATED !== 'true' ||
    !url ||
    !output ||
    !password
  ) {
    throw new Error(
      'Isolated dual-origin fixture requires CYRIS_TEST_DATABASE_ISOLATED=true, DATABASE_URL, CYRIS_DUAL_ORIGIN_FIXTURE_PATH, CYRIS_DUAL_ORIGIN_FIXTURE_PASSWORD'
    );
  }

  const parsed = new URL(url);
  if (
    (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') ||
    parsed.pathname !== '/cyris_dual_origin_acceptance'
  ) {
    throw new Error(`Refusing non-isolated database target: ${parsed.hostname}${parsed.pathname}`);
  }

  const db = getDbClient();
  if (
    (await db.execute(sql`SELECT id FROM events LIMIT 1`)).length ||
    (await db.execute(sql`SELECT id FROM users LIMIT 1`)).length
  ) {
    throw new Error('Dual-origin fixture database must be empty');
  }

  await bootstrapSystem(db, {});

  const eventId = randomUUID();
  const userAId = randomUUID();
  const userBId = randomUUID();
  const emailA = 'dual-origin-a@example.invalid';
  const emailB = 'dual-origin-b@example.invalid';
  const passwordHash = await hash(password, {
    type: argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 4,
  });

  await db.transaction(async (tx) => {
    await tx.execute(sql`
      INSERT INTO events (id, slug, name, description, status, default_locale)
      VALUES (${eventId}, 'dual-origin-check', 'Dual-Origin Acceptance Exercise', 'Synthetic fixture for #366/#367', 'ACTIVE', 'en')
    `);

    for (const [id, email, name] of [
      [userAId, emailA, 'Dual Origin Tester A'],
      [userBId, emailB, 'Dual Origin Tester B'],
    ] as const) {
      await tx.execute(sql`
        INSERT INTO users (id, email, display_name)
        VALUES (${id}, ${email}, ${name})
      `);
      await tx.execute(sql`
        INSERT INTO user_identities (id, user_id, provider_type, provider_subject, password_hash)
        VALUES (gen_random_uuid(), ${id}, 'LOCAL', ${email}, ${passwordHash})
      `);
      await tx.execute(sql`
        INSERT INTO user_preferences (user_id, locale)
        VALUES (${id}, 'en')
      `);
    }

    await addMissingEventTemplates(tx, eventId);
    const [bpsUnit] = await tx.execute(sql`
      SELECT id FROM organizational_units WHERE event_id = ${eventId} AND slug = 'bezpecnostne-pravni-sluzby' LIMIT 1
    `);
    if (!bpsUnit?.id) throw new Error('Canonical unit missing');
    const unitId = String(bpsUnit.id);

    for (const userId of [userAId, userBId]) {
      const membershipId = randomUUID();
      await tx.execute(sql`
        INSERT INTO event_memberships (id, event_id, user_id)
        VALUES (${membershipId}, ${eventId}, ${userId})
      `);
      await tx.execute(sql`
        INSERT INTO membership_unit_assignments (id, membership_id, unit_id)
        VALUES (gen_random_uuid(), ${membershipId}, ${unitId})
      `);
      await tx.execute(sql`
        INSERT INTO role_assignments (id, role_id, membership_id, unit_id)
        SELECT gen_random_uuid(), id, ${membershipId}, ${unitId}
        FROM roles
        WHERE event_id = ${eventId} AND slug = 'exercise-organizer'
      `);
    }
  });

  await writeFile(
    output,
    JSON.stringify({ eventId, emailA, emailB, userAId, userBId }, null, 2),
    { mode: 0o600, flag: 'wx' }
  );
  console.log(`Seeded isolated dual-origin fixture -> ${output}`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : 'Dual-origin fixture failed');
    process.exitCode = 1;
  })
  .finally(closeDatabaseConnection);
