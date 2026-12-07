import 'reflect-metadata';
import assert from 'node:assert/strict';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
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
  auditEvents,
  internalThreads,
  internalMessages,
  internalMessageRecipients,
  outboundEmailDispatches,
} from '@cyris/db';
import { generateId, Permissions } from '@cyris/shared';
import { AuthorizationService } from '../modules/authorization/authorization.service.js';
import { AuditService } from '../modules/audit/audit.service.js';
import { ResourceAccessService } from '../modules/resources/resource-access.service.js';
import { CommunicationsService } from '../modules/communications/communications.service.js';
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
    const exconId = generateId();
    const outsiderId = generateId();
    const unitAId = generateId();
    const unitBId = generateId();
    const aliceMemberId = generateId();
    const bobMemberId = generateId();
    const exconMemberId = generateId();
    const policeRoleId = generateId();
    const exconRoleId = generateId();
    const restrictedCaseId = generateId();

    const alice = { id: aliceId, status: 'ACTIVE', email: 'alice@example.invalid', displayName: 'Alice Police' } as any;
    const bob = { id: bobId, status: 'ACTIVE', email: 'bob@example.invalid', displayName: 'Bob Medic' } as any;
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
        { id: exconMemberId, eventId, userId: exconId, status: 'ACTIVE' },
        { eventId: otherEventId, userId: outsiderId, status: 'ACTIVE' },
      ]);
      await tx.insert(membershipUnitAssignments).values([
        { membershipId: aliceMemberId, unitId: unitAId },
        { membershipId: bobMemberId, unitId: unitBId },
      ]);
      await tx.insert(roles).values([
        { id: policeRoleId, eventId, name: 'Police', slug: 'comms-police' },
        { id: exconRoleId, eventId, name: 'EXCON', slug: 'comms-excon' },
      ]);
      await tx.insert(rolePermissions).values([
        { roleId: policeRoleId, permissionKey: Permissions.CASE_READ, scope: 'EVENT' },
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

      // 5. Bob replies & archives
      const replied = await service.replyToThread(eventId, bob, draftThread.threadId, {
        body: 'Acknowledged by Medical Beta.',
        linkedResourceIds: [],
      });
      assert.equal(replied.messages.length, 2);
      await service.setThreadArchived(eventId, bob, draftThread.threadId, true);
      const bobArchived = await service.listThreads(eventId, bob, 'ARCHIVED');
      assert.equal(bobArchived.items.length, 1);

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

      // Authorized EXCON operator sends -> ACCEPTED + audited
      nextOutcome = 'accepted';
      const accepted = await service.sendOutboundEmail(eventId, excon, {
        recipientType: 'UNIT',
        recipientId: unitBId,
        subjectSummary: 'Operational briefing ready',
        noticeText: 'Please check your CYRIS inbox for the latest operational schedule.',
        confirmNoConfidentialData: true,
      });
      assert.equal(accepted.status, 'ACCEPTED');
      assert.equal(accepted.attemptCount, 1);
      assert.equal(accepted.canRetry, false);
      assert.equal(sentEmails.length, 1);
      assert.match(sentEmails[0]!.text, /Confidential operational records are never included/);

      // Failed dispatch -> safe retry succeeds!
      nextOutcome = 'failed';
      const failed = await service.sendOutboundEmail(eventId, excon, {
        recipientType: 'USER',
        recipientId: aliceId,
        subjectSummary: 'Retry test notice',
        noticeText: 'Initial attempt fails cleanly and supports bounded retry.',
        confirmNoConfidentialData: true,
      });
      assert.equal(failed.status, 'FAILED');
      assert.equal(failed.canRetry, true);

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

      // Ambiguous UNKNOWN outcome -> retry strictly rejected (409 Conflict)
      nextOutcome = 'unknown';
      const unknown = await service.sendOutboundEmail(eventId, excon, {
        recipientType: 'USER',
        recipientId: bobId,
        subjectSummary: 'Ambiguous relay drop',
        noticeText: 'Testing safe duplicate prevention on ambiguous SMTP drops.',
        confirmNoConfidentialData: true,
      });
      assert.equal(unknown.status, 'UNKNOWN');
      assert.equal(unknown.canRetry, false);
      await assert.rejects(service.retryOutboundEmail(eventId, excon, unknown.id), ConflictException);

      // Verify immutable audit log recorded dispatch & retry
      const audits = await tx
        .select({ action: auditEvents.action })
        .from(auditEvents)
        .where(eq(auditEvents.eventId, eventId));
      assert.ok(audits.some((a) => a.action === 'communication.outbound_email.dispatched'));
      assert.ok(audits.some((a) => a.action === 'communication.outbound_email.retried'));

      // 7. Verify relational retention inspection accepts all 5 new communications tables cleanly!
      const retention = await inspectRelationalRetention(tx as any, eventId);
      assert.deepEqual(retention.unknownTables, []);
      assert.deepEqual(retention.conflicts, []);
      assert.ok(retention.tables.some((t) => t.table === 'internal_threads' && t.count >= 1));
      assert.ok(retention.tables.some((t) => t.table === 'outbound_email_dispatches' && t.count >= 3));

      throw rollback;
        }),
        rollback,
      );
    } finally {
      await closeDatabaseConnection();
    }
  },
);
