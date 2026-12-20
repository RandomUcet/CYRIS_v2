import 'reflect-metadata';
import assert from 'node:assert/strict';
import net from 'node:net';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import {
  getDbClient,
  closeDatabaseConnection,
  events,
  users,
  eventMemberships,
  organizationalUnits,
  membershipUnitAssignments,
  roles,
  rolePermissions,
  roleAssignments,
  resources,
  cases,
  documents,
  auditEvents,
  internalThreads,
  internalMessages,
  internalMessageRecipients,
  internalMessageUserDeliveries,
  outboundEmailDispatches,
} from '@cyris/db';
import { generateId, Permissions } from '@cyris/shared';
import { AuthorizationService } from '../modules/authorization/authorization.service.js';
import { AuditService } from '../modules/audit/audit.service.js';
import { ResourceAccessService } from '../modules/resources/resource-access.service.js';
import { CommunicationsController } from '../modules/communications/communications.controller.js';
import { CommunicationsService } from '../modules/communications/communications.service.js';
import { MailService } from '../modules/mail/mail.service.js';
import { inspectRelationalRetention } from '../scripts/retention-relational-plan.js';
import {
  requireVerifiedIsolatedDatabase,
  skipWithoutVerifiedDatabase,
} from './isolated-postgres-harness.js';

skipWithoutVerifiedDatabase(
  'Phase 2.2 Internal Communications & Authorized Outbound Email: ACL, scoped link redaction, drafts, retry & retention',
  async () => {
    const db = getDbClient({ url: requireVerifiedIsolatedDatabase()! });
    const eventId = generateId();
    const otherEventId = generateId();
    const aliceId = generateId();
    const bobId = generateId();
    const bob2Id = generateId();
    const carolId = generateId();
    const exconId = generateId();
    const outsiderId = generateId();
    const unitAId = generateId();
    const unitBId = generateId();
    const aliceMemberId = generateId();
    const bobMemberId = generateId();
    const bob2MemberId = generateId();
    const carolMemberId = generateId();
    const exconMemberId = generateId();
    const policeRoleId = generateId();
    const exconRoleId = generateId();
    const restrictedCaseId = generateId();
    const restrictedDocumentId = generateId();

    const alice = { id: aliceId, status: 'ACTIVE', email: 'alice@example.invalid', displayName: 'Alice Police' } as any;
    const bob = { id: bobId, status: 'ACTIVE', email: 'bob@example.invalid', displayName: 'Bob Medic' } as any;
    const bob2 = { id: bob2Id, status: 'ACTIVE', email: 'bob2@example.invalid', displayName: 'Bob2 Medic' } as any;
    const carol = { id: carolId, status: 'ACTIVE', email: 'carol@example.invalid', displayName: 'Carol LateJoiner' } as any;
    const excon = { id: exconId, status: 'ACTIVE', email: 'excon@example.invalid', displayName: 'EXCON Lead' } as any;
    const outsider = { id: outsiderId, status: 'ACTIVE', email: 'outsider@example.invalid', displayName: 'Outsider' } as any;

    let nextOutcome: 'accepted' | 'failed' | 'unknown' = 'accepted';
    const sentEmails: Array<{ to: string; subject: string; text: string }> = [];
    const fakeMail = {
      summary: () => ({ mode: 'capture', notificationsEnabled: true, testRecipientConfigured: true }),
      sendAuthorizedCommunication: async (mail: { to: string; subject: string; text: string }) => {
        sentEmails.push(mail);
        if (nextOutcome === 'accepted') return { outcome: 'accepted' };
        if (nextOutcome === 'unknown') return { outcome: 'unknown', reason: 'connection' };
        return { outcome: 'failed', reason: 'rejected' };
      },
    };
    const fakeConfig = {
      values: {
        PUBLIC_WEB_URL: 'http://127.0.0.1:3000',
        SMTP_MODE: 'capture',
        SMTP_TEST_RECIPIENT: 'capture@example.invalid',
      },
    };

    try {
      const rollback = new Error('rollback synthetic communications fixture');
      await assert.rejects(
        db.transaction(async (tx) => {
      await tx.insert(users).values([
        { id: aliceId, email: `${aliceId}@example.invalid`, displayName: 'Alice Police', status: 'ACTIVE' },
        { id: bobId, email: `${bobId}@example.invalid`, displayName: 'Bob Medic', status: 'ACTIVE' },
        { id: bob2Id, email: `${bob2Id}@example.invalid`, displayName: 'Bob2 Medic', status: 'ACTIVE' },
        { id: carolId, email: `${carolId}@example.invalid`, displayName: 'Carol LateJoiner', status: 'ACTIVE' },
        { id: exconId, email: `${exconId}@example.invalid`, displayName: 'EXCON Lead', status: 'ACTIVE' },
        { id: outsiderId, email: `${outsiderId}@example.invalid`, displayName: 'Outsider', status: 'ACTIVE' },
      ]);
      await tx.insert(events).values([
        { id: eventId, slug: eventId, name: 'Comms Test Operation', status: 'ACTIVE' },
        { id: otherEventId, slug: otherEventId, name: 'Other Operation', status: 'ACTIVE' },
      ]);
      await tx.insert(organizationalUnits).values([
        { id: unitAId, eventId, name: 'Police Alpha', slug: 'police-alpha' },
        { id: unitBId, eventId, name: 'Medical Beta', slug: 'medical-beta' },
      ]);
      await tx.insert(eventMemberships).values([
        { id: aliceMemberId, eventId, userId: aliceId, status: 'ACTIVE' },
        { id: bobMemberId, eventId, userId: bobId, status: 'ACTIVE' },
        { id: bob2MemberId, eventId, userId: bob2Id, status: 'ACTIVE' },
        { id: carolMemberId, eventId, userId: carolId, status: 'ACTIVE' },
        { id: exconMemberId, eventId, userId: exconId, status: 'ACTIVE' },
        { eventId: otherEventId, userId: outsiderId, status: 'ACTIVE' },
      ]);
      await tx.insert(membershipUnitAssignments).values([
        { membershipId: aliceMemberId, unitId: unitAId },
        { membershipId: bobMemberId, unitId: unitBId },
        { membershipId: bob2MemberId, unitId: unitBId },
      ]);
      await tx.insert(roles).values([
        { id: policeRoleId, eventId, name: 'Police', slug: 'comms-police' },
        { id: exconRoleId, eventId, name: 'EXCON', slug: 'comms-excon' },
      ]);
      await tx.insert(rolePermissions).values([
        { roleId: policeRoleId, permissionKey: Permissions.CASE_READ, scope: 'EVENT' },
        { roleId: policeRoleId, permissionKey: Permissions.DOCUMENT_READ, scope: 'EVENT' },
        { roleId: exconRoleId, permissionKey: Permissions.COMMUNICATION_EMAIL_SEND, scope: 'EVENT' },
      ]);
      await tx.insert(roleAssignments).values([
        { roleId: policeRoleId, membershipId: aliceMemberId },
        { roleId: exconRoleId, membershipId: exconMemberId },
      ]);

      // Create a UNIT-scoped investigation case owned by Police Alpha (Bob Medic cannot read it!)
      await tx.insert(resources).values({
        id: restrictedCaseId,
        eventId,
        resourceType: 'case',
        visibility: 'UNIT',
        owningUnitId: unitAId,
        ownerUserId: aliceId,
      });
      await tx.insert(cases).values({
        id: restrictedCaseId,
        caseNumber: 'CASE-0042',
        title: 'Confidential Police Investigation',
        status: 'OPEN',
        priority: 'HIGH',
        owningUnitId: unitAId,
      });

      await tx.insert(resources).values({
        id: restrictedDocumentId, eventId, resourceType: 'document', visibility: 'UNIT',
        owningUnitId: unitAId, ownerUserId: aliceId,
      });
      await tx.insert(documents).values({
        id: restrictedDocumentId, eventId, title: 'Synthetic shared subject', documentNumber: 'DOC-0043',
        originalFilename: 'fixture.txt', mimeType: 'text/plain', byteSize: 1,
        objectKey: 'fixture/communications-document', sha256: '0'.repeat(64),
      });

      const provider = { client: tx } as any;
      const auth = new AuthorizationService(provider);
      const audit = new AuditService(provider);
      const access = new ResourceAccessService(provider, auth);
      const service = new CommunicationsService(provider, auth, audit, access, fakeMail as any, fakeConfig as any);

      // 1. Cross-event outsider denied
      await assert.rejects(service.getDirectory(eventId, outsider), ForbiddenException);

      // 2. Directory never leaks raw email addresses
      const dir = await service.getDirectory(eventId, alice);
      assert.equal(dir.canSendOutboundEmail, false);
      assert.ok(dir.users.some((u) => u.id === bobId && !('email' in u)));
      assert.ok(dir.attachableResources.some((r) => r.id === restrictedCaseId));
      assert.equal(dir.attachableResources.find(r => r.id === restrictedDocumentId)?.label,
        'DOC-0043 · Synthetic shared subject');
      assert.ok(!(await service.getDirectory(eventId, bob)).attachableResources.some(r => r.id === restrictedDocumentId));


      // 3. Draft lifecycle -> edit -> send with scoped restricted case link to Bob's unit!
      const draftThread = await service.createMessage(eventId, alice, {
        subject: 'Coordination handoff',
        body: 'Initial draft body.',
        recipients: [{ type: 'UNIT', id: unitBId }],
        linkedResourceIds: [restrictedCaseId],
        saveAsDraft: true,
      });
      assert.equal(draftThread.messages[0]!.status, 'DRAFT');
      await assert.rejects(service.replyToThread(eventId,alice,draftThread.threadId,{body:'Draft only',linkedResourceIds:[]}),ConflictException);

      // Bob cannot see Alice's unsent draft
      await assert.rejects(service.getThread(eventId, bob, draftThread.threadId), ForbiddenException);

      await service.updateDraft(eventId, alice, draftThread.messages[0]!.id, {
        body: 'Updated message body referencing CASE-0042.',
      });
      const sentThread = await service.sendDraft(eventId, alice, draftThread.messages[0]!.id);
      assert.equal(sentThread.messages[0]!.status, 'SENT');
      assert.equal(sentThread.messages[0]!.links[0]!.accessible, true);
      assert.match(sentThread.messages[0]!.links[0]!.label, /CASE-0042/);
      const sentId=sentThread.messages[0]!.id;
      await assert.rejects(service.updateDraft(eventId,alice,sentId,{body:'Do not overwrite sent message'}),NotFoundException);
      await assert.rejects(service.deleteDraft(eventId,alice,sentId),NotFoundException);
      await assert.rejects(service.sendDraft(eventId,alice,sentId),NotFoundException);
      assert.equal((await service.getThread(eventId,alice,draftThread.threadId)).messages[0]!.body,'Updated message body referencing CASE-0042.');

      // 4. Bob reads thread in inbox: restricted Police case link MUST be redacted (no title leak!)
      const bobInbox = await service.listThreads(eventId, bob, 'INBOX');
      assert.equal(bobInbox.items.length, 1);
      const bobThread = await service.getThread(eventId, bob, draftThread.threadId);
      assert.equal(bobThread.messages[0]!.links[0]!.accessible, false);
      assert.equal(bobThread.messages[0]!.links[0]!.label, 'Restricted record');
      assert.equal(bobThread.messages[0]!.links[0]!.href, null);

      // 5. Bob replies & archives -> strictly per-user! Teammate Bob2 MUST still see unread in INBOX!
      const replied = await service.replyToThread(eventId, bob, draftThread.threadId, {
        body: 'Acknowledged by Medical Beta.',
        linkedResourceIds: [],
      });
      assert.equal(replied.messages.length, 2);
      await service.setThreadArchived(eventId, bob, draftThread.threadId, true);
      const bobArchived = await service.listThreads(eventId, bob, 'ARCHIVED');
      assert.equal(bobArchived.items.length, 1);
      assert.equal(bobArchived.folderCounts.archived, 1);
      assert.equal(bobArchived.folderCounts.inbox, 0);

      // Teammate Bob2 was also in Medical Beta at send time: his delivery is UNREAD & INBOX!
      const bob2Inbox = await service.listThreads(eventId, bob2, 'INBOX');
      assert.equal(bob2Inbox.items.length, 1);
      assert.equal(bob2Inbox.items[0]!.unread, true);
      assert.equal(bob2Inbox.unreadCount, 1);
      assert.equal(bob2Inbox.folderCounts.archived, 0);
      // Opening marks Bob2's own delivery read without archiving it.
      await service.getThread(eventId, bob2, draftThread.threadId);
      const bob2InboxAfterRead = await service.listThreads(eventId, bob2, 'INBOX');
      assert.equal(bob2InboxAfterRead.unreadCount, 0);
      assert.equal(bob2InboxAfterRead.items[0]!.unread, false);

      // Historical unit audience immutability:
      // - Carol joins Medical Beta AFTER send -> MUST NOT see the earlier team message!
      // - Bob leaves Medical Beta AFTER send -> MUST RETAIN access to the already-delivered message!
      await tx.insert(membershipUnitAssignments).values({ membershipId: carolMemberId, unitId: unitBId });
      await tx
        .delete(membershipUnitAssignments)
        .where(
          and(
            eq(membershipUnitAssignments.membershipId, bobMemberId),
            eq(membershipUnitAssignments.unitId, unitBId),
          ),
        );
      await assert.rejects(service.getThread(eventId, carol, draftThread.threadId), ForbiddenException);
      assert.equal((await service.listThreads(eventId, carol, 'INBOX')).items.length, 0);
      const bobRetained = await service.getThread(eventId, bob, draftThread.threadId);
      assert.equal(bobRetained.messages.length, 2);
      // Restore Bob to unitB for subsequent outbound tests and remove Carol from unitB
      await tx
        .delete(membershipUnitAssignments)
        .where(
          and(
            eq(membershipUnitAssignments.membershipId, carolMemberId),
            eq(membershipUnitAssignments.unitId, unitBId),
          ),
        );
      await tx.insert(membershipUnitAssignments).values({ membershipId: bobMemberId, unitId: unitBId });

      // True DB-scoped pagination & accurate folderCounts
      const extra1 = await service.createMessage(eventId, alice, {
        subject: 'Pagination Alpha',
        body: 'First paginated thread',
        recipients: [{ type: 'USER', id: carolId }],
        linkedResourceIds: [],
        saveAsDraft: false,
      });
      const extra2 = await service.createMessage(eventId, alice, {
        subject: 'Pagination Beta',
        body: 'Second paginated thread',
        recipients: [{ type: 'USER', id: carolId }],
        linkedResourceIds: [],
        saveAsDraft: false,
      });
      const extra3 = await service.createMessage(eventId, alice, {
        subject: 'Pagination Gamma',
        body: 'Third paginated thread',
        recipients: [{ type: 'USER', id: carolId }],
        linkedResourceIds: [],
        saveAsDraft: false,
      });
      assert.ok(extra1.threadId && extra2.threadId && extra3.threadId);
      const carolPage1 = await service.listThreads(eventId, carol, 'INBOX', '', 1, 2);
      assert.equal(carolPage1.items.length, 2);
      assert.equal(carolPage1.total, 3);
      assert.equal(carolPage1.hasMore, true);
      assert.equal(carolPage1.unreadCount, 3);
      assert.equal(carolPage1.folderCounts.inbox, 3);
      const carolPage2 = await service.listThreads(eventId, carol, 'INBOX', '', 2, 2);
      assert.equal(carolPage2.items.length, 1);
      assert.equal(carolPage2.total, 3);
      assert.equal(carolPage2.hasMore, false);
      const carolFiltered = await service.listThreads(eventId, carol, 'INBOX', 'Beta', 1, 10);
      assert.equal(carolFiltered.items.length, 1);
      assert.equal(carolFiltered.items[0]!.subject, 'Pagination Beta');

      // Same thread, distinct audience: neither recipient may see messages
      // addressed exclusively to the other, including subject and link metadata.
      const privateId=generateId();
      await tx.insert(internalMessages).values({
        id:privateId,threadId:draftThread.threadId,eventId,senderUserId:aliceId,
        status:'SENT',subject:'Restricted EXCON follow-up',body:'EXCON-only message body',
        sentAt:new Date(),
      });
      await tx.insert(internalMessageRecipients).values({
        id:generateId(),messageId:privateId,eventId,recipientType:'USER',recipientId:exconId,folder:'INBOX',
      });
      const bobAfter=await service.getThread(eventId,bob,draftThread.threadId);
      assert.equal(bobAfter.messages.length,2);
      assert.ok(!JSON.stringify(bobAfter).includes('EXCON-only'));
      assert.ok(!JSON.stringify(bobAfter).includes('Restricted EXCON follow-up'));
      const exconOnly=await service.getThread(eventId,excon,draftThread.threadId);
      assert.deepEqual(exconOnly.messages.map(m=>m.id),[privateId]);
      assert.equal(exconOnly.subject,'Restricted EXCON follow-up');
      assert.ok(!JSON.stringify(exconOnly).includes('CASE-0042'));
      assert.equal((await service.getThread(eventId,alice,draftThread.threadId)).messages.length,3);

      // Recipient membership may change after a draft has been saved.
      const revoked=await service.createMessage(eventId,alice,{
        subject:'Recipient revoked before send',body:'Must remain a draft',
        recipients:[{type:'USER',id:bobId}],linkedResourceIds:[],saveAsDraft:true,
      });
      const revokedId=revoked.messages[0]!.id;
      await tx.update(eventMemberships).set({status:'INACTIVE'}).where(eq(eventMemberships.id,bobMemberId));
      await assert.rejects(service.sendDraft(eventId,alice,revokedId),BadRequestException);
      const [stillDraft]=await tx.select({status:internalMessages.status}).from(internalMessages).where(eq(internalMessages.id,revokedId));
      assert.equal(stillDraft?.status,'DRAFT');
      await tx.update(eventMemberships).set({status:'ACTIVE'}).where(eq(eventMemberships.id,bobMemberId));
      await service.deleteDraft(eventId,alice,revokedId);

      // 6. Authorized Outbound Email: ordinary participant denied (403)
      await assert.rejects(
        service.sendOutboundEmail(eventId, alice, {
          recipientType: 'USER',
          recipientId: bobId,
          subjectSummary: 'Unauthorized send',
          noticeText: 'Ordinary participant must never trigger SMTP.',
          confirmNoConfidentialData: true,
        }),
        ForbiddenException,
      );

      // Linking outbound mail must not bypass message-level access or event scope.
      const foreignThread = await service.createMessage(otherEventId, outsider, {
        subject: 'Foreign operation message', body: 'Outside the operation.',
        recipients: [{type: 'USER', id: outsiderId}], linkedResourceIds: [], saveAsDraft: false,
      });
      const unsentLink = await service.createMessage(eventId, excon, {
        subject: 'Unsent outbound link', body: 'A draft is not eligible.',
        recipients: [{type: 'USER', id: bobId}], linkedResourceIds: [], saveAsDraft: true,
      });
      const dispatchBeforeInvalid = await tx.select({id: outboundEmailDispatches.id}).from(outboundEmailDispatches)
        .where(eq(outboundEmailDispatches.eventId, eventId));
      const smtpBeforeInvalid = sentEmails.length;
      const linkInput = {
        recipientType: 'UNIT' as const, recipientId: unitBId,
        subjectSummary: 'Operational briefing ready',
        noticeText: 'Please check your CYRIS inbox for the latest operational schedule.',
        confirmNoConfidentialData: true as const,
      };
      for (const linkedMessageId of [sentId, foreignThread.messages[0]!.id, unsentLink.messages[0]!.id, generateId()]) {
        await assert.rejects(service.sendOutboundEmail(eventId, excon, {...linkInput, linkedMessageId}), ForbiddenException);
      }
      assert.equal(sentEmails.length, smtpBeforeInvalid);
      assert.equal((await tx.select({id: outboundEmailDispatches.id}).from(outboundEmailDispatches)
        .where(eq(outboundEmailDispatches.eventId, eventId))).length, dispatchBeforeInvalid.length);
      await service.deleteDraft(eventId, excon, unsentLink.messages[0]!.id);

      // Authorized EXCON operator sends -> ACCEPTED + audited
      nextOutcome = 'accepted';
      const accepted = await service.sendOutboundEmail(eventId, excon, {
        recipientType: 'UNIT',
        recipientId: unitBId,
        linkedMessageId: privateId,
        subjectSummary: 'Operational briefing ready',
        noticeText: 'Please check your CYRIS inbox for the latest operational schedule.',
        confirmNoConfidentialData: true,
      });
      assert.equal(accepted.status, 'ACCEPTED');
      assert.equal(accepted.attemptCount, 1);
      assert.equal(accepted.canRetry, false);
      assert.equal(sentEmails.length, 1);
      assert.match(sentEmails[0]!.text, /Confidential operational records are never included/);

      // A fresh historical per-user delivery can be linked without marking it read.
      const snapshotLink = await service.createMessage(eventId, alice, {
        subject: 'Outbound snapshot link', body: 'Direct delivery to authorized operator.',
        recipients: [{type: 'USER', id: exconId}], linkedResourceIds: [], saveAsDraft: false,
      });
      const snapshotLinkId = snapshotLink.messages[0]!.id;
      const [beforeLinkDelivery] = await tx.select().from(internalMessageUserDeliveries)
        .where(and(eq(internalMessageUserDeliveries.messageId, snapshotLinkId), eq(internalMessageUserDeliveries.userId, exconId)));
      assert.ok(beforeLinkDelivery);
      assert.equal(beforeLinkDelivery.readAt, null);

      // Failed dispatch -> safe retry succeeds!
      nextOutcome = 'failed';
      const failed = await service.sendOutboundEmail(eventId, excon, {
        recipientType: 'USER',
        recipientId: aliceId,
        linkedMessageId: snapshotLinkId,
        subjectSummary: 'Retry test notice',
        noticeText: 'Initial attempt fails cleanly and supports bounded retry.',
        confirmNoConfidentialData: true,
      });
      assert.equal(failed.status, 'FAILED');
      assert.equal(failed.canRetry, true);
      const [afterLinkDelivery] = await tx.select().from(internalMessageUserDeliveries)
        .where(eq(internalMessageUserDeliveries.id, beforeLinkDelivery.id));
      assert.equal(afterLinkDelivery?.readAt, null);

      // Historical ledger rows created before scope validation may refer to a private message.
      // Revalidate at retry and never change attempt/status or contact the relay on denial.
      const smtpBeforeInvalidRetry = sentEmails.length;
      await tx.update(outboundEmailDispatches).set({messageId: sentId})
        .where(eq(outboundEmailDispatches.id, failed.id));
      await assert.rejects(service.retryOutboundEmail(eventId, excon, failed.id), ForbiddenException);
      const [deniedRetry] = await tx.select().from(outboundEmailDispatches)
        .where(eq(outboundEmailDispatches.id, failed.id));
      assert.equal(deniedRetry?.status, 'FAILED');
      assert.equal(deniedRetry?.attemptCount, 1);
      assert.equal(sentEmails.length, smtpBeforeInvalidRetry);
      await tx.update(outboundEmailDispatches).set({messageId: snapshotLinkId})
        .where(eq(outboundEmailDispatches.id, failed.id));

      // A retry must not silently target a mailbox changed since the failed attempt.
      const sentBeforeChangedAddress=sentEmails.length;
      await tx.update(users).set({email:'changed-'+aliceId+'@example.invalid'}).where(eq(users.id,aliceId));
      await assert.rejects(service.retryOutboundEmail(eventId,excon,failed.id),ConflictException);
      assert.equal(sentEmails.length,sentBeforeChangedAddress);
      await tx.update(users).set({email:`${aliceId}@example.invalid`}).where(eq(users.id,aliceId));

      nextOutcome = 'accepted';
      const retried = await service.retryOutboundEmail(eventId, excon, failed.id);
      assert.equal(retried.status, 'ACCEPTED');
      assert.equal(retried.attemptCount, 2);
      assert.equal(retried.canRetry, false);

      // Ambiguous UNKNOWN outcome -> retry strictly rejected (409 Conflict), operator reconciliation succeeds!
      nextOutcome = 'unknown';
      const unknown = await service.sendOutboundEmail(eventId, excon, {
        recipientType: 'USER',
        recipientId: bobId,
        subjectSummary: 'Ambiguous relay drop',
        noticeText: 'Testing safe duplicate prevention on ambiguous SMTP drops.',
        idempotencyKey: 'idem-unknown-test-001',
        confirmNoConfidentialData: true,
      });
      assert.equal(unknown.status, 'UNKNOWN');
      assert.equal(unknown.canRetry, false);
      assert.equal(unknown.canReconcile, true);
      await assert.rejects(service.retryOutboundEmail(eventId, excon, unknown.id), ConflictException);

      // Replaying the same idempotencyKey with identical payload returns the exact same dispatch without resending!
      const sentBeforeIdem = sentEmails.length;
      const replayed = await service.sendOutboundEmail(eventId, excon, {
        recipientType: 'USER',
        recipientId: bobId,
        subjectSummary: 'Ambiguous relay drop',
        noticeText: 'Testing safe duplicate prevention on ambiguous SMTP drops.',
        idempotencyKey: 'idem-unknown-test-001',
        confirmNoConfidentialData: true,
      });
      assert.equal(replayed.id, unknown.id);
      assert.equal(sentEmails.length, sentBeforeIdem);

      // Reusing the same idempotencyKey with a DIFFERENT payload is rejected (409 Conflict)!
      await assert.rejects(
        service.sendOutboundEmail(eventId, excon, {
          recipientType: 'USER',
          recipientId: bobId,
          subjectSummary: 'Modified subject with reused key',
          noticeText: 'Testing safe duplicate prevention on ambiguous SMTP drops.',
          idempotencyKey: 'idem-unknown-test-001',
          confirmNoConfidentialData: true,
        }),
        ConflictException,
      );

      // Operator reconciles UNKNOWN dispatch; ACCEPTED or double-reconciliation rejected!
      await assert.rejects(
        service.reconcileOutboundEmail(eventId, excon, accepted.id, {
          resolution: 'DISMISSED',
          note: 'Cannot reconcile an already accepted delivery',
        }),
        ConflictException,
      );
      // A failed mandatory reconciliation audit must roll back the claim.
      const originalAudit = audit.record.bind(audit);
      audit.record = async (params) => {
        if (params.action === 'communication.outbound_email.reconciled') {
          throw new Error('Reconciliation audit rollback');
        }
        return originalAudit(params);
      };
      try {
        await assert.rejects(service.reconcileOutboundEmail(eventId, excon, unknown.id, {
          resolution: 'DISMISSED',
          note: 'Testing rollback on failure of the reconciliation audit.',
        }), /Reconciliation audit rollback/);
      } finally {
        audit.record = originalAudit;
      }
      const [afterFailedReconcile] = await tx.select().from(outboundEmailDispatches)
        .where(eq(outboundEmailDispatches.id, unknown.id));
      assert.equal(afterFailedReconcile?.status, 'UNKNOWN');
      assert.equal(afterFailedReconcile?.reconciledAt, null);
      assert.equal(afterFailedReconcile?.reconciliationResolution, null);
      assert.equal(afterFailedReconcile?.reconciliationNote, null);

      const reconciled = await service.reconcileOutboundEmail(eventId, excon, unknown.id, {
        resolution: 'CONFIRMED_NOT_DELIVERED',
        note: 'Verified with SMTP relay log: connection dropped before DATA acceptance.',
      });
      assert.equal(reconciled.reconciliationResolution, 'CONFIRMED_NOT_DELIVERED');
      assert.equal(reconciled.canReconcile, false);
      assert.equal(reconciled.reconciledByName, 'EXCON Lead');
      await assert.rejects(
        service.reconcileOutboundEmail(eventId, excon, unknown.id, {
          resolution: 'DISMISSED',
          note: 'Duplicate reconciliation attempt must be rejected.',
        }),
        ConflictException,
      );

      // Backup restore quarantine SQL (matching deploy/cyrisctl RESTORE_EMAIL_QUARANTINE):
      // FAILED and QUEUED dispatches become QUARANTINED; ACCEPTED remains untouched.
      nextOutcome = 'failed';
      const failedBeforeRestore = await service.sendOutboundEmail(eventId, excon, {
        recipientType: 'USER',
        recipientId: bobId,
        subjectSummary: 'Pre-restore failed dispatch',
        noticeText: 'Must be quarantined on backup restore so it cannot replay.',
        confirmNoConfidentialData: true,
      });
      assert.equal(failedBeforeRestore.status, 'FAILED');
      await tx.execute(sql`
        UPDATE public.outbound_email_dispatches
        SET status='QUARANTINED', last_error='restored_snapshot', quarantined_at=NOW(), quarantine_reason='restored_snapshot', updated_at=NOW()
        WHERE event_id=${eventId}::uuid AND status IN ('QUEUED','FAILED')
      `);
      const afterRestoreList = await service.listOutboundDispatches(eventId, excon);
      const quarantinedRow = afterRestoreList.find((d) => d.id === failedBeforeRestore.id)!;
      const acceptedRow = afterRestoreList.find((d) => d.id === accepted.id)!;
      assert.equal(quarantinedRow.status, 'QUARANTINED');
      assert.equal(quarantinedRow.quarantineReason, 'restored_snapshot');
      assert.equal(quarantinedRow.canRetry, false);
      assert.equal(quarantinedRow.canReconcile, true);
      assert.equal(acceptedRow.status, 'ACCEPTED');
      await assert.rejects(service.retryOutboundEmail(eventId, excon, quarantinedRow.id), ConflictException);
      const reconciledQuarantined = await service.reconcileOutboundEmail(eventId, excon, quarantinedRow.id, {
        resolution: 'DISMISSED',
        note: 'Verified post-restore quarantine; no resend required.',
      });
      assert.equal(reconciledQuarantined.reconciliationResolution, 'DISMISSED');

      // Verify immutable audit log recorded dispatch, retry, and reconciliation
      const audits = await tx
        .select({ action: auditEvents.action })
        .from(auditEvents)
        .where(eq(auditEvents.eventId, eventId));
      assert.ok(audits.some((a) => a.action === 'communication.outbound_email.dispatched'));
      assert.ok(audits.some((a) => a.action === 'communication.outbound_email.retried'));
      assert.ok(audits.some((a) => a.action === 'communication.outbound_email.reconciled'));

      // 7. Verify relational retention inspection accepts all 6 communications tables cleanly!
      const retention = await inspectRelationalRetention(tx as any, eventId);
      assert.deepEqual(retention.unknownTables, []);
      assert.deepEqual(retention.conflicts, []);
      assert.ok(retention.tables.some((t) => t.table === 'internal_threads' && t.count >= 1));
      assert.ok(retention.tables.some((t) => t.table === 'internal_message_user_deliveries' && t.count >= 1));
      assert.ok(retention.tables.some((t) => t.table === 'outbound_email_dispatches' && t.count >= 4));

      throw rollback;
        }),
        rollback,
      );
    } finally {
      await closeDatabaseConnection();
    }
  },
);

skipWithoutVerifiedDatabase(
  'Phase 3.1 Communications real multi-connection PostgreSQL concurrency races: drafts, retry CAS, and outbound idempotency',
  async () => {
    const db = getDbClient({ url: requireVerifiedIsolatedDatabase()!, max: 10 });
    const eventId = generateId();
    const aliceId = generateId();
    const bobId = generateId();
    const exconId = generateId();
    const adminId = generateId();
    const aliceMemberId = generateId();
    const bobMemberId = generateId();
    const exconMemberId = generateId();
    const adminMemberId = generateId();
    const exconRoleId = generateId();
    const adminRoleId = generateId();

    const alice = { id: aliceId, status: 'ACTIVE', email: `${aliceId}@example.invalid`, displayName: 'Race Alice' } as any;
    const excon = { id: exconId, status: 'ACTIVE', email: `${exconId}@example.invalid`, displayName: 'Race EXCON' } as any;
    const platformAdmin = { id: adminId, status: 'ACTIVE', email: `${adminId}@example.invalid`, displayName: 'Race Platform Admin' } as any;

    let nextOutcome: 'accepted' | 'failed' = 'failed';
    let smtpCalls = 0;
    const fakeMail = {
      summary: () => ({ mode: 'capture', notificationsEnabled: true, testRecipientConfigured: true }),
      sendAuthorizedCommunication: async () => {
        smtpCalls++;
        await new Promise((r) => setTimeout(r, 25));
        return nextOutcome === 'accepted'
          ? { outcome: 'accepted' as const }
          : { outcome: 'failed' as const, reason: 'rejected' };
      },
    };
    const fakeConfig = {
      values: {
        PUBLIC_WEB_URL: 'http://127.0.0.1:3000',
        SMTP_MODE: 'capture',
        SMTP_TEST_RECIPIENT: 'capture@example.invalid',
      },
    };

    try {
      await db.insert(users).values([
        { id: aliceId, email: `${aliceId}@example.invalid`, displayName: 'Race Alice', status: 'ACTIVE' },
        { id: bobId, email: `${bobId}@example.invalid`, displayName: 'Race Bob', status: 'ACTIVE' },
        { id: exconId, email: `${exconId}@example.invalid`, displayName: 'Race EXCON', status: 'ACTIVE' },
        { id: adminId, email: `${adminId}@example.invalid`, displayName: 'Race Platform Admin', status: 'ACTIVE' },
      ]);
      await db.insert(events).values({ id: eventId, slug: eventId, name: 'Comms Concurrency Op', status: 'ACTIVE' });
      await db.insert(eventMemberships).values([
        { id: aliceMemberId, eventId, userId: aliceId, status: 'ACTIVE' },
        { id: bobMemberId, eventId, userId: bobId, status: 'ACTIVE' },
        { id: exconMemberId, eventId, userId: exconId, status: 'ACTIVE' },
        { id: adminMemberId, eventId, userId: adminId, status: 'ACTIVE' },
      ]);
      await db.insert(roles).values([
        { id: exconRoleId, eventId, name: 'Race EXCON', slug: 'race-excon' },
        { id: adminRoleId, eventId: null, name: 'Race Platform Admin', slug: `race-admin-${adminRoleId.slice(0, 8)}` },
      ]);
      await db.insert(rolePermissions).values([
        { roleId: exconRoleId, permissionKey: Permissions.COMMUNICATION_EMAIL_SEND, scope: 'EVENT' },
        { roleId: adminRoleId, permissionKey: Permissions.PLATFORM_MANAGE, scope: 'PLATFORM' },
      ]);
      await db.insert(roleAssignments).values([
        { roleId: exconRoleId, membershipId: exconMemberId },
        { roleId: adminRoleId, userId: adminId },
      ]);

      const provider = { client: db } as any;
      const auth = new AuthorizationService(provider);
      const audit = new AuditService(provider);
      const access = new ResourceAccessService(provider, auth);
      const service = new CommunicationsService(provider, auth, audit, access, fakeMail as any, fakeConfig as any);

      // 1. Concurrent sendDraft x2 on the same draft -> strictly 1 winner, 1 ConflictException!
      const draft1 = await service.createMessage(eventId, alice, {
        subject: 'Race send draft',
        body: 'Must be sent strictly once.',
        recipients: [{ type: 'USER', id: bobId }],
        linkedResourceIds: [],
        saveAsDraft: true,
      });
      const draft1Id = draft1.messages[0]!.id;
      const sendRace = await Promise.allSettled([
        service.sendDraft(eventId, alice, draft1Id),
        service.sendDraft(eventId, alice, draft1Id),
      ]);
      const sendWins = sendRace.filter((r) => r.status === 'fulfilled');
      const sendFails = sendRace.filter((r) => r.status === 'rejected');
      assert.equal(sendWins.length, 1);
      assert.equal(sendFails.length, 1);
      assert.ok(
        (sendFails[0] as PromiseRejectedResult).reason instanceof ConflictException ||
          (sendFails[0] as PromiseRejectedResult).reason instanceof NotFoundException,
      );
      const sentAudits = await db
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(and(eq(auditEvents.eventId, eventId), eq(auditEvents.resourceId, draft1Id), eq(auditEvents.action, 'communication.message.sent')));
      assert.equal(sentAudits.length, 1);

      // 2. Concurrent updateDraft vs deleteDraft -> strictly 1 winner!
      const draft2 = await service.createMessage(eventId, alice, {
        subject: 'Race edit vs delete',
        body: 'Original body',
        recipients: [{ type: 'USER', id: bobId }],
        linkedResourceIds: [],
        saveAsDraft: true,
      });
      const draft2Id = draft2.messages[0]!.id;
      const editDeleteRace = await Promise.allSettled([
        service.updateDraft(eventId, alice, draft2Id, { body: 'Edited concurrently' }),
        service.deleteDraft(eventId, alice, draft2Id),
      ]);
      const edWins = editDeleteRace.filter((r) => r.status === 'fulfilled');
      const edFails = editDeleteRace.filter((r) => r.status === 'rejected');
      assert.equal(edWins.length, 1);
      assert.equal(edFails.length, 1);

      // 3. Concurrent retryOutboundEmail x3 -> strictly 1 CAS claim wins and triggers 1 SMTP call!
      nextOutcome = 'failed';
      const failedDispatch = await service.sendOutboundEmail(eventId, excon, {
        recipientType: 'USER',
        recipientId: bobId,
        subjectSummary: 'Concurrent retry test',
        noticeText: 'Only one concurrent retry may claim and send.',
        confirmNoConfidentialData: true,
      });
      assert.equal(failedDispatch.status, 'FAILED');
      const smtpBeforeRetryRace = smtpCalls;
      nextOutcome = 'accepted';
      const retryRace = await Promise.allSettled([
        service.retryOutboundEmail(eventId, excon, failedDispatch.id),
        service.retryOutboundEmail(eventId, excon, failedDispatch.id),
        service.retryOutboundEmail(eventId, excon, failedDispatch.id),
      ]);
      const retryWins = retryRace.filter((r) => r.status === 'fulfilled');
      const retryFails = retryRace.filter((r) => r.status === 'rejected');
      assert.equal(retryWins.length, 1);
      assert.equal(retryFails.length, 2);
      assert.equal(smtpCalls, smtpBeforeRetryRace + 1);

      // 4. Concurrent sendOutboundEmail x3 with identical idempotencyKey -> strictly 1 SMTP call!
      const smtpBeforeIdemRace = smtpCalls;
      const idemKey = `race-idem-${generateId()}`;
      const idemRace = await Promise.all([
        service.sendOutboundEmail(eventId, excon, {
          recipientType: 'USER',
          recipientId: bobId,
          subjectSummary: 'Idempotent race notice',
          noticeText: 'Concurrent submissions with same key must deduplicate.',
          idempotencyKey: idemKey,
          confirmNoConfidentialData: true,
        }),
        service.sendOutboundEmail(eventId, excon, {
          recipientType: 'USER',
          recipientId: bobId,
          subjectSummary: 'Idempotent race notice',
          noticeText: 'Concurrent submissions with same key must deduplicate.',
          idempotencyKey: idemKey,
          confirmNoConfidentialData: true,
        }),
        service.sendOutboundEmail(eventId, excon, {
          recipientType: 'USER',
          recipientId: bobId,
          subjectSummary: 'Idempotent race notice',
          noticeText: 'Concurrent submissions with same key must deduplicate.',
          idempotencyKey: idemKey,
          confirmNoConfidentialData: true,
        }),
      ]);
      assert.equal(new Set(idemRace.map((r) => r.id)).size, 1);
      assert.equal(smtpCalls, smtpBeforeIdemRace + 1);

      // Verify per-user deliveries table was populated for the sent draft with verified provenance
      const deliveries = await db
        .select()
        .from(internalMessageUserDeliveries)
        .where(eq(internalMessageUserDeliveries.messageId, draft1Id));
      assert.equal(deliveries.length, 1);
      assert.equal(deliveries[0]!.userId, bobId);
      assert.equal(deliveries[0]!.deliveryProvenance, 'SEND_TIME_SNAPSHOT');

      // Expiration during the mandatory start audit must not begin SMTP.
      // The persisted dispatch is deliberately expired before the first send,
      // without waiting for any heartbeat or relying on timer ordering.
      const auditBeforeExpiredStart = audit.record.bind(audit);
      const smtpBeforeExpiredStart = smtpCalls;
      audit.record = async (params) => {
        const result = await auditBeforeExpiredStart(params);
        if (params.action === 'communication.outbound_email.started' && params.resourceId) {
          await db.update(outboundEmailDispatches)
            .set({attemptLeaseExpiresAt: new Date(Date.now() - 60_000)})
            .where(eq(outboundEmailDispatches.id, params.resourceId));
        }
        return result;
      };
      try {
        const expiredBeforeTransport = await service.sendOutboundEmail(eventId, excon, {
          recipientType: 'USER',
          recipientId: bobId,
          subjectSummary: 'Expired before first transport',
          noticeText: 'An expired lease must never start SMTP.',
          confirmNoConfidentialData: true,
        });
        assert.equal(expiredBeforeTransport.status, 'UNKNOWN');
        assert.equal(expiredBeforeTransport.canRetry, false);
        assert.equal(smtpCalls, smtpBeforeExpiredStart);
      } finally {
        audit.record = auditBeforeExpiredStart;
      }

      // 5. Active SENDING vs Interrupted QUEUED quiescence (two independent service replicas!)
      let releaseSlowSmtp!: () => void;
      let slowSmtpStarted!: () => void;
      const slowStartedPromise = new Promise<void>((resolve) => {
        slowSmtpStarted = resolve;
      });
      const slowBlockingMail = {
        summary: () => ({ mode: 'capture', notificationsEnabled: true, testRecipientConfigured: true }),
        sendAuthorizedCommunication: async () => {
          slowSmtpStarted();
          await new Promise<void>((resolve) => {
            releaseSlowSmtp = resolve;
          });
          return { outcome: 'accepted' as const };
        },
      };
      const replicaA = new CommunicationsService(
        provider,
        auth,
        audit,
        access,
        slowBlockingMail as any,
        fakeConfig as any,
      );
      const replicaB = new CommunicationsService(
        provider,
        auth,
        audit,
        access,
        fakeMail as any,
        fakeConfig as any,
      );

      const inFlightPromise = replicaA.sendOutboundEmail(eventId, excon, {
        recipientType: 'USER',
        recipientId: bobId,
        subjectSummary: 'In-flight active lease notice',
        noticeText: 'Must not be reconciled while live SMTP attempt is active.',
        confirmNoConfidentialData: true,
      });
      await slowStartedPromise;

      // Both replica A and independent replica B MUST see deliveryState=SENDING and canReconcile=false
      const listFromReplicaB = await replicaB.listOutboundDispatches(eventId, excon);
      const activeRow = listFromReplicaB.find((d) => d.subjectSummary === 'In-flight active lease notice');
      assert.ok(activeRow, 'Expected in-flight QUEUED row to be durably persisted before SMTP completes');
      assert.equal(activeRow!.status, 'QUEUED');
      assert.equal(activeRow!.deliveryState, 'SENDING');
      assert.equal(activeRow!.canReconcile, false);
      assert.ok(activeRow!.attemptLeaseExpiresAt !== null);

      // Reconcile from BOTH replica A and replica B MUST be rejected (409 Conflict)
      await assert.rejects(
        replicaA.reconcileOutboundEmail(eventId, excon, activeRow!.id, {
          resolution: 'DISMISSED',
          note: 'Premature reconciliation from owning replica must fail.',
        }),
        ConflictException,
      );
      await assert.rejects(
        replicaB.reconcileOutboundEmail(eventId, excon, activeRow!.id, {
          resolution: 'DISMISSED',
          note: 'Premature reconciliation from peer replica must fail.',
        }),
        ConflictException,
      );

      // Release live SMTP -> completes cleanly to ACCEPTED with cleared lease!
      releaseSlowSmtp();
      const finishedInFlight = await inFlightPromise;
      assert.equal(finishedInFlight.status, 'ACCEPTED');
      assert.equal(finishedInFlight.deliveryState, 'ACCEPTED');
      assert.equal(finishedInFlight.attemptLeaseExpiresAt, null);

      // 6. Crashed / expired-lease token-owned QUEUED row:
      //    lease expiry alone NEVER allows direct reconciliation; explicit Platform Admin
      //    dead-owner confirmation transitions conservatively to UNKNOWN (never retryable),
      //    after which ordinary reconciliation succeeds and fences late zombie completion.
      const crashedDispatchId = generateId();
      const crashedToken = generateId();
      await db.insert(outboundEmailDispatches).values({
        id: crashedDispatchId,
        eventId,
        senderUserId: exconId,
        recipientUserId: bobId,
        recipientLabel: 'Race Bob',
        recipientHash: 'c'.repeat(64),
        subjectSummary: 'Crashed process queued dispatch',
        noticeText: 'Simulated crashed worker with expired lease.',
        status: 'QUEUED',
        attemptCount: 1,
        attemptOwnerId: 'api-dead-instance',
        attemptToken: crashedToken,
        attemptLeaseExpiresAt: new Date(Date.now() - 15_000),
        lastAttemptAt: new Date(Date.now() - 45_000),
      });
      const crashedViewExcon = (await replicaB.listOutboundDispatches(eventId, excon)).find(
        (d) => d.id === crashedDispatchId,
      )!;
      assert.equal(crashedViewExcon.status, 'QUEUED');
      assert.equal(crashedViewExcon.deliveryState, 'INTERRUPTED');
      assert.equal(crashedViewExcon.canReconcile, false);
      assert.equal(crashedViewExcon.canRecoverDeadOwner, false);

      // Direct reconciliation MUST be rejected despite expired lease
      await assert.rejects(
        replicaB.reconcileOutboundEmail(eventId, excon, crashedDispatchId, {
          resolution: 'CONFIRMED_NOT_DELIVERED',
          note: 'Premature reconciliation based solely on lease expiry must fail.',
        }),
        ConflictException,
      );

      // Non-admin event communications operator cannot declare process death (403 Forbidden)
      await assert.rejects(
        replicaB.recoverInterruptedOutboundEmail(eventId, excon, crashedDispatchId, {
          confirmedOwnerId: 'api-dead-instance',
          confirmProcessTerminated: true,
          note: 'Non-admin operator attempting dead-owner recovery.',
        }),
        ForbiddenException,
      );

      // Platform admin sees canRecoverDeadOwner=true, wrong owner ID rejected (409)
      const crashedViewAdmin = (await replicaB.listOutboundDispatches(eventId, platformAdmin)).find(
        (d) => d.id === crashedDispatchId,
      )!;
      assert.equal(crashedViewAdmin.canRecoverDeadOwner, true);
      assert.equal(crashedViewAdmin.attemptOwnerId, 'api-dead-instance');
      await assert.rejects(
        replicaB.recoverInterruptedOutboundEmail(eventId, platformAdmin, crashedDispatchId, {
          confirmedOwnerId: 'api-wrong-instance',
          confirmProcessTerminated: true,
          note: 'Wrong owner ID must be rejected.',
        }),
        ConflictException,
      );

      // Platform admin explicitly confirms exact terminated owner -> transitions conservatively to UNKNOWN
      const recoveredDead = await replicaB.recoverInterruptedOutboundEmail(eventId, platformAdmin, crashedDispatchId, {
        confirmedOwnerId: 'api-dead-instance',
        confirmProcessTerminated: true,
        note: 'Verified container api-dead-instance exited in host docker ps before recovery.',
      });
      assert.equal(recoveredDead.status, 'UNKNOWN');
      assert.equal(recoveredDead.deliveryState, 'UNKNOWN');
      assert.equal(recoveredDead.canRetry, false);
      assert.equal(recoveredDead.canReconcile, true);
      assert.equal(recoveredDead.canRecoverDeadOwner, false);
      assert.equal(recoveredDead.lastError, 'owner_process_confirmed_dead');
      const deadOwnerAudits = await db
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.eventId, eventId),
            eq(auditEvents.resourceId, crashedDispatchId),
            eq(auditEvents.action, 'communication.outbound_email.dead_owner_recovered'),
          ),
        );
      assert.equal(deadOwnerAudits.length, 1);

      // Ordinary operator reconciliation now succeeds on the settled UNKNOWN row
      const reconciledCrashed = await replicaB.reconcileOutboundEmail(eventId, excon, crashedDispatchId, {
        resolution: 'CONFIRMED_NOT_DELIVERED',
        note: 'Verified relay received no DATA after confirmed worker crash.',
      });
      assert.equal(reconciledCrashed.reconciliationResolution, 'CONFIRMED_NOT_DELIVERED');
      assert.equal(reconciledCrashed.canReconcile, false);

      // Simulate a zombie late completion carrying the old crashedToken -> MUST match 0 rows!
      const zombieUpdated = await db
        .update(outboundEmailDispatches)
        .set({ status: 'ACCEPTED', attemptLeaseExpiresAt: null })
        .where(
          and(
            eq(outboundEmailDispatches.id, crashedDispatchId),
            eq(outboundEmailDispatches.status, 'QUEUED'),
            eq(outboundEmailDispatches.attemptCount, 1),
            eq(outboundEmailDispatches.attemptToken, crashedToken),
            sql`${outboundEmailDispatches.reconciledAt} IS NULL`,
          ),
        )
        .returning({ id: outboundEmailDispatches.id });
      assert.equal(zombieUpdated.length, 0);

      // 6b. Legitimate legacy tokenless QUEUED row (attemptToken=null) remains directly reconcilable!
      const legacyQueuedId = generateId();
      await db.insert(outboundEmailDispatches).values({
        id: legacyQueuedId,
        eventId,
        senderUserId: exconId,
        recipientUserId: bobId,
        recipientLabel: 'Race Bob',
        recipientHash: 'd'.repeat(64),
        subjectSummary: 'Legacy tokenless queued dispatch',
        noticeText: 'Pre-0053 queued row with no attempt token must remain directly reconcilable.',
        status: 'QUEUED',
        attemptCount: 1,
        attemptOwnerId: null,
        attemptToken: null,
        attemptLeaseExpiresAt: null,
        lastAttemptAt: new Date(Date.now() - 60_000),
      });
      const legacyQueuedView = (await replicaB.listOutboundDispatches(eventId, excon)).find(
        (d) => d.id === legacyQueuedId,
      )!;
      assert.equal(legacyQueuedView.canReconcile, true);
      const reconciledLegacyQueued = await replicaB.reconcileOutboundEmail(eventId, excon, legacyQueuedId, {
        resolution: 'DISMISSED',
        note: 'Reconciled pre-0053 tokenless queued dispatch.',
      });
      assert.equal(reconciledLegacyQueued.reconciliationResolution, 'DISMISSED');
      assert.equal(reconciledLegacyQueued.canReconcile, false);

      // 7. Graceful shutdown with a REAL loopback SMTP server hanging after DATA:
      //    proves onApplicationShutdown() actually aborts & closes the live SMTP TCP socket,
      //    refuses new sends, and transitions conservatively to UNKNOWN (never retryable FAILED).
      let smtpServerDataReached!: () => void;
      const smtpDataReachedPromise = new Promise<void>((resolve) => {
        smtpServerDataReached = resolve;
      });
      let smtpServerSocketClosed!: () => void;
      const smtpSocketClosedPromise = new Promise<void>((resolve) => {
        smtpServerSocketClosed = resolve;
      });
      const hangingSmtpServer = net.createServer((socket) => {
        socket.setEncoding('utf8');
        let buf = '';
        let inData = false;
        socket.write('220 cyris-test-smtp.invalid ESMTP\r\n');
        socket.on('close', () => smtpServerSocketClosed());
        socket.on('data', (chunk: string) => {
          buf += chunk;
          if (inData) {
            if (buf.includes('\r\n.\r\n')) {
              // Deliberately hang after DATA terminator without replying 250!
              smtpServerDataReached();
            }
            return;
          }
          let idx: number;
          while ((idx = buf.indexOf('\r\n')) !== -1) {
            const line = buf.slice(0, idx);
            buf = buf.slice(idx + 2);
            const upper = line.toUpperCase();
            if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
              socket.write('250-cyris-test-smtp.invalid\r\n250 OK\r\n');
            } else if (upper.startsWith('MAIL FROM') || upper.startsWith('RCPT TO')) {
              socket.write('250 OK\r\n');
            } else if (upper === 'DATA') {
              inData = true;
              socket.write('354 Start mail input\r\n');
              if (buf.includes('\r\n.\r\n')) {
                smtpServerDataReached();
              }
              break;
            } else if (upper === 'QUIT') {
              socket.write('221 Bye\r\n');
              socket.end();
            }
          }
        });
      });
      await new Promise<void>((resolve) => hangingSmtpServer.listen(0, '127.0.0.1', () => resolve()));
      const hangingPort = (hangingSmtpServer.address() as net.AddressInfo).port;
      try {
        const realMailConfig = {
          values: {
            PUBLIC_WEB_URL: 'https://cyris.local',
            SMTP_MODE: 'capture',
            SMTP_HOST: '127.0.0.1',
            SMTP_PORT: hangingPort,
            SMTP_FROM: 'cyris-test@example.invalid',
            SMTP_FROM_NAME: 'CYRIS Test',
            SMTP_NOTIFICATIONS_ENABLED: true,
            SMTP_TEST_RECIPIENT: 'capture@example.invalid',
          },
        };
        const realMailService = new MailService(realMailConfig as any);
        const realShutdownReplica = new CommunicationsService(
          provider,
          auth,
          audit,
          access,
          realMailService,
          realMailConfig as any,
          undefined,
          { outboundLeaseMs: 15_000, heartbeatIntervalMs: 5_000, shutdownDrainTimeoutMs: 3_000 },
        );
        const realShutdownFlight = realShutdownReplica.sendOutboundEmail(eventId, excon, {
          recipientType: 'USER',
          recipientId: bobId,
          subjectSummary: 'Graceful shutdown real socket abort notice',
          noticeText: 'Shutdown must close live SMTP socket and record conservative UNKNOWN.',
          confirmNoConfidentialData: true,
        });
        await smtpDataReachedPromise;

        // Graceful shutdown aborts the live Nodemailer transport, closes TCP, and drains cleanly
        await realShutdownReplica.onApplicationShutdown();
        await smtpSocketClosedPromise;
        const settledShutdown = await realShutdownFlight;
        assert.equal(settledShutdown.status, 'UNKNOWN');
        assert.equal(settledShutdown.deliveryState, 'UNKNOWN');
        assert.equal(settledShutdown.lastError, 'process_shutdown_delivery_uncertain');
        assert.equal(settledShutdown.canRetry, false);
        assert.equal(settledShutdown.canReconcile, true);
        assert.equal(settledShutdown.attemptLeaseExpiresAt, null);

        // Shutting-down replica refuses new outbound sends
        await assert.rejects(
          realShutdownReplica.sendOutboundEmail(eventId, excon, {
            recipientType: 'USER',
            recipientId: bobId,
            subjectSummary: 'Must reject during shutdown',
            noticeText: 'New outbound sends must be blocked once shutdown begins.',
            confirmNoConfidentialData: true,
          }),
          ServiceUnavailableException,
        );
        realMailService.onApplicationShutdown();
      } finally {
        await new Promise<void>((resolve) => hangingSmtpServer.close(() => resolve()));
      }

      // 8. Non-cooperative blocked transport during shutdown (ignores AbortSignal past drain timeout):
      //    proves onApplicationShutdown() NEVER expires the lease in PostgreSQL while transport is still live!
      let releaseUnresponsiveSmtp!: () => void;
      let unresponsiveStarted!: () => void;
      const unresponsiveStartedPromise = new Promise<void>((resolve) => {
        unresponsiveStarted = resolve;
      });
      const unresponsiveMail = {
        summary: () => ({ mode: 'capture', notificationsEnabled: true, testRecipientConfigured: true }),
        sendAuthorizedCommunication: async () => {
          unresponsiveStarted();
          await new Promise<void>((resolve) => {
            releaseUnresponsiveSmtp = resolve;
          });
          // Even if the blocked transport later returns 'failed' after shutdown abort,
          // conservative ambiguity handling must NEVER downgrade it to retryable FAILED!
          return { outcome: 'failed' as const, reason: 'connection' as const };
        },
      };
      const blockedShutdownReplica = new CommunicationsService(
        provider,
        auth,
        audit,
        access,
        unresponsiveMail as any,
        fakeConfig as any,
        undefined,
        { outboundLeaseMs: 20_000, heartbeatIntervalMs: 6_000, shutdownDrainTimeoutMs: 80 },
      );
      const blockedFlight = blockedShutdownReplica.sendOutboundEmail(eventId, excon, {
        recipientType: 'USER',
        recipientId: bobId,
        subjectSummary: 'Unquiesced blocked transport shutdown',
        noticeText: 'Lease must remain valid while transport has not settled.',
        confirmNoConfidentialData: true,
      });
      await unresponsiveStartedPromise;
      await blockedShutdownReplica.onApplicationShutdown();

      // Peer replica MUST still see SENDING and reject premature reconciliation (409)!
      const postBlockedShutdownRow = (await replicaB.listOutboundDispatches(eventId, excon)).find(
        (d) => d.subjectSummary === 'Unquiesced blocked transport shutdown',
      )!;
      assert.equal(postBlockedShutdownRow.status, 'QUEUED');
      assert.equal(postBlockedShutdownRow.deliveryState, 'SENDING');
      assert.equal(postBlockedShutdownRow.canReconcile, false);
      assert.ok(
        postBlockedShutdownRow.attemptLeaseExpiresAt !== null &&
          new Date(postBlockedShutdownRow.attemptLeaseExpiresAt).getTime() > Date.now(),
        'Shutdown must NOT expire lease in DB while SMTP transport remains unsettled',
      );
      await assert.rejects(
        replicaB.reconcileOutboundEmail(eventId, excon, postBlockedShutdownRow.id, {
          resolution: 'CONFIRMED_NOT_DELIVERED',
          note: 'Premature reconcile while blocked transport is still active must fail.',
        }),
        ConflictException,
      );

      // Late completion of that blocked transport after shutdown abort -> conservatively UNKNOWN (never FAILED!)
      releaseUnresponsiveSmtp();
      const lateBlockedResult = await blockedFlight;
      assert.equal(lateBlockedResult.status, 'UNKNOWN');
      assert.equal(lateBlockedResult.canRetry, false);
      assert.equal(lateBlockedResult.lastError, 'process_shutdown_delivery_uncertain');

      // 9. Cross-replica lease expiry while original SMTP transport remains unsettled:
      //    proves peer reconciliation CANNOT win based solely on lease expiration BEFORE
      //    heartbeat cancellation and BEFORE the original transport actually settles!
      let heartbeatLostSignalAborted = false;
      let releaseHeartbeatLostSmtp!: () => void;
      let heartbeatLostStarted!: () => void;
      const heartbeatLostStartedPromise = new Promise<void>((resolve) => {
        heartbeatLostStarted = resolve;
      });
      let heartbeatLostAbortedPromiseResolve!: () => void;
      const heartbeatLostAbortedPromise = new Promise<void>((resolve) => {
        heartbeatLostAbortedPromiseResolve = resolve;
      });
      const multiRecipientCalls: string[] = [];
      const heartbeatMail = {
        summary: () => ({ mode: 'smtps', notificationsEnabled: true, testRecipientConfigured: true }),
        sendAuthorizedCommunication: async (mail: { to: string }, options?: { signal?: AbortSignal }) => {
          multiRecipientCalls.push(mail.to);
          heartbeatLostStarted();
          options?.signal?.addEventListener(
            'abort',
            () => {
              heartbeatLostSignalAborted = true;
              heartbeatLostAbortedPromiseResolve();
            },
            { once: true },
          );
          await new Promise<void>((resolve) => {
            releaseHeartbeatLostSmtp = resolve;
          });
          return { outcome: 'failed' as const, reason: 'connection' as const };
        },
      };
      const multiUnitId = generateId();
      await db.insert(organizationalUnits).values({
        id: multiUnitId,
        eventId,
        name: 'Heartbeat Multi Unit',
        slug: `hb-unit-${multiUnitId.slice(0, 8)}`,
      });
      await db.insert(membershipUnitAssignments).values([
        { membershipId: aliceMemberId, unitId: multiUnitId },
        { membershipId: bobMemberId, unitId: multiUnitId },
      ]);
      const smtpsConfig = {
        values: {
          PUBLIC_WEB_URL: 'https://cyris.local',
          SMTP_MODE: 'smtps',
          SMTP_TEST_RECIPIENT: undefined,
        },
      };
      const heartbeatReplica = new CommunicationsService(
        provider,
        auth,
        audit,
        access,
        heartbeatMail as any,
        smtpsConfig as any,
        undefined,
        { outboundLeaseMs: 1_500, heartbeatIntervalMs: 80, shutdownDrainTimeoutMs: 500 },
      );
      const hbFlight = heartbeatReplica.sendOutboundEmail(eventId, excon, {
        recipientType: 'UNIT',
        recipientId: multiUnitId,
        subjectSummary: 'Lost heartbeat ownership fence notice',
        noticeText: 'Lost heartbeat must abort transport and prevent second recipient.',
        confirmNoConfidentialData: true,
      });
      await heartbeatLostStartedPromise;
      const hbRow = (await replicaB.listOutboundDispatches(eventId, excon)).find(
        (d) => d.subjectSummary === 'Lost heartbeat ownership fence notice',
      )!;

      // Expire lease in DB while heartbeatReplica's SMTP transport is STILL actively blocked!
      await db
        .update(outboundEmailDispatches)
        .set({ attemptLeaseExpiresAt: new Date(Date.now() - 5_000) })
        .where(eq(outboundEmailDispatches.id, hbRow.id));

      // Peer replica B MUST NOT be able to reconcile while original transport is unsettled!
      await assert.rejects(
        replicaB.reconcileOutboundEmail(eventId, excon, hbRow.id, {
          resolution: 'CONFIRMED_NOT_DELIVERED',
          note: 'Premature peer reconciliation after lease expiry must fail.',
        }),
        ConflictException,
      );
      // Even live owning replica CANNOT be declared terminated via dead-owner recovery while alive!
      await assert.rejects(
        heartbeatReplica.recoverInterruptedOutboundEmail(eventId, platformAdmin, hbRow.id, {
          confirmedOwnerId: hbRow.attemptOwnerId!,
          confirmProcessTerminated: true,
          note: 'Live owning replica must reject self dead-owner recovery.',
        }),
        ConflictException,
      );

      // Heartbeat tick sees 0 rows updated (due to #245 unexpired-lease predicate) -> aborts active transport!
      await heartbeatLostAbortedPromise;
      assert.equal(heartbeatLostSignalAborted, true);

      // Even after abort signal fires, while transport promise is STILL unsettled, peer reconciliation MUST STILL FAIL!
      await assert.rejects(
        replicaB.reconcileOutboundEmail(eventId, excon, hbRow.id, {
          resolution: 'CONFIRMED_NOT_DELIVERED',
          note: 'Peer reconciliation while transport is still unwinding must fail.',
        }),
        ConflictException,
      );

      // Now release blocked transport -> MUST skip recipient #2 and settle conservatively to UNKNOWN!
      releaseHeartbeatLostSmtp();
      const settledHb = await hbFlight;
      assert.equal(multiRecipientCalls.length, 1, 'Lost ownership must stop batch before sending subsequent recipients');
      assert.equal(settledHb.status, 'UNKNOWN');
      assert.equal(settledHb.canRetry, false);
      assert.equal(settledHb.canReconcile, true);

      // NOW that the transport has actually settled to UNKNOWN, two concurrent operators racing
      // reconcileOutboundEmail yield strictly 1 winner, 1 ConflictException, and 1 audit event!
      const reconcileRace = await Promise.allSettled([
        replicaB.reconcileOutboundEmail(eventId, excon, hbRow.id, {
          resolution: 'CONFIRMED_DELIVERED',
          note: 'Operator A confirmed delivery on relay logs after settlement.',
        }),
        replicaB.reconcileOutboundEmail(eventId, excon, hbRow.id, {
          resolution: 'DISMISSED',
          note: 'Operator B racing concurrent reconciliation after settlement.',
        }),
      ]);
      assert.equal(reconcileRace.filter((r) => r.status === 'fulfilled').length, 1);
      assert.equal(reconcileRace.filter((r) => r.status === 'rejected').length, 1);
      assert.ok((reconcileRace.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason instanceof ConflictException);
      const reconciledAudits = await db
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.eventId, eventId),
            eq(auditEvents.resourceId, hbRow.id),
            eq(auditEvents.action, 'communication.outbound_email.reconciled'),
          ),
        );
      assert.equal(reconciledAudits.length, 1, 'Concurrent reconciliation race must emit strictly 1 audit record');

      // 9b. Consecutive DB heartbeat errors abort live transport and force conservative UNKNOWN (never FAILED)!
      let dbErrHbAborted = false;
      let releaseDbErrSmtp!: () => void;
      let dbErrSmtpStarted!: () => void;
      const dbErrSmtpStartedPromise = new Promise<void>((resolve) => {
        dbErrSmtpStarted = resolve;
      });
      let dbErrHbAbortResolved!: () => void;
      const dbErrHbAbortPromise = new Promise<void>((resolve) => {
        dbErrHbAbortResolved = resolve;
      });
      let injectHeartbeatErrors = false;
      let injectedHeartbeatErrorCount = 0;
      const flakyDbClient = new Proxy(db, {
        get(target, prop, receiver) {
          if (prop === 'update' && injectHeartbeatErrors) {
            return (table: unknown) => {
              if (table === outboundEmailDispatches) {
                injectedHeartbeatErrorCount += 1;
                return {
                  set: () => ({
                    where: () => ({
                      returning: () => Promise.reject(new Error('simulated_db_heartbeat_outage')),
                    }),
                  }),
                };
              }
              return target.update(table as any);
            };
          }
          const value = Reflect.get(target, prop, receiver);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
      const flakyProvider = { client: flakyDbClient } as any;
      const dbErrMail = {
        summary: () => ({ mode: 'capture', notificationsEnabled: true, testRecipientConfigured: true }),
        sendAuthorizedCommunication: async (_mail: { to: string }, options?: { signal?: AbortSignal }) => {
          dbErrSmtpStarted();
          options?.signal?.addEventListener(
            'abort',
            () => {
              dbErrHbAborted = true;
              dbErrHbAbortResolved();
            },
            { once: true },
          );
          await new Promise<void>((resolve) => {
            releaseDbErrSmtp = resolve;
          });
          return { outcome: 'failed' as const, reason: 'connection' as const };
        },
      };
      const flakyHeartbeatReplica = new CommunicationsService(
        flakyProvider,
        auth,
        audit,
        access,
        dbErrMail as any,
        fakeConfig as any,
        undefined,
        { outboundLeaseMs: 10_000, heartbeatIntervalMs: 50, shutdownDrainTimeoutMs: 500 },
      );
      const flakyFlight = flakyHeartbeatReplica.sendOutboundEmail(eventId, excon, {
        recipientType: 'USER',
        recipientId: bobId,
        subjectSummary: 'Lost heartbeat DB error notice',
        noticeText: 'Consecutive DB heartbeat errors must abort transport conservatively.',
        confirmNoConfidentialData: true,
      });
      await dbErrSmtpStartedPromise;
      injectHeartbeatErrors = true;
      await dbErrHbAbortPromise;
      assert.equal(dbErrHbAborted, true);
      assert.ok(injectedHeartbeatErrorCount >= 2);
      injectHeartbeatErrors = false;
      releaseDbErrSmtp();
      const flakyResult = await flakyFlight;
      assert.equal(flakyResult.status, 'UNKNOWN');
      assert.equal(flakyResult.canRetry, false);
      assert.equal(flakyResult.canReconcile, true);

      // 10. Legacy audience migration provenance: UNVERIFIED_LEGACY UNIT message MUST fail closed!
      const legacyUnitId = generateId();
      await db.insert(organizationalUnits).values({
        id: legacyUnitId,
        eventId,
        name: 'Legacy Unit',
        slug: `legacy-unit-${legacyUnitId.slice(0, 8)}`,
      });
      await db.insert(membershipUnitAssignments).values({
        membershipId: bobMemberId,
        unitId: legacyUnitId,
      });
      const legacyThreadId = generateId();
      const legacyMsgId = generateId();
      await db.insert(internalThreads).values({
        id: legacyThreadId,
        eventId,
        subject: 'Pre-snapshot legacy team message',
        createdByUserId: aliceId,
      });
      await db.insert(internalMessages).values({
        id: legacyMsgId,
        threadId: legacyThreadId,
        eventId,
        senderUserId: aliceId,
        status: 'SENT',
        subject: 'Pre-snapshot legacy team message',
        body: 'Must NEVER be exposed via current/migration-time unit membership!',
        audienceSnapshotted: false,
        audienceSnapshotStatus: 'UNVERIFIED_LEGACY',
        sentAt: new Date(),
      });
      await db.insert(internalMessageRecipients).values({
        id: generateId(),
        messageId: legacyMsgId,
        eventId,
        recipientType: 'UNIT',
        recipientId: legacyUnitId,
        folder: 'INBOX',
      });
      const bobActor = { id: bobId, status: 'ACTIVE', email: `${bobId}@example.invalid`, displayName: 'Race Bob' } as any;
      // Bob is an active member of legacyUnitId right now, yet MUST be denied access (fail-closed)!
      await assert.rejects(service.getThread(eventId, bobActor, legacyThreadId), ForbiddenException);
      assert.ok(
        !(await service.listThreads(eventId, bobActor, 'INBOX')).items.some((t) => t.threadId === legacyThreadId),
      );
      // Original sender Alice still retains access
      const aliceLegacy = await service.getThread(eventId, alice, legacyThreadId);
      assert.equal(aliceLegacy.messages.length, 1);

      // 11. Server-side unreadOnly filtering across multiple inbox pages, search, out-of-range total, mark-read, and isolation
      const ctrl = new CommunicationsController(service);
      assert.throws(() => ctrl.listThreads(eventId, bobActor, 'INBOX', '', '1', '2', 'maybe'), BadRequestException);

      // Create 6 distinct threads sent by Alice to Bob in a fresh test set.
      // Newer 3 threads (idx 3, 4, 5) will be marked READ; older 3 (idx 0, 1, 2) remain UNREAD.
      const pagedTag = `pg-unread-${generateId().slice(0, 8)}`;
      const createdThreadIds: string[] = [];
      for (let i = 0; i < 6; i++) {
          const res = await service.createMessage(eventId, alice, {
          subject: `${pagedTag} ${i % 2 === 0 ? 'alpha' : 'beta'} thread ${i}`,
          body: `Server-side unread paging test message ${i} for ${pagedTag}.`,
          recipients: [{ type: 'USER', id: bobId }],
          linkedResourceIds: [],
          saveAsDraft: false,
        });
        createdThreadIds.push(res.threadId);
        // Ensure strictly ordered timestamps in PostgreSQL
        await db.execute(sql`
          UPDATE internal_messages
          SET sent_at = ${new Date(Date.now() - (10 - i) * 60_000).toISOString()}::timestamptz,
              updated_at = ${new Date(Date.now() - (10 - i) * 60_000).toISOString()}::timestamptz
          WHERE thread_id = ${res.threadId}::uuid
        `);
      }
      // Mark the 3 newest threads (idx 3, 4, 5) as read by Bob
      for (const readTid of createdThreadIds.slice(3)) {
        await service.getThread(eventId, bobActor, readTid);
      }

      // Page 1 (limit=2) without unreadOnly returns only the read newer threads (idx 5, 4)
      const allPage1 = await service.listThreads(eventId, bobActor, 'INBOX', pagedTag, 1, 2, false);
      assert.equal(allPage1.total, 6);
      assert.equal(allPage1.items.length, 2);
      assert.equal(allPage1.items.every((t) => !t.unread), true);
      assert.ok(allPage1.folderCounts.inbox >= 6);
      assert.ok(allPage1.folderCounts.unread >= 3);
      assert.equal(allPage1.hasMore, true);

      // Page 1 (limit=2) WITH unreadOnly=true pulls unread threads from pages 2-3 (idx 2, 1)
      const unreadPage1 = await service.listThreads(eventId, bobActor, 'INBOX', pagedTag, 1, 2, true);
      assert.equal(unreadPage1.total, 3);
      assert.equal(unreadPage1.hasMore, true);
      assert.deepEqual(unreadPage1.items.map((t) => t.threadId), [createdThreadIds[2], createdThreadIds[1]]);
      assert.equal(unreadPage1.items.every((t) => t.unread), true);
      assert.equal(unreadPage1.folderCounts.inbox, allPage1.folderCounts.inbox);
      assert.equal(unreadPage1.folderCounts.unread, allPage1.folderCounts.unread);

      // Page 2 (limit=2) WITH unreadOnly=true returns the remaining unread thread (idx 0)
      const unreadPage2 = await service.listThreads(eventId, bobActor, 'INBOX', pagedTag, 2, 2, true);
      assert.equal(unreadPage2.total, 3);
      assert.equal(unreadPage2.hasMore, false);
      assert.deepEqual(unreadPage2.items.map((t) => t.threadId), [createdThreadIds[0]]);

      // Out-of-range page preserves accurate non-zero total with empty items
      const unreadOutOfRange = await service.listThreads(eventId, bobActor, 'INBOX', pagedTag, 9, 2, true);
      assert.equal(unreadOutOfRange.total, 3);
      assert.equal(unreadOutOfRange.items.length, 0);
      assert.equal(unreadOutOfRange.hasMore, false);

      // unreadOnly combined with search term 'alpha' matches only idx 2 and idx 0
      const unreadSearch = await service.listThreads(eventId, bobActor, 'INBOX', `${pagedTag} alpha`, 1, 10, true);
      assert.equal(unreadSearch.total, 2);
      assert.deepEqual(unreadSearch.items.map((t) => t.threadId), [createdThreadIds[2], createdThreadIds[0]]);

      // Marking idx 2 read updates unreadOnly total and folderCounts.unread immediately
      await service.getThread(eventId, bobActor, createdThreadIds[2]!);
      const afterRead = await service.listThreads(eventId, bobActor, 'INBOX', pagedTag, 1, 10, true);
      assert.equal(afterRead.total, 2);
      assert.equal(afterRead.folderCounts.unread, allPage1.folderCounts.unread - 1);
      assert.equal(afterRead.folderCounts.inbox, allPage1.folderCounts.inbox);

      // unreadOnly is ignored on SENT folder (returns Alice's sent threads normally)
      const aliceSentUnreadFlag = await service.listThreads(eventId, alice, 'SENT', pagedTag, 1, 10, true);
      assert.equal(aliceSentUnreadFlag.total, 6);

      // Cross-user isolation: excon (not a recipient of Bob's threads) does not see them
      const exconUnread = await service.listThreads(eventId, excon, 'INBOX', pagedTag, 1, 10, true);
      assert.equal(exconUnread.total, 0);
      assert.equal(exconUnread.items.length, 0);
      // Cross-event isolation: Bob cannot query unread threads in another event
      const isolatedOtherEventId = generateId();
      await db.insert(events).values({ id: isolatedOtherEventId, slug: isolatedOtherEventId, name: 'Other Unread Op', status: 'ACTIVE' });
      try {
        await assert.rejects(service.listThreads(isolatedOtherEventId, bobActor, 'INBOX', pagedTag, 1, 10, true), ForbiddenException);
      } finally {
        await db.delete(events).where(eq(events.id, isolatedOtherEventId));
      }
    } finally {
      await db.delete(outboundEmailDispatches).where(eq(outboundEmailDispatches.eventId, eventId));
      await db.delete(internalThreads).where(eq(internalThreads.eventId, eventId));
      await closeDatabaseConnection();
    }
  },
);
