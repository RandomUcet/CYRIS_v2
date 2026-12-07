import {
  Injectable,
  Optional,
  ForbiddenException,
  ConflictException,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { outboundRecipientFingerprint, attemptOutboundBatch } from './outbound-safety.js';
import {
  events,
  users,
  eventMemberships,
  organizationalUnits,
  membershipUnitAssignments,
  resources,
  cases,
  incidents,
  documents,
  courtCases,
  internalThreads,
  internalMessages,
  internalMessageRecipients,
  internalMessageLinks,
  outboundEmailDispatches,
} from '@cyris/db';
import { Permissions, generateId, type PermissionKey } from '@cyris/shared';
import type {
  CommunicationFolder,
  CommunicationDirectory,
  CommunicationThreadSummary,
  CommunicationThreadDetail,
  CommunicationMessageItem,
  CommunicationResolvedLink,
  CommunicationRecipientRef,
  CreateInternalMessageInput,
  UpdateInternalDraftInput,
  ReplyInternalThreadInput,
  SendOutboundEmailInput,
  OutboundEmailDispatchRecord,
} from '@cyris/contracts';
import { DatabaseService } from '../database/database.service.js';
import { AuthorizationService } from '../authorization/authorization.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ResourceAccessService } from '../resources/resource-access.service.js';
import { MailService } from '../mail/mail.service.js';
import { ConfigService } from '../config/config.service.js';
import { RateLimitService } from '../auth/rate-limit.service.js';
import type { AuthenticatedUser } from '../auth/session.service.js';

const MAX_OUTBOUND_ATTEMPTS = 3;

function permissionForResourceType(resourceType: string): PermissionKey {
  if (resourceType === 'court_case') return Permissions.COURT_READ;
  if (resourceType === 'document') return Permissions.DOCUMENT_READ;
  if (resourceType === 'incident') return Permissions.INCIDENT_READ;
  return Permissions.CASE_READ;
}

function hrefForResource(eventId: string, resourceType: string, id: string): string {
  if (resourceType === 'court_case') return `/events/${eventId}/court/${id}`;
  if (resourceType === 'document') return `/events/${eventId}/documents/${id}`;
  if (resourceType === 'incident') return `/events/${eventId}/incidents/${id}`;
  return `/events/${eventId}/cases/${id}`;
}

@Injectable()
export class CommunicationsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthorizationService,
    private readonly audit: AuditService,
    private readonly resourceAccess: ResourceAccessService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
    @Optional() private readonly rateLimit?: RateLimitService,
  ) {}

  private async assertEventParticipant(eventId: string, user: AuthenticatedUser): Promise<{ unitIds: string[] }> {
    const isPlatformAdmin = await this.auth.authorize({
      user,
      permission: Permissions.PLATFORM_MANAGE,
    });
    const [membership] = await this.db.client
      .select({ id: eventMemberships.id })
      .from(eventMemberships)
      .where(
        and(
          eq(eventMemberships.eventId, eventId),
          eq(eventMemberships.userId, user.id),
          eq(eventMemberships.status, 'ACTIVE'),
        ),
      )
      .limit(1);
    if (!membership && !isPlatformAdmin) {
      throw new ForbiddenException('Active operation membership required');
    }
    if (!membership) return { unitIds: [] };
    const unitRows = await this.db.client
      .select({ unitId: membershipUnitAssignments.unitId })
      .from(membershipUnitAssignments)
      .where(eq(membershipUnitAssignments.membershipId, membership.id));
    return { unitIds: unitRows.map((u) => u.unitId) };
  }

  private async canSendOutboundEmail(eventId: string, user: AuthenticatedUser): Promise<boolean> {
    for (const permission of [
      Permissions.COMMUNICATION_EMAIL_SEND,
      Permissions.SCENARIO_MANAGE,
      Permissions.PLATFORM_MANAGE,
    ]) {
      if (await this.auth.authorize({ user, permission, context: { eventId }, txClient: this.db.client })) {
        return true;
      }
    }
    return false;
  }

  private async assertEventWritable(eventId: string) {
    const [ev] = await this.db.client
      .select({ id: events.id, status: events.status, name: events.name })
      .from(events)
      .where(eq(events.id, eventId))
      .limit(1);
    if (!ev) throw new NotFoundException('Operation not found');
    if (['CLOSED', 'ARCHIVED'].includes(ev.status)) {
      throw new ConflictException('Operation is read-only');
    }
    return ev;
  }

  private async validateRecipients(eventId: string, recipients: readonly CommunicationRecipientRef[]) {
    const unique = new Map<string, CommunicationRecipientRef>();
    for (const r of recipients) unique.set(`${r.type}:${r.id}`, r);
    const deduped = [...unique.values()];
    if(!deduped.length||deduped.length>25)throw new BadRequestException('Select between 1 and 25 recipients');
    const userIds = deduped.filter((r) => r.type === 'USER').map((r) => r.id);
    const unitIds = deduped.filter((r) => r.type === 'UNIT').map((r) => r.id);

    if (userIds.length > 0) {
      const members = await this.db.client
        .select({ userId: eventMemberships.userId })
        .from(eventMemberships)
        .innerJoin(users,eq(users.id,eventMemberships.userId))
        .where(
          and(
            eq(eventMemberships.eventId, eventId),
            eq(eventMemberships.status, 'ACTIVE'),
            eq(users.status,'ACTIVE'),
            inArray(eventMemberships.userId, userIds),
          ),
        );
      if (members.length !== userIds.length) {
        throw new BadRequestException('All recipient users must be active members of this operation');
      }
    }
    if (unitIds.length > 0) {
      const units = await this.db.client
        .select({ id: organizationalUnits.id })
        .from(organizationalUnits)
        .where(
          and(
            eq(organizationalUnits.eventId, eventId),
            isNull(organizationalUnits.archivedAt),
            inArray(organizationalUnits.id, unitIds),
          ),
        );
      if (units.length !== unitIds.length) {
        throw new BadRequestException('All recipient teams must belong to this operation');
      }
    }
    return deduped;
  }

  private async validateLinkedResources(
    eventId: string,
    user: AuthenticatedUser,
    resourceIds: readonly string[],
  ): Promise<string[]> {
    const deduped = [...new Set(resourceIds)];
    if (deduped.length === 0) return [];
    const rows = await this.db.client
      .select({ id: resources.id, resourceType: resources.resourceType })
      .from(resources)
      .where(and(eq(resources.eventId, eventId), inArray(resources.id, deduped)));
    if (rows.length !== deduped.length) {
      throw new BadRequestException('All linked records must belong to this operation');
    }
    for (const row of rows) {
      const ok = await this.resourceAccess.canAccessResource(
        user,
        row.id,
        permissionForResourceType(row.resourceType),
      );
      if (!ok) {
        throw new ForbiddenException('You may only attach links to records you can access');
      }
    }
    return deduped;
  }

  private async resolveLinksForReader(
    eventId: string,
    user: AuthenticatedUser,
    resourceIds: readonly string[],
  ): Promise<Map<string, CommunicationResolvedLink>> {
    const map = new Map<string, CommunicationResolvedLink>();
    const unique = [...new Set(resourceIds)];
    if (unique.length === 0) return map;

    const resRows = await this.db.client
      .select({ id: resources.id, resourceType: resources.resourceType })
      .from(resources)
      .where(and(eq(resources.eventId, eventId), inArray(resources.id, unique)));

    const byType = new Map<string, string[]>();
    for (const r of resRows) {
      const list = byType.get(r.resourceType) ?? [];
      list.push(r.id);
      byType.set(r.resourceType, list);
    }

    const accessibleIds = new Set<string>();
    for (const [rType, ids] of byType.entries()) {
      const allowed = await this.resourceAccess.filterAccessibleResourceIds(
        user,
        eventId,
        ids,
        permissionForResourceType(rType),
      );
      for (const id of allowed) accessibleIds.add(id);
    }

    const labels = new Map<string, string>();
    const caseIds = byType.get('case')?.filter((id) => accessibleIds.has(id)) ?? [];
    if (caseIds.length > 0) {
      const rows = await this.db.client
        .select({ id: cases.id, num: cases.caseNumber, title: cases.title })
        .from(cases)
        .where(inArray(cases.id, caseIds));
      for (const r of rows) labels.set(r.id, `${r.num} · ${r.title}`);
    }
    const incIds = byType.get('incident')?.filter((id) => accessibleIds.has(id)) ?? [];
    if (incIds.length > 0) {
      const rows = await this.db.client
        .select({ id: incidents.id, num: incidents.incidentNumber, title: incidents.title })
        .from(incidents)
        .where(inArray(incidents.id, incIds));
      for (const r of rows) labels.set(r.id, `${r.num} · ${r.title}`);
    }
    const docIds = byType.get('document')?.filter((id) => accessibleIds.has(id)) ?? [];
    if (docIds.length > 0) {
      const rows = await this.db.client
        .select({ id: documents.id, title: documents.title })
        .from(documents)
        .where(inArray(documents.id, docIds));
      for (const r of rows) labels.set(r.id, r.title);
    }
    const courtIds = byType.get('court_case')?.filter((id) => accessibleIds.has(id)) ?? [];
    if (courtIds.length > 0) {
      const rows = await this.db.client
        .select({ id: courtCases.id, num: courtCases.courtCaseNumber, title: courtCases.title })
        .from(courtCases)
        .where(inArray(courtCases.id, courtIds));
      for (const r of rows) labels.set(r.id, `${r.num} · ${r.title}`);
    }

    for (const r of resRows) {
      const accessible = accessibleIds.has(r.id);
      map.set(r.id, {
        resourceId: r.id,
        accessible,
        resourceType: accessible ? r.resourceType : null,
        label: accessible ? (labels.get(r.id) ?? r.resourceType) : 'Restricted record',
        href: accessible ? hrefForResource(eventId, r.resourceType, r.id) : null,
      });
    }
    return map;
  }

  async getDirectory(eventId: string, user: AuthenticatedUser): Promise<CommunicationDirectory> {
    await this.assertEventParticipant(eventId, user);

    const [memberRows, unitRows, assignRows, canEmail] = await Promise.all([
      this.db.client
        .select({
          membershipId: eventMemberships.id,
          userId: users.id,
          displayName: users.displayName,
        })
        .from(eventMemberships)
        .innerJoin(users, eq(users.id, eventMemberships.userId))
        .where(and(eq(eventMemberships.eventId, eventId), eq(eventMemberships.status, 'ACTIVE')))
        .orderBy(asc(users.displayName))
        .limit(250),
      this.db.client
        .select({ id: organizationalUnits.id, name: organizationalUnits.name })
        .from(organizationalUnits)
        .where(eq(organizationalUnits.eventId, eventId))
        .orderBy(asc(organizationalUnits.name))
        .limit(100),
      this.db.client
        .select({
          membershipId: membershipUnitAssignments.membershipId,
          unitId: membershipUnitAssignments.unitId,
        })
        .from(membershipUnitAssignments)
        .innerJoin(eventMemberships, eq(eventMemberships.id, membershipUnitAssignments.membershipId))
        .where(and(eq(eventMemberships.eventId, eventId), eq(eventMemberships.status, 'ACTIVE'))),
      this.canSendOutboundEmail(eventId, user),
    ]);

    const unitNameById = new Map(unitRows.map((u) => [u.id, u.name]));
    const memberCountByUnit = new Map<string, number>();
    const unitNamesByMembership = new Map<string, string[]>();
    for (const a of assignRows) {
      memberCountByUnit.set(a.unitId, (memberCountByUnit.get(a.unitId) ?? 0) + 1);
      const name = unitNameById.get(a.unitId);
      if (name) {
        const list = unitNamesByMembership.get(a.membershipId) ?? [];
        list.push(name);
        unitNamesByMembership.set(a.membershipId, list);
      }
    }

    // Fetch up to 40 accessible operational records (cases, incidents, documents, court cases) for scoped link picker
    const candidateRes = await this.db.client
      .select({ id: resources.id, resourceType: resources.resourceType })
      .from(resources)
      .where(
        and(
          eq(resources.eventId, eventId),
          inArray(resources.resourceType, ['case', 'incident', 'document', 'court_case']),
        ),
      )
      .orderBy(desc(resources.createdAt))
      .limit(60);
    const resolved = await this.resolveLinksForReader(
      eventId,
      user,
      candidateRes.map((r) => r.id),
    );
    const attachableResources = [...resolved.values()]
      .filter((r) => r.accessible && r.resourceType && r.href)
      .slice(0, 40)
      .map((r) => ({
        id: r.resourceId,
        resourceType: r.resourceType!,
        label: r.label,
        href: r.href!,
      }));

    const mailSummary = this.mail.summary();
    return {
      users: memberRows.map((m) => ({
        id: m.userId,
        displayName: m.displayName,
        unitNames: unitNamesByMembership.get(m.membershipId) ?? [],
      })),
      units: unitRows.map((u) => ({
        id: u.id,
        name: u.name,
        memberCount: memberCountByUnit.get(u.id) ?? 0,
      })),
      attachableResources,
      canSendOutboundEmail: canEmail,
      smtpAvailable: mailSummary.mode !== 'disabled',
      smtpMode: mailSummary.mode,
    };
  }

  async listThreads(
    eventId: string,
    user: AuthenticatedUser,
    folder: CommunicationFolder,
    q = '',
  ): Promise<{ items: CommunicationThreadSummary[]; unreadCount: number }> {
    const { unitIds } = await this.assertEventParticipant(eventId, user);

    // Fetch messages in event relevant to this user
    const allMsgs = await this.db.client
      .select({
        msg: internalMessages,
        senderName: users.displayName,
      })
      .from(internalMessages)
      .innerJoin(users, eq(users.id, internalMessages.senderUserId))
      .where(eq(internalMessages.eventId, eventId))
      .orderBy(desc(internalMessages.createdAt))
      .limit(500);

    const msgIds = allMsgs.map((m) => m.msg.id);
    const allRecips = msgIds.length
      ? await this.db.client
          .select()
          .from(internalMessageRecipients)
          .where(inArray(internalMessageRecipients.messageId, msgIds))
      : [];

    const recipsByMsg = new Map<string, (typeof internalMessageRecipients.$inferSelect)[]>();
    for (const r of allRecips) {
      const list = recipsByMsg.get(r.messageId) ?? [];
      list.push(r);
      recipsByMsg.set(r.messageId, list);
    }

    // Resolve recipient display names for summaries
    const userIdsToResolve = [...new Set(allRecips.filter((r) => r.recipientType === 'USER').map((r) => r.recipientId))];
    const unitIdsToResolve = [...new Set(allRecips.filter((r) => r.recipientType === 'UNIT').map((r) => r.recipientId))];
    const [uRows, tRows] = await Promise.all([
      userIdsToResolve.length
        ? this.db.client.select({ id: users.id, name: users.displayName }).from(users).where(inArray(users.id, userIdsToResolve))
        : Promise.resolve([]),
      unitIdsToResolve.length
        ? this.db.client.select({ id: organizationalUnits.id, name: organizationalUnits.name }).from(organizationalUnits).where(inArray(organizationalUnits.id, unitIdsToResolve))
        : Promise.resolve([]),
    ]);
    const recipLabelMap = new Map<string, string>();
    for (const u of uRows) recipLabelMap.set(`USER:${u.id}`, u.name);
    for (const u of tRows) recipLabelMap.set(`UNIT:${u.id}`, u.name);

    const isRecipientOf = (r: typeof internalMessageRecipients.$inferSelect) =>
      (r.recipientType === 'USER' && r.recipientId === user.id) ||
      (r.recipientType === 'UNIT' && unitIds.includes(r.recipientId));

    // Group by threadId
    const byThread = new Map<
      string,
      {
        msgs: typeof allMsgs;
        myRecipRows: (typeof internalMessageRecipients.$inferSelect)[];
        sentByMe: boolean;
        draftByMe: typeof internalMessages.$inferSelect | null;
      }
    >();

    for (const entry of allMsgs) {
      const m = entry.msg;
      if (m.status === 'DRAFT' && m.senderUserId !== user.id) continue;
      const mRecips = recipsByMsg.get(m.id) ?? [];
      const mine = mRecips.filter(isRecipientOf);
      const isMine = m.senderUserId === user.id || mine.length > 0;
      if (!isMine) continue;

      const bucket = byThread.get(m.threadId) ?? {
        msgs: [],
        myRecipRows: [],
        sentByMe: false,
        draftByMe: null,
      };
      bucket.msgs.push(entry);
      if (m.status === 'SENT') {
        bucket.myRecipRows.push(...mine);
        if (m.senderUserId === user.id) bucket.sentByMe = true;
      } else if (m.senderUserId === user.id) {
        bucket.draftByMe = m;
      }
      byThread.set(m.threadId, bucket);
    }

    let unreadCount = 0;
    const summaries: CommunicationThreadSummary[] = [];
    const needle = q.trim().toLowerCase();

    for (const [threadId, bucket] of byThread.entries()) {
      const sentMsgs = bucket.msgs.filter((m) => m.msg.status === 'SENT');
      const archived =
        bucket.myRecipRows.length > 0 && bucket.myRecipRows.every((r) => r.folder === 'ARCHIVED');
      const hasInboxRecip = bucket.myRecipRows.some((r) => r.folder === 'INBOX');
      const unread = bucket.myRecipRows.some((r) => r.folder === 'INBOX' && r.readAt === null);
      if (unread) unreadCount++;

      const include =
        (folder === 'DRAFTS' && bucket.draftByMe !== null) ||
        (folder === 'SENT' && bucket.sentByMe && sentMsgs.length > 0) ||
        (folder === 'INBOX' && hasInboxRecip && sentMsgs.length > 0) ||
        (folder === 'ARCHIVED' && archived && sentMsgs.length > 0);
      if (!include) continue;

      const latest = folder === 'DRAFTS' && bucket.draftByMe
        ? bucket.msgs.find((m) => m.msg.id === bucket.draftByMe!.id)!
        : sentMsgs[0] ?? bucket.msgs[0]!;
      const latestRecips = recipsByMsg.get(latest.msg.id) ?? [];
      const recipientSummary = [
        ...new Set(
          latestRecips.map((r) => recipLabelMap.get(`${r.recipientType}:${r.recipientId}`) ?? r.recipientType),
        ),
      ];

      const summary: CommunicationThreadSummary = {
        threadId,
        draftMessageId: bucket.draftByMe?.id ?? null,
        subject: latest.msg.subject,
        preview: latest.msg.body.slice(0, 140),
        status: latest.msg.status as 'DRAFT' | 'SENT',
        senderName: latest.senderName,
        recipientSummary,
        messageCount: sentMsgs.length || 1,
        unread,
        archived,
        lastMessageAt: (latest.msg.sentAt ?? latest.msg.updatedAt).toISOString(),
      };
      if (
        !needle ||
        summary.subject.toLowerCase().includes(needle) ||
        summary.preview.toLowerCase().includes(needle) ||
        summary.senderName.toLowerCase().includes(needle) ||
        summary.recipientSummary.some((s) => s.toLowerCase().includes(needle))
      ) {
        summaries.push(summary);
      }
    }

    summaries.sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
    return { items: summaries.slice(0, 100), unreadCount };
  }

  async getThread(eventId: string, user: AuthenticatedUser, threadId: string): Promise<CommunicationThreadDetail> {
    const { unitIds } = await this.assertEventParticipant(eventId, user);
    const [thread] = await this.db.client
      .select()
      .from(internalThreads)
      .where(and(eq(internalThreads.id, threadId), eq(internalThreads.eventId, eventId)))
      .limit(1);
    if (!thread) throw new NotFoundException('Message thread not found');

    const msgs = await this.db.client
      .select({ msg: internalMessages, senderName: users.displayName })
      .from(internalMessages)
      .innerJoin(users, eq(users.id, internalMessages.senderUserId))
      .where(and(eq(internalMessages.threadId, threadId), eq(internalMessages.eventId, eventId)))
      .orderBy(asc(internalMessages.createdAt));

    // Thread membership is not permission to read every message in that thread.
    // Author-only drafts and individual sent-message audiences are evaluated first.
    const candidates=msgs.filter(m=>m.msg.status==='SENT'||m.msg.senderUserId===user.id);
    if(!candidates.length)throw new ForbiddenException('Thread access denied');
    const candidateIds=candidates.map(m=>m.msg.id);
    const audience=await this.db.client.select().from(internalMessageRecipients)
      .where(and(eq(internalMessageRecipients.eventId,eventId),inArray(internalMessageRecipients.messageId,candidateIds)));
    const isMyRecipient=(r:typeof internalMessageRecipients.$inferSelect)=>
      (r.recipientType==='USER'&&r.recipientId===user.id)||
      (r.recipientType==='UNIT'&&unitIds.includes(r.recipientId));
    const receivedIds=new Set(audience.filter(isMyRecipient).map(r=>r.messageId));
    const visibleMsgs=candidates.filter(m=>m.msg.senderUserId===user.id||
      (m.msg.status==='SENT'&&receivedIds.has(m.msg.id)));
    if(!visibleMsgs.length)throw new ForbiddenException('You are not a participant in this thread');
    const visibleIds=new Set(visibleMsgs.map(m=>m.msg.id));
    const recipRows=audience.filter(r=>visibleIds.has(r.messageId));
    const linkRows=await this.db.client.select().from(internalMessageLinks)
      .where(and(eq(internalMessageLinks.eventId,eventId),inArray(internalMessageLinks.messageId,[...visibleIds])));
    const sentIds=new Set(visibleMsgs.filter(m=>m.msg.status==='SENT').map(m=>m.msg.id));
    const myRecipRows=recipRows.filter(r=>sentIds.has(r.messageId)&&isMyRecipient(r));

    // Mark direct user receipts as read
    const unreadDirectIds = myRecipRows
      .filter((r) => r.recipientType === 'USER' && r.recipientId === user.id && r.readAt === null)
      .map((r) => r.id);
    if (unreadDirectIds.length > 0) {
      await this.db.client
        .update(internalMessageRecipients)
        .set({ readAt: new Date() })
        .where(inArray(internalMessageRecipients.id, unreadDirectIds));
    }

    const userIdsToResolve = [...new Set(recipRows.filter((r) => r.recipientType === 'USER').map((r) => r.recipientId))];
    const unitIdsToResolve = [...new Set(recipRows.filter((r) => r.recipientType === 'UNIT').map((r) => r.recipientId))];
    const [uRows, tRows, resolvedLinks] = await Promise.all([
      userIdsToResolve.length
        ? this.db.client.select({ id: users.id, name: users.displayName }).from(users).where(inArray(users.id, userIdsToResolve))
        : Promise.resolve([]),
      unitIdsToResolve.length
        ? this.db.client.select({ id: organizationalUnits.id, name: organizationalUnits.name }).from(organizationalUnits).where(inArray(organizationalUnits.id, unitIdsToResolve))
        : Promise.resolve([]),
      this.resolveLinksForReader(eventId, user, linkRows.map((l) => l.resourceId)),
    ]);

    const recipLabelMap = new Map<string, string>();
    for (const u of uRows) recipLabelMap.set(`USER:${u.id}`, u.name);
    for (const u of tRows) recipLabelMap.set(`UNIT:${u.id}`, u.name);

    const messages: CommunicationMessageItem[] = visibleMsgs.map(({ msg, senderName }) => ({
      id: msg.id,
      threadId: msg.threadId,
      status: msg.status as 'DRAFT' | 'SENT',
      senderUserId: msg.senderUserId,
      senderName,
      subject: msg.subject,
      body: msg.body,
      recipients: recipRows
        .filter((r) => r.messageId === msg.id)
        .map((r) => ({
          type: r.recipientType as 'USER' | 'UNIT',
          id: r.recipientId,
          label: recipLabelMap.get(`${r.recipientType}:${r.recipientId}`) ?? r.recipientType,
        })),
      links: linkRows
        .filter((l) => l.messageId === msg.id)
        .map(
          (l) =>
            resolvedLinks.get(l.resourceId) ?? {
              resourceId: l.resourceId,
              accessible: false,
              resourceType: null,
              label: 'Restricted record',
              href: null,
            },
        ),
      sentAt: msg.sentAt?.toISOString() ?? null,
      createdAt: msg.createdAt.toISOString(),
      updatedAt: msg.updatedAt.toISOString(),
    }));

    const archived = myRecipRows.length > 0 && myRecipRows.every((r) => r.folder === 'ARCHIVED');
    return { threadId: thread.id, subject: visibleMsgs[0]!.msg.subject, archived, messages };
  }

  async createMessage(
    eventId: string,
    user: AuthenticatedUser,
    input: CreateInternalMessageInput,
  ): Promise<CommunicationThreadDetail> {
    await this.assertEventParticipant(eventId, user);
    await this.assertEventWritable(eventId);
    const recipients = await this.validateRecipients(eventId, input.recipients);
    const linkedIds = await this.validateLinkedResources(eventId, user, input.linkedResourceIds);

    const now = new Date();
    const threadId = generateId();
    const messageId = generateId();
    const status = input.saveAsDraft ? 'DRAFT' : 'SENT';

    await this.db.client.transaction(async (tx) => {
      await tx.insert(internalThreads).values({
        id: threadId,
        eventId,
        subject: input.subject,
        createdByUserId: user.id,
        lastMessageAt: now,
        createdAt: now,
      });
      await tx.insert(internalMessages).values({
        id: messageId,
        threadId,
        eventId,
        senderUserId: user.id,
        status,
        subject: input.subject,
        body: input.body,
        sentAt: status === 'SENT' ? now : null,
        createdAt: now,
        updatedAt: now,
      });
      await tx.insert(internalMessageRecipients).values(
        recipients.map((r) => ({
          id: generateId(),
          messageId,
          eventId,
          recipientType: r.type,
          recipientId: r.id,
          folder: 'INBOX',
          createdAt: now,
        })),
      );
      if (linkedIds.length > 0) {
        await tx.insert(internalMessageLinks).values(
          linkedIds.map((resourceId) => ({
            id: generateId(),
            messageId,
            eventId,
            resourceId,
            createdAt: now,
          })),
        );
      }
      await this.audit.record({
        txClient: tx,
        eventId,
        actorUserId: user.id,
        action: status === 'DRAFT' ? 'communication.draft.saved' : 'communication.message.sent',
        category: 'communication',
        resourceType: 'internal_message',
        resourceId: messageId,
        metadata: { threadId, recipientCount: recipients.length, linkCount: linkedIds.length },
      });
    });

    return this.getThread(eventId, user, threadId);
  }

  async updateDraft(
    eventId: string,
    user: AuthenticatedUser,
    messageId: string,
    input: UpdateInternalDraftInput,
  ): Promise<CommunicationThreadDetail> {
    await this.assertEventParticipant(eventId, user);
    await this.assertEventWritable(eventId);

    const [draft] = await this.db.client
      .select()
      .from(internalMessages)
      .where(
        and(
          eq(internalMessages.id, messageId),
          eq(internalMessages.eventId, eventId),
          eq(internalMessages.status, 'DRAFT'),
        ),
      )
      .limit(1);
    if (!draft) throw new NotFoundException('Draft message not found');
    if (draft.senderUserId !== user.id) throw new ForbiddenException('Only the draft author may edit it');

    const recipients = input.recipients ? await this.validateRecipients(eventId, input.recipients) : null;
    const linkedIds = input.linkedResourceIds
      ? await this.validateLinkedResources(eventId, user, input.linkedResourceIds)
      : null;

    const now = new Date(Math.max(Date.now(),draft.updatedAt.getTime()+1));
    await this.db.client.transaction(async (tx) => {
      const [claimed]=await tx
        .update(internalMessages)
        .set({
          ...(input.subject !== undefined ? { subject: input.subject } : {}),
          ...(input.body !== undefined ? { body: input.body } : {}),
          updatedAt: now,
        })
        .where(and(eq(internalMessages.id,messageId),eq(internalMessages.eventId,eventId),
          eq(internalMessages.senderUserId,user.id),eq(internalMessages.status,'DRAFT'),
          eq(internalMessages.updatedAt,draft.updatedAt)))
        .returning({id:internalMessages.id});
      if(!claimed)throw new ConflictException('Draft changed; reopen before editing');
      if (input.subject !== undefined) {
        await tx
          .update(internalThreads)
          .set({ subject: input.subject, lastMessageAt: now })
          .where(eq(internalThreads.id, draft.threadId));
      }
      if (recipients) {
        await tx.delete(internalMessageRecipients).where(eq(internalMessageRecipients.messageId, messageId));
        await tx.insert(internalMessageRecipients).values(
          recipients.map((r) => ({
            id: generateId(),
            messageId,
            eventId,
            recipientType: r.type,
            recipientId: r.id,
            folder: 'INBOX',
            createdAt: now,
          })),
        );
      }
      if (linkedIds) {
        await tx.delete(internalMessageLinks).where(eq(internalMessageLinks.messageId, messageId));
        if (linkedIds.length > 0) {
          await tx.insert(internalMessageLinks).values(
            linkedIds.map((resourceId) => ({
              id: generateId(),
              messageId,
              eventId,
              resourceId,
              createdAt: now,
            })),
          );
        }
      }
    });

    return this.getThread(eventId, user, draft.threadId);
  }

  async sendDraft(eventId: string, user: AuthenticatedUser, messageId: string): Promise<CommunicationThreadDetail> {
    await this.assertEventParticipant(eventId, user);
    await this.assertEventWritable(eventId);

    const [draft] = await this.db.client
      .select()
      .from(internalMessages)
      .where(
        and(
          eq(internalMessages.id, messageId),
          eq(internalMessages.eventId, eventId),
          eq(internalMessages.status, 'DRAFT'),
        ),
      )
      .limit(1);
    if (!draft) throw new NotFoundException('Draft message not found');
    if (draft.senderUserId !== user.id) throw new ForbiddenException('Only the draft author may send it');

    // Revalidate the actual persisted draft audience and attachments before
    // sending. A changed draft revision cannot use this validation result.
    const [savedRecipients,savedLinks]=await Promise.all([
      this.db.client.select().from(internalMessageRecipients)
        .where(and(eq(internalMessageRecipients.eventId,eventId),eq(internalMessageRecipients.messageId,messageId))),
      this.db.client.select().from(internalMessageLinks)
        .where(and(eq(internalMessageLinks.eventId,eventId),eq(internalMessageLinks.messageId,messageId))),
    ]);
    await this.validateRecipients(eventId,savedRecipients.map(r=>({type:r.recipientType as 'USER'|'UNIT',id:r.recipientId})));
    await this.validateLinkedResources(eventId,user,savedLinks.map(l=>l.resourceId));
    const now = new Date(Math.max(Date.now(),draft.updatedAt.getTime()+1));
    await this.db.client.transaction(async (tx) => {
      const [claimed]=await tx
        .update(internalMessages)
        .set({ status: 'SENT', sentAt: now, updatedAt: now })
        .where(and(eq(internalMessages.id,messageId),eq(internalMessages.eventId,eventId),
          eq(internalMessages.senderUserId,user.id),eq(internalMessages.status,'DRAFT'),
          eq(internalMessages.updatedAt,draft.updatedAt)))
        .returning({id:internalMessages.id});
      if(!claimed)throw new ConflictException('Draft changed; reopen before sending');
      await tx
        .update(internalThreads)
        .set({ lastMessageAt: now })
        .where(eq(internalThreads.id, draft.threadId));
      await this.audit.record({
        txClient: tx,
        eventId,
        actorUserId: user.id,
        action: 'communication.message.sent',
        category: 'communication',
        resourceType: 'internal_message',
        resourceId: messageId,
        metadata: { threadId: draft.threadId, fromDraft: true },
      });
    });

    return this.getThread(eventId, user, draft.threadId);
  }

  async deleteDraft(eventId: string, user: AuthenticatedUser, messageId: string): Promise<{ deleted: true }> {
    await this.assertEventParticipant(eventId, user);
    await this.assertEventWritable(eventId);
    const [draft] = await this.db.client
      .select()
      .from(internalMessages)
      .where(
        and(
          eq(internalMessages.id, messageId),
          eq(internalMessages.eventId, eventId),
          eq(internalMessages.status, 'DRAFT'),
        ),
      )
      .limit(1);
    if (!draft) throw new NotFoundException('Draft message not found');
    if (draft.senderUserId !== user.id) throw new ForbiddenException('Only the draft author may delete it');

    const [deleted]=await this.db.client.delete(internalMessages)
      .where(and(eq(internalMessages.id,messageId),eq(internalMessages.eventId,eventId),
          eq(internalMessages.senderUserId,user.id),eq(internalMessages.status,'DRAFT'),
          eq(internalMessages.updatedAt,draft.updatedAt)))
      .returning({id:internalMessages.id});
    if(!deleted)throw new ConflictException('Draft changed; reopen before deleting');
    return { deleted: true };
  }

  async replyToThread(
    eventId: string,
    user: AuthenticatedUser,
    threadId: string,
    input: ReplyInternalThreadInput,
  ): Promise<CommunicationThreadDetail> {
    const existing = await this.getThread(eventId, user, threadId);
    await this.assertEventWritable(eventId);
    const linkedIds = await this.validateLinkedResources(eventId, user, input.linkedResourceIds);

    // Reply addresses the original sender & recipients (excluding self when others exist)
    const sentMessages=existing.messages.filter(m=>m.status==='SENT');
    if(!sentMessages.length)throw new ConflictException('Send the draft before replying');
    const allTargets = new Map<string, CommunicationRecipientRef>();
    for (const msg of sentMessages) {
      if (msg.senderUserId !== user.id) {
        allTargets.set(`USER:${msg.senderUserId}`, { type: 'USER', id: msg.senderUserId });
      }
      for (const r of msg.recipients) {
        if (!(r.type === 'USER' && r.id === user.id)) {
          allTargets.set(`${r.type}:${r.id}`, { type: r.type, id: r.id });
        }
      }
    }
    if (allTargets.size === 0) {
      allTargets.set(`USER:${user.id}`, { type: 'USER', id: user.id });
    }

    const replyTargets=await this.validateRecipients(eventId,[...allTargets.values()]);
    const now = new Date();
    const messageId = generateId();
    await this.db.client.transaction(async (tx) => {
      await tx.insert(internalMessages).values({
        id: messageId,
        threadId,
        eventId,
        senderUserId: user.id,
        status: 'SENT',
        subject: sentMessages[0]!.subject,
        body: input.body,
        sentAt: now,
        createdAt: now,
        updatedAt: now,
      });
      await tx.insert(internalMessageRecipients).values(
        replyTargets.map((r) => ({
          id: generateId(),
          messageId,
          eventId,
          recipientType: r.type,
          recipientId: r.id,
          folder: 'INBOX',
          createdAt: now,
        })),
      );
      if (linkedIds.length > 0) {
        await tx.insert(internalMessageLinks).values(
          linkedIds.map((resourceId) => ({
            id: generateId(),
            messageId,
            eventId,
            resourceId,
            createdAt: now,
          })),
        );
      }
      await tx.update(internalThreads).set({ lastMessageAt: now }).where(eq(internalThreads.id, threadId));
      await this.audit.record({
        txClient: tx,
        eventId,
        actorUserId: user.id,
        action: 'communication.message.replied',
        category: 'communication',
        resourceType: 'internal_message',
        resourceId: messageId,
        metadata: { threadId, recipientCount: allTargets.size, linkCount: linkedIds.length },
      });
    });

    return this.getThread(eventId, user, threadId);
  }

  async setThreadArchived(
    eventId: string,
    user: AuthenticatedUser,
    threadId: string,
    archived: boolean,
  ): Promise<{ archived: boolean }> {
    const { unitIds } = await this.assertEventParticipant(eventId, user);
    const msgs = await this.db.client
      .select({ id: internalMessages.id })
      .from(internalMessages)
      .where(and(eq(internalMessages.threadId, threadId), eq(internalMessages.eventId, eventId)));
    if (msgs.length === 0) throw new NotFoundException('Thread not found');
    const msgIds = msgs.map((m) => m.id);
    await this.db.client
      .update(internalMessageRecipients)
      .set({ folder: archived ? 'ARCHIVED' : 'INBOX' })
      .where(
        and(
          inArray(internalMessageRecipients.messageId, msgIds),
          sql`(${internalMessageRecipients.recipientType} = 'USER' AND ${internalMessageRecipients.recipientId} = ${user.id}::uuid)
            OR (${internalMessageRecipients.recipientType} = 'UNIT' AND ${internalMessageRecipients.recipientId} = ANY(${sql.raw(
              `ARRAY[${unitIds.map((u) => `'${u}'::uuid`).join(',')}]::uuid[]`,
            )}))`,
        ),
      );
    return { archived };
  }

  // ==================== AUTHORIZED OUTBOUND EMAIL ====================

  private async resolveOutboundTargets(
    eventId: string,
    recipientType: 'USER' | 'UNIT',
    recipientId: string,
  ): Promise<{ label: string; mailboxes: string[] }> {
    if (recipientType === 'USER') {
      const [row] = await this.db.client
        .select({ displayName: users.displayName, email: users.email })
        .from(eventMemberships)
        .innerJoin(users, eq(users.id, eventMemberships.userId))
        .where(
          and(
            eq(eventMemberships.eventId, eventId),
            eq(eventMemberships.userId, recipientId),
            eq(eventMemberships.status, 'ACTIVE'),
            eq(users.status, 'ACTIVE'),
          ),
        )
        .limit(1);
      if (!row) throw new BadRequestException('Target recipient must be an active member of this operation');
      return { label: row.displayName, mailboxes: [row.email] };
    }

    const [unit] = await this.db.client
      .select({ id: organizationalUnits.id, name: organizationalUnits.name })
      .from(organizationalUnits)
      .where(and(eq(organizationalUnits.id, recipientId), eq(organizationalUnits.eventId, eventId)))
      .limit(1);
    if (!unit) throw new BadRequestException('Target team not found in this operation');

    const members = await this.db.client
      .select({ email: users.email })
      .from(membershipUnitAssignments)
      .innerJoin(eventMemberships, eq(eventMemberships.id, membershipUnitAssignments.membershipId))
      .innerJoin(users, eq(users.id, eventMemberships.userId))
      .where(
        and(
          eq(membershipUnitAssignments.unitId, unit.id),
          eq(eventMemberships.eventId, eventId),
          eq(eventMemberships.status, 'ACTIVE'),
          eq(users.status, 'ACTIVE'),
        ),
      )
      .limit(50);
    if (members.length === 0) throw new BadRequestException('Target team has no active members with email addresses');
    return {
      label: `${unit.name} (${members.length})`,
      mailboxes: [...new Set(members.map((m) => m.email))],
    };
  }

  private buildSafeOutboundEmailText(eventName: string, eventId: string, noticeText: string): string {
    const publicUrl = this.config.values.PUBLIC_WEB_URL.replace(/\/$/, '');
    return [
      `CYRIS Operational Communication — ${eventName}`,
      '',
      noticeText,
      '',
      `Open CYRIS Communications workspace: ${publicUrl}/events/${eventId}/communications`,
      'Confidential operational records are never included in external email.',
    ].join('\n');
  }

  async listOutboundDispatches(
    eventId: string,
    user: AuthenticatedUser,
  ): Promise<OutboundEmailDispatchRecord[]> {
    if (!(await this.canSendOutboundEmail(eventId, user))) {
      throw new ForbiddenException('Authorized outbound email permission required');
    }
    const rows = await this.db.client
      .select({ dispatch: outboundEmailDispatches, senderName: users.displayName })
      .from(outboundEmailDispatches)
      .innerJoin(users, eq(users.id, outboundEmailDispatches.senderUserId))
      .where(eq(outboundEmailDispatches.eventId, eventId))
      .orderBy(desc(outboundEmailDispatches.createdAt))
      .limit(100);

    return rows.map(({ dispatch, senderName }) => ({
      id: dispatch.id,
      eventId: dispatch.eventId,
      senderName,
      recipientLabel: dispatch.recipientLabel,
      subjectSummary: dispatch.subjectSummary,
      noticeText: dispatch.noticeText,
      status: dispatch.status as OutboundEmailDispatchRecord['status'],
      attemptCount: dispatch.attemptCount,
      lastError: dispatch.lastError,
      canRetry: dispatch.status === 'FAILED' && dispatch.attemptCount < MAX_OUTBOUND_ATTEMPTS,
      lastAttemptAt: dispatch.lastAttemptAt?.toISOString() ?? null,
      createdAt: dispatch.createdAt.toISOString(),
    }));
  }

  async sendOutboundEmail(
    eventId: string,
    user: AuthenticatedUser,
    input: SendOutboundEmailInput,
  ): Promise<OutboundEmailDispatchRecord> {
    if (!(await this.canSendOutboundEmail(eventId, user))) {
      throw new ForbiddenException('Authorized outbound email permission required');
    }
    const ev = await this.assertEventWritable(eventId);
    if (this.rateLimit) {
      await this.rateLimit.enforceLimit({
        bucket: 'communication-outbound-email',
        subject: eventId,
        maxAttempts: 10,
        windowSeconds: 300,
      });
    }

    const targets = await this.resolveOutboundTargets(eventId, input.recipientType, input.recipientId);
    const captureRecipient = this.config.values.SMTP_MODE === 'capture' ? this.config.values.SMTP_TEST_RECIPIENT : undefined;
    if(this.config.values.SMTP_MODE==='capture'&&!captureRecipient)throw new ConflictException('Capture recipient is not configured');
    const deliveryTargets = captureRecipient ? [captureRecipient] : targets.mailboxes;
    const recipientHash = outboundRecipientFingerprint(input.recipientType,input.recipientId,targets.mailboxes,this.config.values.SMTP_MODE,deliveryTargets);

    const id = generateId();
    const now = new Date();
    const emailBody = this.buildSafeOutboundEmailText(ev.name, eventId, input.noticeText);
    await this.db.client.insert(outboundEmailDispatches).values({
      id,
      eventId,
      senderUserId: user.id,
      messageId: input.linkedMessageId ?? null,
      recipientUserId: input.recipientType === 'USER' ? input.recipientId : null,
      recipientUnitId: input.recipientType === 'UNIT' ? input.recipientId : null,
      recipientLabel: targets.label,
      recipientHash,
      subjectSummary: input.subjectSummary,
      noticeText: input.noticeText,
      status: 'QUEUED',
      attemptCount: 1,
      lastError: null,
      lastAttemptAt: now,
      createdAt: now,
      updatedAt: now,
    });

    // Persist the attempt before touching SMTP. QUEUED is deliberately not retryable:
    // a process crash after relay acceptance cannot safely establish delivery status.
    await this.audit.record({eventId,actorUserId:user.id,action:'communication.outbound_email.started',
      category:'communication',resourceType:'outbound_email_dispatch',resourceId:id,
      metadata:{attempt:1,recipientCount:deliveryTargets.length}});
    const {status:finalStatus,lastError}=await attemptOutboundBatch(deliveryTargets,to=>this.mail.sendAuthorizedCommunication({
      to,subject:`[CYRIS] ${input.subjectSummary}`,text:emailBody,
    }));
    await this.db.client.update(outboundEmailDispatches)
      .set({status:finalStatus,lastError,updatedAt:new Date()})
      .where(and(eq(outboundEmailDispatches.id,id),eq(outboundEmailDispatches.status,'QUEUED'),eq(outboundEmailDispatches.attemptCount,1)));

    await this.audit.record({
      eventId,
      actorUserId: user.id,
      action: 'communication.outbound_email.dispatched',
      category: 'communication',
      resourceType: 'outbound_email_dispatch',
      resourceId: id,
      metadata: {
        recipientType: input.recipientType,
        recipientCount: targets.mailboxes.length,
        status: finalStatus,
        lastError,
      },
    });

    const list = await this.listOutboundDispatches(eventId, user);
    return list.find((d) => d.id === id)!;
  }

  async retryOutboundEmail(
    eventId: string,
    user: AuthenticatedUser,
    dispatchId: string,
  ): Promise<OutboundEmailDispatchRecord> {
    if (!(await this.canSendOutboundEmail(eventId, user))) {
      throw new ForbiddenException('Authorized outbound email permission required');
    }
    const ev = await this.assertEventWritable(eventId);
    const [existing] = await this.db.client
      .select()
      .from(outboundEmailDispatches)
      .where(and(eq(outboundEmailDispatches.id, dispatchId), eq(outboundEmailDispatches.eventId, eventId)))
      .limit(1);
    if (!existing) throw new NotFoundException('Outbound email dispatch not found');
    if (existing.status === 'UNKNOWN') {
      throw new ConflictException('Cannot retry ambiguous relay delivery (UNKNOWN); verify recipient before resending');
    }
    if (existing.status !== 'FAILED') {
      throw new ConflictException('Only failed dispatches may be retried');
    }
    if (existing.attemptCount >= MAX_OUTBOUND_ATTEMPTS) {
      throw new ConflictException('Maximum delivery attempts reached');
    }

    const recipientType = existing.recipientUserId ? 'USER' : 'UNIT';
    const recipientId = existing.recipientUserId ?? existing.recipientUnitId;
    if (!recipientId) throw new ConflictException('Original recipient reference is no longer available');

    const targets = await this.resolveOutboundTargets(eventId, recipientType, recipientId);
    const emailBody = this.buildSafeOutboundEmailText(ev.name, eventId, existing.noticeText);
    const captureRecipient = this.config.values.SMTP_MODE === 'capture' ? this.config.values.SMTP_TEST_RECIPIENT : undefined;
    if(this.config.values.SMTP_MODE==='capture'&&!captureRecipient)throw new ConflictException('Capture recipient is not configured');
    const deliveryTargets = captureRecipient ? [captureRecipient] : targets.mailboxes;
    if(outboundRecipientFingerprint(recipientType,recipientId,targets.mailboxes,this.config.values.SMTP_MODE,deliveryTargets)!==existing.recipientHash){
      throw new ConflictException('Recipient or delivery configuration changed; review and create a new dispatch');
    }
    if(this.rateLimit)await this.rateLimit.enforceLimit({
      bucket:'communication-outbound-email',subject:eventId,maxAttempts:10,windowSeconds:300,
    });
    const now=new Date();
    const attempt=existing.attemptCount+1;
    // A single atomic claim must win before any external side effect.
    const [claimed]=await this.db.client.update(outboundEmailDispatches)
      .set({status:'QUEUED',attemptCount:attempt,lastError:null,lastAttemptAt:now,updatedAt:now})
      .where(and(eq(outboundEmailDispatches.id,dispatchId),eq(outboundEmailDispatches.eventId,eventId),
        eq(outboundEmailDispatches.status,'FAILED'),eq(outboundEmailDispatches.attemptCount,existing.attemptCount)))
      .returning({id:outboundEmailDispatches.id});
    if(!claimed)throw new ConflictException('Dispatch has already been claimed or changed');
    await this.audit.record({eventId,actorUserId:user.id,action:'communication.outbound_email.started',
      category:'communication',resourceType:'outbound_email_dispatch',resourceId:dispatchId,
      metadata:{attempt,recipientCount:deliveryTargets.length}});
    const {status:finalStatus,lastError}=await attemptOutboundBatch(deliveryTargets,to=>this.mail.sendAuthorizedCommunication({
      to,subject:`[CYRIS] ${existing.subjectSummary}`,text:emailBody,
    }));
    await this.db.client.update(outboundEmailDispatches)
      .set({status:finalStatus,lastError,updatedAt:new Date()})
      .where(and(eq(outboundEmailDispatches.id,dispatchId),eq(outboundEmailDispatches.status,'QUEUED'),eq(outboundEmailDispatches.attemptCount,attempt)));

    await this.audit.record({
      eventId,
      actorUserId: user.id,
      action: 'communication.outbound_email.retried',
      category: 'communication',
      resourceType: 'outbound_email_dispatch',
      resourceId: dispatchId,
      metadata: { attempt: existing.attemptCount + 1, status: finalStatus, lastError },
    });

    const list = await this.listOutboundDispatches(eventId, user);
    return list.find((d) => d.id === dispatchId)!;
  }
}
