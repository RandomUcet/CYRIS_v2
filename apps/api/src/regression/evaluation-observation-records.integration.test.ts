import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { CreateEvaluationObservationRequestSchema, EvaluationQueryFiltersSchema } from '@cyris/contracts';
import {
  auditEvents, cases, closeDatabaseConnection, documents, evaluationObjectives, evaluationObservations,
  eventMemberships, events, evidence, getDbClient, persons, resources, roleAssignments, rolePermissions, roles, users,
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

test('observation links enforce canonical record access on creation, later viewing and after-action review', {
  skip: databaseUrl ? false : 'Requires explicitly isolated local PostgreSQL',
}, async () => {
  const db = getDbClient({ url: databaseUrl!, max: 10 });
  const database = { client: db } as DatabaseService;
  const auth = new AuthorizationService(database);
  const access = new ResourceAccessService(database, auth);
  const audit = new AuditService(database);
  const resourceService = new ResourceService(database, audit, {} as never, {} as never);
  const service = new EvaluationService(database, access, resourceService, auth, audit);
  const eventId = generateId();
  const foreignEventId = generateId();
  const makeUser = (name: string): AuthenticatedUser => ({
    id: generateId(), email: `${name}-${generateId()}@example.invalid`, displayName: name, status: 'ACTIVE',
  });
  const author = makeUser('Evaluator');
  const reviewer = makeUser('Reviewer');
  const participant = makeUser('Participant');
  const publicEvidence = generateId();
  const privateEvidence = generateId();
  const foreignEvidence = generateId();
  const caseId = generateId();
  const missingId = generateId();
  const personId = generateId();
  const personIdentifier = `PER-OBS-${personId.slice(-12)}`;
  const documentId = generateId();
  const legacyObservationId = generateId();
  const legacyDocumentObservationId = generateId();
  const query = EvaluationQueryFiltersSchema.parse({});

  async function addRole(user: AuthenticatedUser, permissions: PermissionKey[]) {
    const membershipId = generateId();
    const roleId = generateId();
    await db.insert(eventMemberships).values({ id: membershipId, eventId, userId: user.id });
    await db.insert(roles).values({ id: roleId, eventId, name: user.displayName, slug: user.displayName.toLowerCase() });
    await db.insert(rolePermissions).values(permissions.map((permissionKey) => ({
      roleId, permissionKey, scope: 'EVENT',
    })));
    await db.insert(roleAssignments).values({ membershipId, roleId });
    return roleId;
  }

  function observation(relatedResourceId?: string) {
    return CreateEvaluationObservationRequestSchema.parse({ note: 'Evaluator field note', relatedResourceId });
  }

  try {
    await db.insert(events).values([
      { id: eventId, name: 'Evaluation observation links', slug: `evaluation-${eventId}` },
      { id: foreignEventId, name: 'Independent evaluation event', slug: `evaluation-${foreignEventId}` },
    ]);
    await db.insert(users).values([author, reviewer, participant]);
    const authorRole = await addRole(author, [
      Permissions.EVALUATION_OBSERVE, Permissions.EVALUATION_READ, Permissions.EVALUATION_MANAGE, Permissions.EVIDENCE_READ,
      Permissions.REGISTRY_READ, Permissions.DOCUMENT_READ,
    ]);
    await addRole(reviewer, [Permissions.EVALUATION_READ]);
    await addRole(participant, [Permissions.EVIDENCE_READ]);
    await db.insert(resources).values([
      { id: publicEvidence, eventId, resourceType: 'evidence', visibility: 'EVENT' },
      { id: privateEvidence, eventId, resourceType: 'evidence', visibility: 'RESTRICTED', ownerUserId: participant.id },
      { id: foreignEvidence, eventId: foreignEventId, resourceType: 'evidence', visibility: 'EVENT' },
      { id: caseId, eventId, resourceType: 'case', visibility: 'EVENT' },
      { id: personId, eventId, resourceType: 'person', visibility: 'EVENT' },
      { id: documentId, eventId, resourceType: 'document', visibility: 'EVENT' },
    ]);
    await db.insert(evidence).values([
      { id: publicEvidence, evidenceNumber: 'EV-OBS-01', title: 'Visible instrument record', evidenceType: 'DIGITAL', currentHolderId: author.id },
      { id: privateEvidence, evidenceNumber: 'EV-OBS-02', title: 'Restricted instrument record', evidenceType: 'DIGITAL', currentHolderId: participant.id },
      { id: foreignEvidence, evidenceNumber: 'EV-OBS-03', title: 'Foreign instrument record', evidenceType: 'DIGITAL', currentHolderId: participant.id },
    ]);
    await db.insert(cases).values({ id: caseId, caseNumber: 'CASE-OBS-01', title: 'Case requires case authority' });
    await db.insert(persons).values({ id: personId, displayName: 'Synthetic linked person', identifier: personIdentifier });
    await db.insert(documents).values({
      id: documentId, eventId, title: 'Synthetic linked document', documentNumber: 'DOC-OBS-01',
      originalFilename: 'fixture.txt', mimeType: 'text/plain', byteSize: 1,
      objectKey: 'fixture/test-document', sha256: '0'.repeat(64),
    });

    const unavailable = (error: unknown) => error instanceof NotFoundException &&
      error.message === 'Related record is unavailable in this event';
    for (const id of [privateEvidence, foreignEvidence, missingId, caseId]) {
      await assert.rejects(service.createObservation(eventId, observation(id), author), unavailable);
    }
    await assert.rejects(service.createObservation(eventId, observation(publicEvidence), participant), ForbiddenException);
    assert.deepEqual(await service.listObservations(eventId, query, author), []);
    assert.deepEqual(await db.select().from(auditEvents).where(eq(auditEvents.eventId, eventId)), []);

    const objective = await service.createObjective(eventId, {
      code: 'RUBRIC-01', title: 'Operational handover', description: 'Complete handover', weight: 1, status: 'ACTIVE',
    }, author);
    const criterion = await service.createCriterion(eventId, objective.id, {
      description: 'Handover is complete', measurementType: 'SCORE', maximumScore: 5, sequence: 0,
    }, author);
    const rubricObservation = CreateEvaluationObservationRequestSchema.parse({
      objectiveId: objective.id, criterionId: criterion.id, observationType: 'CRITERION_EVALUATION',
      note: 'Handover assessed', score: 0, result: 'NOT_MET',
    });
    const assessment = await service.createObservation(eventId, rubricObservation, author);
    assert.equal(assessment.criterionDescription, criterion.description);
    assert.equal(assessment.score, 0);
    assert.equal((await service.getObjective(eventId, objective.id, author)).criteria[0]?.id, criterion.id);
    await assert.rejects(service.createObservation(eventId, { ...rubricObservation, score: 6 }, author), BadRequestException);
    await assert.rejects(service.updateObservation(eventId, assessment.id, { score: 6 }, author), BadRequestException);
    assert.equal((await service.updateObservation(eventId, assessment.id, { score: 5 }, author)).score, 5);
    const unusedCriterion = await service.createCriterion(eventId, objective.id, {
      description: 'Unassessed objective criterion', measurementType: 'OBSERVATION', sequence: 1,
    }, author);
    await service.createObservation(eventId, {
      ...rubricObservation, note: 'Follow-up assessment', score: undefined, result: 'UNOBSERVED',
    }, author);
    const rubricReport = await service.getAfterActionReview(eventId, reviewer);
    assert.deepEqual(rubricReport.criterionSummaries, [{
      criterionId: criterion.id, observationsCount: 2, scoresRecorded: 1,
      met: 0, exceeded: 0, partiallyMet: 0, notMet: 1, unobserved: 1,
    }]);
    assert.ok(rubricReport.objectives[0]?.criteria.some(c => c.id === unusedCriterion.id));

    const saved = await service.createObservation(eventId, observation(publicEvidence), author);
    assert.equal(saved.relatedResourceId, publicEvidence);
    assert.equal(saved.relatedResourceType, 'evidence');
    assert.equal(saved.relatedResourceTitle, 'Visible instrument record');
    assert.equal(saved.relatedResourceIdentifier, 'EV-OBS-01');
    const noLink = await service.createObservation(eventId, observation(), author);
    assert.equal(noLink.relatedResourceId, null);
    const filtered = { objectiveId: objective.id, criterionId: criterion.id, limit: 1 };
    const [pageOne, pageTwo] = await Promise.all([1, 2].map(page =>
      service.listObservations(eventId, EvaluationQueryFiltersSchema.parse({ ...filtered, page }), reviewer)));
    assert.equal(pageOne.length, 1);
    assert.equal(pageTwo.length, 1);
    assert.deepEqual(new Set([...pageOne, ...pageTwo].map(item => item.note)), new Set(['Handover assessed', 'Follow-up assessment']));
    assert.deepEqual(await service.listObservations(eventId,
      EvaluationQueryFiltersSchema.parse({ ...filtered, criterionId: unusedCriterion.id }), reviewer), []);

    await assert.rejects(service.listObservations(eventId, query, participant), ForbiddenException);

    const readableNote = await service.getObservation(eventId, saved.id, reviewer);
    assert.equal(readableNote.note, saved.note);
    assert.equal(readableNote.relatedResourceId, null);
    assert.equal(readableNote.relatedResourceTitle, undefined);
    assert.equal(readableNote.relatedResourceIdentifier, undefined);
    const reviewerReport = await service.getAfterActionReview(eventId, reviewer);
    assert.equal(reviewerReport.recentObservations.find(({ id }) => id === saved.id)?.relatedResourceId, null);

    await db.insert(evaluationObservations).values([
      { id: legacyObservationId, eventId, observerUserId: author.id, note: 'Stored legacy note', relatedResourceId: foreignEvidence },
      { id: legacyDocumentObservationId, eventId, observerUserId: author.id, note: 'Legacy document', relatedResourceId: documentId },
    ]);
    assert.equal((await service.getObservation(eventId, legacyObservationId, author)).relatedResourceId, null);
    assert.equal((await service.getObservation(eventId, legacyDocumentObservationId, author)).relatedResourceTitle, 'Synthetic linked document');
    assert.equal((await service.createObservation(eventId, observation(personId), author)).relatedResourceIdentifier, personIdentifier);
    assert.equal((await service.getObservation(eventId, legacyDocumentObservationId, reviewer)).relatedResourceId, null);
    await db.update(evidence).set({ title: 'Renamed instrument record' }).where(eq(evidence.id, publicEvidence));
    assert.equal((await service.getObservation(eventId, saved.id, author)).relatedResourceTitle, 'Renamed instrument record');

    await db.delete(rolePermissions).where(eq(rolePermissions.roleId, authorRole));
    await db.insert(rolePermissions).values([
      { roleId: authorRole, permissionKey: Permissions.EVALUATION_READ, scope: 'EVENT' },
      { roleId: authorRole, permissionKey: Permissions.EVALUATION_OBSERVE, scope: 'EVENT' },
    ]);
    const authorObservations = await service.listObservations(eventId, query, author);
    assert.equal(authorObservations.find(({ id }) => id === saved.id)?.relatedResourceId, null);
    const [persisted] = await db.select().from(evaluationObservations).where(eq(evaluationObservations.id, saved.id));
    assert.equal(persisted?.relatedResourceId, publicEvidence);

    await db.insert(evaluationObjectives).values({
      eventId, code: 'LOCKED', title: 'Locked evaluation', description: 'Completed evaluator review', status: 'LOCKED',
    });
    await assert.rejects(service.createObservation(eventId, observation(), author), BadRequestException);
  } finally {
    // The verified disposable database owns these fixtures and their immutable audit events.
    await closeDatabaseConnection();
  }
});
