import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { hash, argon2id } from 'argon2';
import { closeDatabaseConnection, getDbClient, sql } from '@cyris/db';

async function main() {
  const { DATABASE_URL, CYRIS_TEST_DATABASE_ISOLATED, CYRIS_BROWSER_FIXTURE_PATH, CYRIS_BROWSER_FIXTURE_PASSWORD, CYRIS_TASK_JOURNEY_FIXTURE } = process.env;
  if (!DATABASE_URL || CYRIS_TEST_DATABASE_ISOLATED !== 'true' || !CYRIS_BROWSER_FIXTURE_PATH || !CYRIS_BROWSER_FIXTURE_PASSWORD || !CYRIS_TASK_JOURNEY_FIXTURE) {
    throw new Error('Isolated browser fixture settings are required');
  }
  const database = new URL(DATABASE_URL);
  if (database.hostname !== '127.0.0.1' || database.pathname !== '/cyris_browser_smoke') {
    throw new Error('Unexpected browser fixture database');
  }

  const fixture = JSON.parse(await readFile(CYRIS_BROWSER_FIXTURE_PATH, 'utf8'));
  const { event, bpsUnit, requesterId: operator, requesterEmail: operatorEmail, foreign, participantEmail } = fixture;
  const coordinator = randomUUID();
  const coordinatorEmail = 'browser-crisis-coordinator@example.invalid';
  const membership = randomUUID();
  const queueRole = randomUUID();
  const incident = randomUUID();
  const task = randomUUID();
  const db = getDbClient();
  const passwordHash = await hash(CYRIS_BROWSER_FIXTURE_PASSWORD, { type: argon2id, memoryCost: 65536, timeCost: 3, parallelism: 4 });

  await db.transaction(async tx => {
    const [context] = await tx.execute(sql`
      SELECT units.id AS unit, roles.id AS role
      FROM organizational_units AS units
      JOIN events ON events.id = units.event_id
      JOIN roles ON roles.event_id = events.id
      WHERE events.id = ${event} AND events.slug = 'browser-active'
        AND units.slug = 'juniorsky-krizovy-stab' AND roles.slug = 'team-crisis-operator'
    `);
    if (!context?.unit || !context.role) throw new Error('Canonical crisis coordinator fixture is missing');
    await tx.execute(sql`INSERT INTO users(id,email,display_name) VALUES(${coordinator},${coordinatorEmail},'Koordinátor Karel')`);
    await tx.execute(sql`INSERT INTO user_identities(id,user_id,provider_type,provider_subject,password_hash)
      VALUES(gen_random_uuid(),${coordinator},'LOCAL',${coordinatorEmail},${passwordHash})`);
    await tx.execute(sql`INSERT INTO event_memberships(id,event_id,user_id) VALUES(${membership},${event},${coordinator})`);
    await tx.execute(sql`INSERT INTO membership_unit_assignments(id,membership_id,unit_id) VALUES(gen_random_uuid(),${membership},${context.unit})`);
    await tx.execute(sql`INSERT INTO role_assignments(id,role_id,membership_id,unit_id)
      VALUES(gen_random_uuid(),${context.role},${membership},${context.unit})`);
    await tx.execute(sql`INSERT INTO roles(id,event_id,name,slug)
      VALUES(${queueRole},${event},'Přehled úkolů týmu','browser-unit-task-reader')`);
    await tx.execute(sql`INSERT INTO role_permissions(id,role_id,permission_key,scope)
      VALUES(gen_random_uuid(),${queueRole},'task.read','UNIT')`);
    await tx.execute(sql`INSERT INTO role_assignments(id,role_id,membership_id,unit_id)
      SELECT gen_random_uuid(),${queueRole},id,${bpsUnit} FROM event_memberships
      WHERE event_id=${event} AND user_id=${operator}`);
    await tx.execute(sql`UPDATE user_preferences SET locale='cs',timezone='Europe/Prague' WHERE user_id=${operator}`);
    await tx.execute(sql`INSERT INTO user_preferences(user_id,locale,timezone) VALUES(${coordinator},'cs','Europe/Prague')`);

    await tx.execute(sql`INSERT INTO resources(id,event_id,resource_type,visibility,owning_unit_id,owner_user_id)
      VALUES(${incident},${event},'incident','EVENT',${context.unit},${coordinator}),
        (${task},${event},'operational_task','EVENT',${context.unit},${coordinator})`);
    await tx.execute(sql`INSERT INTO incidents(id,incident_number,title,status,owning_unit_id)
      VALUES(${incident},'INC-BROWSER-201','Výpadek dodávky vody','NEW',${context.unit})`);
    await tx.execute(sql`INSERT INTO operational_tasks(
        id,event_id,task_number,title,status,priority,source_type,source_resource_id,
        owning_unit_id,assigned_unit_id,assigned_user_id,created_by_user_id,due_at,updated_at)
      VALUES(${task},${event},'TASK-BROWSER-201','Ověřit náhradní zásobování','OPEN','URGENT',
        'INCIDENT',${incident},${context.unit},${bpsUnit},${operator},${coordinator},
        '2027-01-21T11:00:00Z','2026-01-01T10:00:00Z')`);

    await tx.execute(sql`
      WITH queue AS (
        INSERT INTO resources(id,event_id,resource_type,visibility,owning_unit_id,owner_user_id)
        SELECT gen_random_uuid(),${event},'operational_task','EVENT',${context.unit},${coordinator}
        FROM generate_series(1,51) RETURNING id
      ), numbered AS (
        SELECT id, row_number() OVER (ORDER BY id) AS number FROM queue
      )
      INSERT INTO operational_tasks(id,event_id,task_number,title,status,priority,source_type,
        owning_unit_id,assigned_unit_id,assigned_user_id,created_by_user_id,updated_at)
      SELECT id,${event},'TASK-QUEUE-'||number,'Koordinační podklad '||number,'OPEN','NORMAL','MANUAL',
        ${context.unit},${bpsUnit},${operator},${coordinator},'2026-03-01T10:00:00Z'
      FROM numbered
    `);
  });

  await writeFile(CYRIS_TASK_JOURNEY_FIXTURE, JSON.stringify({
    event, foreign, bpsUnit, operator, operatorEmail, coordinatorEmail, participantEmail, incident, task,
  }), { mode: 0o600, flag: 'wx' });
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Participant task fixture failed');
  process.exitCode = 1;
}).finally(closeDatabaseConnection);
