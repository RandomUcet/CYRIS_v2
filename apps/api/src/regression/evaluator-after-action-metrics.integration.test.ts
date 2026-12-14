import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { ForbiddenException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { AfterActionReviewResponseSchema, TaskStatus } from '@cyris/contracts';
import {
  closeDatabaseConnection, evaluationObservations, eventMemberships, events, getDbClient,
  operationalTasks, organizationalUnits, resources, roleAssignments, rolePermissions, roles, users,
} from '@cyris/db';
import { generateId, Permissions, type PermissionKey } from '@cyris/shared';
import { AuditService } from '../modules/audit/audit.service.js';
import { AuthorizationService } from '../modules/authorization/authorization.service.js';
import type { AuthenticatedUser } from '../modules/auth/session.service.js';
import type { DatabaseService } from '../modules/database/database.service.js';
import { EvaluationService } from '../modules/evaluation/evaluation.service.js';
import { ResourceAccessService } from '../modules/resources/resource-access.service.js';
import { ResourceService } from '../modules/resources/resource.service.js';
import { requireVerifiedIsolatedDatabase } from './isolated-postgres-harness.js';

const databaseUrl = requireVerifiedIsolatedDatabase();

test('AAR totals all observations and counts only authorized task records across batches', {
  skip: databaseUrl ? false : 'Requires explicitly isolated local PostgreSQL',
}, async () => {
  const db = getDbClient({ url: databaseUrl!, max: 10 });
  const database = { client: db } as DatabaseService;
  const auth = new AuthorizationService(database);
  const access = new ResourceAccessService(database, auth);
  const audit = new AuditService(database);
  const evaluation = new EvaluationService(database, access, new ResourceService(database, audit, {} as never, {} as never), auth, audit);
  const eventId = generateId();
  const foreignEventId = generateId();
  const alpha = generateId();
  const bravo = generateId();
  const foreignUnit = generateId();
  const makeUser = (name: string): AuthenticatedUser => ({
    id: generateId(), email: `${name}-${generateId()}@example.invalid`, displayName: name, status: 'ACTIVE',
  });
  const analyst = makeUser('Evaluator');
  const reviewer = makeUser('Reviewer');
  const operator = makeUser('Operator');

  async function addRole(user: AuthenticatedUser, permissions: PermissionKey[]) {
    const membershipId = generateId();
    const roleId = generateId();
    await db.insert(eventMemberships).values({ id: membershipId, eventId, userId: user.id });
    await db.insert(roles).values({ id: roleId, eventId, name: user.displayName, slug: user.displayName.toLowerCase() });
    await db.insert(rolePermissions).values(permissions.map((permissionKey) => ({ roleId, permissionKey, scope: 'EVENT' })));
    await db.insert(roleAssignments).values({ membershipId, roleId });
    return roleId;
  }

  try {
    await db.insert(events).values([
      { id: eventId, name: 'Evaluator metric fixtures', slug: `aar-${eventId}` },
      { id: foreignEventId, name: 'Independent metric event', slug: `aar-${foreignEventId}` },
    ]);
    await db.insert(users).values([analyst, reviewer, operator]);
    const analystRole = await addRole(analyst, [Permissions.EVALUATION_READ, Permissions.TASK_READ]);
    await addRole(reviewer, [Permissions.EVALUATION_READ]);
    await addRole(operator, [Permissions.TASK_READ]);
    await db.insert(organizationalUnits).values([
      { id: alpha, eventId, name: 'Alpha', slug: 'alpha' },
      { id: bravo, eventId, name: 'Bravo', slug: 'bravo' },
      { id: foreignUnit, eventId: foreignEventId, name: 'Foreign unit', slug: 'foreign' },
    ]);
    await db.insert(evaluationObservations).values(Array.from({ length: 130 }, (_, i) => ({
      eventId, observerUserId: analyst.id, note: `Observation ${i}`,
      observedAt: new Date(Date.UTC(2027, 0, 1, 0, 0, i)),
      targetUnitId: i < 70 ? alpha : i < 110 ? bravo : foreignUnit,
      score: i < 35 ? 0 : null,
    })));
    await db.insert(evaluationObservations).values({ eventId: foreignEventId, observerUserId: analyst.id, note: 'Foreign observation', score: 5 });

    const statuses = [TaskStatus.COMPLETED, TaskStatus.COMPLETED, TaskStatus.OPEN, TaskStatus.IN_PROGRESS,
      ...Array.from({ length: 251 }, () => TaskStatus.CANCELLED), TaskStatus.COMPLETED, TaskStatus.COMPLETED];
    const tasks = statuses.map((status, i) => ({
      id: generateId(), status, taskNumber: `AAR-${i}`, title: 'Operational task fixture',
      eventId: i === 256 ? foreignEventId : eventId, createdByUserId: analyst.id,
    }));
    await db.insert(resources).values(tasks.map(({ id, eventId }, i) => ({
      id, eventId, resourceType: 'operational_task', visibility: i === 255 ? 'RESTRICTED' : 'EVENT',
      ownerUserId: i === 255 ? operator.id : analyst.id,
    })));
    await db.insert(operationalTasks).values(tasks);

    const report = AfterActionReviewResponseSchema.parse(await evaluation.getAfterActionReview(eventId, analyst));
    assert.equal(report.observationsCount, 130);
    assert.equal(report.scoresRecorded, 35, 'Zero scores count as scored observations');
    assert.deepEqual(report.unitSummaries, [
      { unitId: alpha, unitName: 'Alpha', observationsCount: 70, scoresRecorded: 35, averageScore: 0 },
      { unitId: bravo, unitName: 'Bravo', observationsCount: 40, scoresRecorded: 0, averageScore: null },
    ]);
    assert.deepEqual(report.taskCompletion, { completed: 2, eligible: 4, cancelled: 251 });
    assert.equal(report.recentObservations.length, 25);
    assert.equal(report.recentObservations[0]?.note, 'Observation 129');
    const pageTwo = await evaluation.listObservations(eventId, { page: 2, limit: 50 }, analyst);
    const pageThree = await evaluation.listObservations(eventId, { page: 3, limit: 50 }, analyst);
    assert.equal(pageTwo.length, 50);
    assert.equal(pageTwo[0]?.note, 'Observation 79');
    assert.equal(pageThree.length, 30);
    assert.equal(pageThree[0]?.note, 'Observation 29');
    assert.equal(report.recentObservations[0]?.targetUnitId, null);
    assert.equal(report.recentObservations[0]?.targetUnitName, undefined);

    const readOnly = await evaluation.getAfterActionReview(eventId, reviewer);
    assert.equal(readOnly.observationsCount, 130);
    assert.equal(readOnly.taskCompletion, null);
    await assert.rejects(evaluation.getAfterActionReview(eventId, operator), ForbiddenException);
    await assert.rejects(evaluation.getAfterActionReview(foreignEventId, analyst), ForbiddenException);
    await assert.rejects(evaluation.publishEvaluation(eventId, { notes: 'Fixture review' }, analyst), ForbiddenException);

    await db.delete(rolePermissions).where(eq(rolePermissions.roleId, analystRole));
    await db.insert(rolePermissions).values({ roleId: analystRole, scope: 'EVENT', permissionKey: Permissions.EVALUATION_READ });
    assert.equal((await evaluation.getAfterActionReview(eventId, analyst)).taskCompletion, null);
  } finally {
    await closeDatabaseConnection();
  }
});
