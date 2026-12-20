import {
  Injectable,
  Inject,
  Optional,
  OnApplicationShutdown,
  ForbiddenException,
  ConflictException,
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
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
  internalMessageUserDeliveries,
  internalMessageLinks,
  outboundEmailDispatches,
} from '@cyris/db';
import { Permissions, generateId, type PermissionKey } from '@cyris/shared';
import type {
  CommunicationFolder,
  CommunicationFolderCounts,
  CommunicationThreadListResponse,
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
  ReconcileOutboundEmailInput,
  RecoverInterruptedOutboundEmailInput,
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
const DEFAULT_OUTBOUND_LEASE_MS = 30_000;
const DEFAULT_SHUTDOWN_DRAIN_TIMEOUT_MS = 5_000;
const MAX_CONSECUTIVE_HEARTBEAT_ERRORS = 2;

type ActiveOutboundAttempt = {
  dispatchId: string;
  eventId: string;
  attempt: number;
  attemptToken: string;
  abortController: AbortController;
  stopHeartbeat: () => void;
  settled: Promise<void>;
  heartbeatLost: boolean;
  shutdownRequested: boolean;
};

export const OUTBOUND_TRANSPORT_LIFECYCLE_OPTIONS = Symbol('OUTBOUND_TRANSPORT_LIFECYCLE_OPTIONS');

export type OutboundTransportLifecycleOptions = {
  outboundLeaseMs?: number;
  heartbeatIntervalMs?: number;
  shutdownDrainTimeoutMs?: number;
};

function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function isPgUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; cause?: { code?: string } };
  return e.code === '23505' || e.cause?.code === '23505';
}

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
export class CommunicationsService implements OnApplicationShutdown {
  private readonly instanceId = `api-${generateId().slice(0, 12)}`;
  private readonly activeAttempts = new Map<string, ActiveOutboundAttempt>();
  private readonly outboundLeaseMs: number;
  private readonly heartbeatIntervalMs: number;
  private readonly shutdownDrainTimeoutMs: number;
  private shuttingDown = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthorizationService,
    private readonly audit: AuditService,
    private readonly resourceAccess: ResourceAccessService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
    @Optional() private readonly rateLimit?: RateLimitService,
    @Optional()
    @Inject(OUTBOUND_TRANSPORT_LIFECYCLE_OPTIONS)
    lifecycleOptions?: OutboundTransportLifecycleOptions,
  ) {
    this.outboundLeaseMs = lifecycleOptions?.outboundLeaseMs ?? DEFAULT_OUTBOUND_LEASE_MS;
    this.heartbeatIntervalMs =
      lifecycleOptions?.heartbeatIntervalMs ?? Math.max(50, Math.floor(this.outboundLeaseMs / 3));
    this.shutdownDrainTimeoutMs =
      lifecycleOptions?.shutdownDrainTimeoutMs ?? DEFAULT_SHUTDOWN_DRAIN_TIMEOUT_MS;
  }

  /**
   * Graceful shutdown for active outbound SMTP attempts:
   * 1. Rejects new sends and stops heartbeat renewals.
   * 2. Signals every active SMTP transport to abort/close its underlying socket.
   * 3. Waits up to shutdownDrainTimeoutMs for active attempts to settle and record
   *    conservative UNKNOWN outcomes.
   * 4. Never expires a lease in PostgreSQL while a transport remains unsettled;
   *    unquiesced attempts keep their lease intact until natural lease expiry so no
   *    peer replica can prematurely reconcile a potentially live SMTP delivery.
   */
  async onApplicationShutdown(): Promise<void> {
    this.shuttingDown = true;
    const active = [...this.activeAttempts.values()];
    if (active.length === 0) return;

    for (const entry of active) {
      entry.shutdownRequested = true;
      entry.stopHeartbeat();
      if (!entry.abortController.signal.aborted) {
        entry.abortController.abort(new Error('process_shutdown'));
      }
    }

    let drainTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        Promise.allSettled(active.map((entry) => entry.settled)),
        new Promise<void>((resolve) => {
          drainTimer = setTimeout(resolve, this.shutdownDrainTimeoutMs);
          drainTimer.unref?.();
        }),
      ]);
    } finally {
      if (drainTimer) clearTimeout(drainTimer);
    }
  }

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

  /**
   * Expand validated USER and UNIT recipients into an immutable per-user delivery
   * snapshot at send time. Later team reassignments neither expose historical team
   * messages to newcomers nor revoke already-delivered messages from departing members.
   */
  private async expandAndInsertUserDeliveries(
    tx: Pick<DatabaseService['client'], 'select' | 'insert'>,
    eventId: string,
    threadId: string,
    messageId: string,
    recipients: readonly CommunicationRecipientRef[],
    now: Date,
  ): Promise<number> {
    const userSource = new Map<string, string | null>();
    for (const r of recipients) {
      if (r.type === 'USER') {
        userSource.set(r.id, null);
      }
    }
    const unitIds = recipients.filter((r) => r.type === 'UNIT').map((r) => r.id);
    if (unitIds.length > 0) {
      const unitMembers = await tx
        .select({
          userId: eventMemberships.userId,
          unitId: membershipUnitAssignments.unitId,
        })
        .from(membershipUnitAssignments)
        .innerJoin(eventMemberships, eq(eventMemberships.id, membershipUnitAssignments.membershipId))
        .innerJoin(users, eq(users.id, eventMemberships.userId))
        .where(
          and(
            inArray(membershipUnitAssignments.unitId, unitIds),
            eq(eventMemberships.eventId, eventId),
            eq(eventMemberships.status, 'ACTIVE'),
            eq(users.status, 'ACTIVE'),
          ),
        );
      for (const m of unitMembers) {
        if (!userSource.has(m.userId)) {
          userSource.set(m.userId, m.unitId);
        }
      }
    }
    if (userSource.size === 0) return 0;
    await tx
      .insert(internalMessageUserDeliveries)
      .values(
        [...userSource.entries()].map(([userId, sourceUnitId]) => ({
          id: generateId(),
          messageId,
          threadId,
          eventId,
          userId,
          sourceUnitId,
          folder: 'INBOX',
          deliveryProvenance: 'SEND_TIME_SNAPSHOT',
          readAt: null,
          createdAt: now,
        })),
      )
      .onConflictDoNothing();
    return userSource.size;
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
        .select({ id: documents.id, number: documents.documentNumber, title: documents.title })
        .from(documents)
        .where(inArray(documents.id, docIds));
      for (const r of rows) labels.set(r.id, r.number ? `${r.number} · ${r.title}` : r.title);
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
    rawPage = 1,
    rawLimit = 25,
    unreadOnly = false,
  ): Promise<CommunicationThreadListResponse> {
    await this.assertEventParticipant(eventId, user);
    const page = Math.max(1, Math.floor(rawPage));
    const limit = Math.min(100, Math.max(1, Math.floor(rawLimit)));
    const offset = (page - 1) * limit;
    const effectiveUnreadOnly = folder === 'INBOX' && unreadOnly;

    // 1. Accurate per-user folder & unread counts computed directly in PostgreSQL
    //    without any global event-level row cap.
    const countsRows = await this.db.client.execute<{
      inbox: number;
      unread: number;
      archived: number;
      sent: number;
      drafts: number;
    }>(sql`
      WITH my_deliveries AS (
        SELECT d.thread_id, d.message_id, d.folder, d.read_at
        FROM internal_message_user_deliveries d
        JOIN internal_messages m ON m.id = d.message_id
        WHERE d.event_id = ${eventId}::uuid
          AND d.user_id = ${user.id}::uuid
          AND m.status = 'SENT'
        UNION ALL
        SELECT m.thread_id, r.message_id, r.folder, r.read_at
        FROM internal_message_recipients r
        JOIN internal_messages m ON m.id = r.message_id
        WHERE r.event_id = ${eventId}::uuid
          AND m.status = 'SENT'
          AND m.audience_snapshotted = false
          AND r.recipient_type = 'USER'
          AND r.recipient_id = ${user.id}::uuid
      ),
      thread_delivery_state AS (
        SELECT
          thread_id,
          BOOL_OR(folder = 'INBOX') AS has_inbox,
          BOOL_OR(folder = 'INBOX' AND read_at IS NULL) AS has_unread,
          BOOL_AND(folder = 'ARCHIVED') AS all_archived
        FROM my_deliveries
        GROUP BY thread_id
      )
      SELECT
        COALESCE((SELECT COUNT(*)::int FROM thread_delivery_state WHERE has_inbox), 0) AS inbox,
        COALESCE((SELECT COUNT(*)::int FROM thread_delivery_state WHERE has_unread), 0) AS unread,
        COALESCE((SELECT COUNT(*)::int FROM thread_delivery_state WHERE all_archived), 0) AS archived,
        COALESCE((SELECT COUNT(DISTINCT thread_id)::int FROM internal_messages WHERE event_id = ${eventId}::uuid AND sender_user_id = ${user.id}::uuid AND status = 'SENT'), 0) AS sent,
        COALESCE((SELECT COUNT(DISTINCT thread_id)::int FROM internal_messages WHERE event_id = ${eventId}::uuid AND sender_user_id = ${user.id}::uuid AND status = 'DRAFT'), 0) AS drafts
    `);
    const rawCounts = countsRows[0];
    const folderCounts: CommunicationFolderCounts = {
      inbox: Number(rawCounts?.inbox ?? 0),
      unread: Number(rawCounts?.unread ?? 0),
      sent: Number(rawCounts?.sent ?? 0),
      drafts: Number(rawCounts?.drafts ?? 0),
      archived: Number(rawCounts?.archived ?? 0),
    };

    // 2. Paginated thread selection in PostgreSQL for the requested folder + search filter.
    //    Search only inspects messages strictly visible to this user (never leaks private messages).
    const needle = q.trim();
    const pattern = needle ? `%${escapeLikePattern(needle)}%` : null;

    const folderQuery =
      folder === 'INBOX'
        ? sql`
            SELECT d.thread_id, MAX(COALESCE(m.sent_at, m.updated_at)) AS last_ts
            FROM my_deliveries d
            JOIN internal_messages m ON m.id = d.message_id
            WHERE d.folder = 'INBOX'
            GROUP BY d.thread_id
            ${effectiveUnreadOnly ? sql`HAVING BOOL_OR(d.read_at IS NULL)` : sql``}
          `
        : folder === 'ARCHIVED'
          ? sql`
              SELECT d.thread_id, MAX(COALESCE(m.sent_at, m.updated_at)) AS last_ts
              FROM my_deliveries d
              JOIN internal_messages m ON m.id = d.message_id
              GROUP BY d.thread_id
              HAVING BOOL_AND(d.folder = 'ARCHIVED')
            `
          : folder === 'SENT'
            ? sql`
                SELECT m.thread_id, MAX(COALESCE(m.sent_at, m.updated_at)) AS last_ts
                FROM internal_messages m
                WHERE m.event_id = ${eventId}::uuid
                  AND m.sender_user_id = ${user.id}::uuid
                  AND m.status = 'SENT'
                GROUP BY m.thread_id
              `
            : sql`
                SELECT m.thread_id, MAX(m.updated_at) AS last_ts
                FROM internal_messages m
                WHERE m.event_id = ${eventId}::uuid
                  AND m.sender_user_id = ${user.id}::uuid
                  AND m.status = 'DRAFT'
                GROUP BY m.thread_id
              `;

    const searchClause = pattern
      ? sql`
          WHERE EXISTS (
            SELECT 1
            FROM internal_messages vm
            JOIN users su ON su.id = vm.sender_user_id
            WHERE vm.thread_id = ft.thread_id
              AND vm.event_id = ${eventId}::uuid
              AND (
                (vm.status = 'DRAFT' AND vm.sender_user_id = ${user.id}::uuid)
                OR (
                  vm.status = 'SENT'
                  AND (
                    vm.sender_user_id = ${user.id}::uuid
                    OR EXISTS (SELECT 1 FROM my_deliveries md WHERE md.message_id = vm.id)
                  )
                )
              )
              AND (
                vm.subject ILIKE ${pattern} ESCAPE '\\'
                OR vm.body ILIKE ${pattern} ESCAPE '\\'
                OR su.display_name ILIKE ${pattern} ESCAPE '\\'
                OR EXISTS (
                  SELECT 1
                  FROM internal_message_recipients vr
                  LEFT JOIN users ru ON vr.recipient_type = 'USER' AND ru.id = vr.recipient_id
                  LEFT JOIN organizational_units rt ON vr.recipient_type = 'UNIT' AND rt.id = vr.recipient_id
                  WHERE vr.message_id = vm.id
                    AND (
                      ru.display_name ILIKE ${pattern} ESCAPE '\\'
                      OR rt.name ILIKE ${pattern} ESCAPE '\\'
                    )
                )
              )
          )
        `
      : sql``;

    const pageRows = await this.db.client.execute<{ thread_id: string | null; total: number }>(sql`
      WITH my_deliveries AS (
        SELECT d.thread_id, d.message_id, d.folder, d.read_at
        FROM internal_message_user_deliveries d
        JOIN internal_messages m ON m.id = d.message_id
        WHERE d.event_id = ${eventId}::uuid
          AND d.user_id = ${user.id}::uuid
          AND m.status = 'SENT'
        UNION ALL
        SELECT m.thread_id, r.message_id, r.folder, r.read_at
        FROM internal_message_recipients r
        JOIN internal_messages m ON m.id = r.message_id
        WHERE r.event_id = ${eventId}::uuid
          AND m.status = 'SENT'
          AND m.audience_snapshotted = false
          AND r.recipient_type = 'USER'
          AND r.recipient_id = ${user.id}::uuid
      ),
      folder_threads AS (
        ${folderQuery}
      ),
      matched_threads AS (
        SELECT ft.thread_id, ft.last_ts
        FROM folder_threads ft
        ${searchClause}
      ),
      total_count AS (
        SELECT COUNT(*)::int AS total FROM matched_threads
      ),
      paged_threads AS (
        SELECT thread_id, last_ts
        FROM matched_threads
        ORDER BY last_ts DESC, thread_id DESC
        LIMIT ${limit} OFFSET ${offset}
      )
      SELECT tc.total, pt.thread_id
      FROM total_count tc
      LEFT JOIN paged_threads pt ON true
      ORDER BY pt.last_ts DESC NULLS LAST, pt.thread_id DESC NULLS LAST
    `);

    const total = Number(pageRows[0]?.total ?? 0);
    const pageThreadIds = pageRows
      .map((r) => r.thread_id)
      .filter((id): id is string => Boolean(id));
    if (pageThreadIds.length === 0) {
      return {
        items: [],
        unreadCount: folderCounts.unread,
        folderCounts,
        page,
        limit,
        total,
        hasMore: false,
      };
    }

    // 3. Hydrate only the exact page of threads (<= limit).
    const [pageMsgs, myDeliveries] = await Promise.all([
      this.db.client
        .select({ msg: internalMessages, senderName: users.displayName })
        .from(internalMessages)
        .innerJoin(users, eq(users.id, internalMessages.senderUserId))
        .where(
          and(
            eq(internalMessages.eventId, eventId),
            inArray(internalMessages.threadId, pageThreadIds),
          ),
        )
        .orderBy(desc(internalMessages.createdAt)),
      this.db.client
        .select()
        .from(internalMessageUserDeliveries)
        .where(
          and(
            eq(internalMessageUserDeliveries.eventId, eventId),
            eq(internalMessageUserDeliveries.userId, user.id),
            inArray(internalMessageUserDeliveries.threadId, pageThreadIds),
          ),
        ),
    ]);

    const deliveryByMsgId = new Map(myDeliveries.map((d) => [d.messageId, d]));
    const pageMsgIds = pageMsgs.map((m) => m.msg.id);
    const allRecips = pageMsgIds.length
      ? await this.db.client
          .select()
          .from(internalMessageRecipients)
          .where(inArray(internalMessageRecipients.messageId, pageMsgIds))
      : [];
    const recipsByMsg = new Map<string, (typeof internalMessageRecipients.$inferSelect)[]>();
    for (const r of allRecips) {
      const list = recipsByMsg.get(r.messageId) ?? [];
      list.push(r);
      recipsByMsg.set(r.messageId, list);
    }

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

    const byThread = new Map<
      string,
      {
        msgs: typeof pageMsgs;
        myStates: Array<{ folder: string; readAt: Date | null }>;
        draftByMe: typeof internalMessages.$inferSelect | null;
      }
    >();

    for (const entry of pageMsgs) {
      const m = entry.msg;
      if (m.status === 'DRAFT' && m.senderUserId !== user.id) continue;
      let myState: { folder: string; readAt: Date | null } | null = null;
      if (m.status === 'SENT') {
        const delivery = deliveryByMsgId.get(m.id);
        if (delivery) {
          myState = { folder: delivery.folder, readAt: delivery.readAt };
        } else if (!m.audienceSnapshotted) {
          const legacyDirect = (recipsByMsg.get(m.id) ?? []).find(
            (r) => r.recipientType === 'USER' && r.recipientId === user.id,
          );
          if (legacyDirect) {
            myState = { folder: legacyDirect.folder, readAt: legacyDirect.readAt };
          }
        }
      }
      if (m.senderUserId !== user.id && !myState) continue;

      const bucket = byThread.get(m.threadId) ?? { msgs: [], myStates: [], draftByMe: null };
      bucket.msgs.push(entry);
      if (myState) bucket.myStates.push(myState);
      if (m.status === 'DRAFT' && m.senderUserId === user.id) bucket.draftByMe = m;
      byThread.set(m.threadId, bucket);
    }

    const items: CommunicationThreadSummary[] = [];
    for (const threadId of pageThreadIds) {
      const bucket = byThread.get(threadId);
      if (!bucket || bucket.msgs.length === 0) continue;
      const sentMsgs = bucket.msgs.filter((m) => m.msg.status === 'SENT');
      const archived =
        bucket.myStates.length > 0 && bucket.myStates.every((s) => s.folder === 'ARCHIVED');
      const unread = bucket.myStates.some((s) => s.folder === 'INBOX' && s.readAt === null);

      const latest =
        folder === 'DRAFTS' && bucket.draftByMe
          ? bucket.msgs.find((m) => m.msg.id === bucket.draftByMe!.id)!
          : sentMsgs[0] ?? bucket.msgs[0]!;
      const latestRecips = recipsByMsg.get(latest.msg.id) ?? [];
      const recipientSummary = [
        ...new Set(
          latestRecips.map((r) => recipLabelMap.get(`${r.recipientType}:${r.recipientId}`) ?? r.recipientType),
        ),
      ];

      items.push({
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
      });
    }

    return {
      items,
      unreadCount: folderCounts.unread,
      folderCounts,
      page,
      limit,
      total,
      hasMore: offset + items.length < total,
    };
  }

  async getThread(eventId: string, user: AuthenticatedUser, threadId: string): Promise<CommunicationThreadDetail> {
    await this.assertEventParticipant(eventId, user);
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
    // Author-only drafts and individual historical per-user delivery snapshots are evaluated first.
    const candidates = msgs.filter((m) => m.msg.status === 'SENT' || m.msg.senderUserId === user.id);
    if (!candidates.length) throw new ForbiddenException('Thread access denied');
    const candidateIds = candidates.map((m) => m.msg.id);

    const [audience, myDeliveries] = await Promise.all([
      this.db.client
        .select()
        .from(internalMessageRecipients)
        .where(
          and(
            eq(internalMessageRecipients.eventId, eventId),
            inArray(internalMessageRecipients.messageId, candidateIds),
          ),
        ),
      this.db.client
        .select()
        .from(internalMessageUserDeliveries)
        .where(
          and(
            eq(internalMessageUserDeliveries.eventId, eventId),
            eq(internalMessageUserDeliveries.threadId, threadId),
            eq(internalMessageUserDeliveries.userId, user.id),
          ),
        ),
    ]);

    const deliveryByMsgId = new Map(myDeliveries.map((d) => [d.messageId, d]));
    const legacyDirectByMsgId = new Map<string, typeof internalMessageRecipients.$inferSelect>();
    for (const r of audience) {
      if (r.recipientType === 'USER' && r.recipientId === user.id) {
        legacyDirectByMsgId.set(r.messageId, r);
      }
    }

    const visibleMsgs = candidates.filter(({ msg }) => {
      if (msg.senderUserId === user.id) return true;
      if (msg.status !== 'SENT') return false;
      if (msg.audienceSnapshotted) return deliveryByMsgId.has(msg.id);
      return deliveryByMsgId.has(msg.id) || legacyDirectByMsgId.has(msg.id);
    });
    if (!visibleMsgs.length) throw new ForbiddenException('You are not a participant in this thread');

    const visibleIds = new Set(visibleMsgs.map((m) => m.msg.id));
    const recipRows = audience.filter((r) => visibleIds.has(r.messageId));
    const linkRows = await this.db.client
      .select()
      .from(internalMessageLinks)
      .where(
        and(
          eq(internalMessageLinks.eventId, eventId),
          inArray(internalMessageLinks.messageId, [...visibleIds]),
        ),
      );

    // Mark per-user deliveries (both direct and team-addressed) as read ONLY for this user.
    const unreadDeliveryIds = myDeliveries
      .filter((d) => visibleIds.has(d.messageId) && d.readAt === null)
      .map((d) => d.id);
    const nowRead = new Date();
    if (unreadDeliveryIds.length > 0) {
      await this.db.client
        .update(internalMessageUserDeliveries)
        .set({ readAt: nowRead })
        .where(inArray(internalMessageUserDeliveries.id, unreadDeliveryIds));
    }
    const unreadLegacyDirectIds = visibleMsgs
      .filter(({ msg }) => msg.status === 'SENT' && !msg.audienceSnapshotted && !deliveryByMsgId.has(msg.id))
      .map(({ msg }) => legacyDirectByMsgId.get(msg.id))
      .filter((r): r is typeof internalMessageRecipients.$inferSelect => Boolean(r && r.readAt === null))
      .map((r) => r.id);
    if (unreadLegacyDirectIds.length > 0) {
      await this.db.client
        .update(internalMessageRecipients)
        .set({ readAt: nowRead })
        .where(inArray(internalMessageRecipients.id, unreadLegacyDirectIds));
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

    const myFolderStates: string[] = [];
    for (const { msg } of visibleMsgs) {
      if (msg.status !== 'SENT') continue;
      const d = deliveryByMsgId.get(msg.id);
      if (d) {
        myFolderStates.push(d.folder);
      } else if (!msg.audienceSnapshotted) {
        const legacy = legacyDirectByMsgId.get(msg.id);
        if (legacy) myFolderStates.push(legacy.folder);
      }
    }
    const archived = myFolderStates.length > 0 && myFolderStates.every((f) => f === 'ARCHIVED');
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
        audienceSnapshotted: status === 'SENT',
        audienceSnapshotStatus: status === 'SENT' ? 'VERIFIED_SEND_TIME' : 'UNVERIFIED_LEGACY',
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
      if (status === 'SENT') {
        await this.expandAndInsertUserDeliveries(tx, eventId, threadId, messageId, recipients, now);
      }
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
    const validatedSavedRecipients = await this.validateRecipients(
      eventId,
      savedRecipients.map((r) => ({ type: r.recipientType as 'USER' | 'UNIT', id: r.recipientId })),
    );
    await this.validateLinkedResources(eventId,user,savedLinks.map(l=>l.resourceId));
    const now = new Date(Math.max(Date.now(),draft.updatedAt.getTime()+1));
    await this.db.client.transaction(async (tx) => {
      const [claimed]=await tx
        .update(internalMessages)
        .set({
          status: 'SENT',
          audienceSnapshotted: true,
          audienceSnapshotStatus: 'VERIFIED_SEND_TIME',
          sentAt: now,
          updatedAt: now,
        })
        .where(and(eq(internalMessages.id,messageId),eq(internalMessages.eventId,eventId),
          eq(internalMessages.senderUserId,user.id),eq(internalMessages.status,'DRAFT'),
          eq(internalMessages.updatedAt,draft.updatedAt)))
        .returning({id:internalMessages.id});
      if(!claimed)throw new ConflictException('Draft changed; reopen before sending');
      await this.expandAndInsertUserDeliveries(
        tx,
        eventId,
        draft.threadId,
        messageId,
        validatedSavedRecipients,
        now,
      );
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
        audienceSnapshotted: true,
        audienceSnapshotStatus: 'VERIFIED_SEND_TIME',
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
      await this.expandAndInsertUserDeliveries(tx, eventId, threadId, messageId, replyTargets, now);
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
    await this.assertEventParticipant(eventId, user);
    const msgs = await this.db.client
      .select({ id: internalMessages.id, audienceSnapshotted: internalMessages.audienceSnapshotted })
      .from(internalMessages)
      .where(and(eq(internalMessages.threadId, threadId), eq(internalMessages.eventId, eventId)));
    if (msgs.length === 0) throw new NotFoundException('Thread not found');

    const targetFolder = archived ? 'ARCHIVED' : 'INBOX';
    // Update strictly this user's own delivery rows (including team-addressed messages),
    // never affecting any other team member's inbox/archive state.
    await this.db.client
      .update(internalMessageUserDeliveries)
      .set({ folder: targetFolder })
      .where(
        and(
          eq(internalMessageUserDeliveries.eventId, eventId),
          eq(internalMessageUserDeliveries.threadId, threadId),
          eq(internalMessageUserDeliveries.userId, user.id),
        ),
      );

    // Backwards-compatible fallback for legacy direct USER rows without a snapshot.
    const unsnapshottedIds = msgs.filter((m) => !m.audienceSnapshotted).map((m) => m.id);
    if (unsnapshottedIds.length > 0) {
      await this.db.client
        .update(internalMessageRecipients)
        .set({ folder: targetFolder })
        .where(
          and(
            eq(internalMessageRecipients.eventId, eventId),
            inArray(internalMessageRecipients.messageId, unsnapshottedIds),
            eq(internalMessageRecipients.recipientType, 'USER'),
            eq(internalMessageRecipients.recipientId, user.id),
          ),
        );
    }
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

  private async isPlatformAdministrator(user: AuthenticatedUser): Promise<boolean> {
    return this.auth.authorize({
      user,
      permission: Permissions.PLATFORM_MANAGE,
      txClient: this.db.client,
    });
  }

  private async getOutboundDispatchById(
    eventId: string,
    dispatchId: string,
    options?: { isPlatformAdmin?: boolean },
  ): Promise<OutboundEmailDispatchRecord | null> {
    const [row] = await this.db.client
      .select({ dispatch: outboundEmailDispatches, senderName: users.displayName })
      .from(outboundEmailDispatches)
      .innerJoin(users, eq(users.id, outboundEmailDispatches.senderUserId))
      .where(and(eq(outboundEmailDispatches.id, dispatchId), eq(outboundEmailDispatches.eventId, eventId)))
      .limit(1);
    if (!row) return null;
    let reconciledByName: string | null = null;
    if (row.dispatch.reconciledByUserId) {
      const [rec] = await this.db.client
        .select({ displayName: users.displayName })
        .from(users)
        .where(eq(users.id, row.dispatch.reconciledByUserId))
        .limit(1);
      reconciledByName = rec?.displayName ?? null;
    }
    return this.mapOutboundDispatch(row.dispatch, row.senderName, reconciledByName, options);
  }

  private isOutboundAttemptActive(
    dispatch: Pick<
      typeof outboundEmailDispatches.$inferSelect,
      'status' | 'attemptToken' | 'attemptLeaseExpiresAt'
    >,
    nowMs = Date.now(),
  ): boolean {
    if (dispatch.status !== 'QUEUED') return false;
    if (dispatch.attemptToken && this.activeAttempts.has(dispatch.attemptToken)) return true;
    return dispatch.attemptLeaseExpiresAt !== null && dispatch.attemptLeaseExpiresAt.getTime() > nowMs;
  }

  private async executeLeasedOutboundAttempt(params: {
    dispatchId: string;
    eventId: string;
    attempt: number;
    attemptToken: string;
    deliveryTargets: readonly string[];
    subjectSummary: string;
    emailBody: string;
  }): Promise<{ status: 'ACCEPTED' | 'FAILED' | 'UNKNOWN'; lastError: string | null; applied: boolean }> {
    const { dispatchId, eventId, attempt, attemptToken, deliveryTargets, subjectSummary, emailBody } = params;
    const abortController = new AbortController();
    let resolveSettled!: () => void;
    const settled = new Promise<void>((resolve) => {
      resolveSettled = resolve;
    });

    let heartbeatStopped = false;
    let renewing = false;
    let consecutiveHeartbeatErrors = 0;
    let timer: ReturnType<typeof setInterval> | undefined;

    const stopHeartbeat = () => {
      heartbeatStopped = true;
      if (timer) {
        clearInterval(timer);
        timer = undefined;
      }
    };

    const entry: ActiveOutboundAttempt = {
      dispatchId,
      eventId,
      attempt,
      attemptToken,
      abortController,
      stopHeartbeat,
      settled,
      heartbeatLost: false,
      shutdownRequested: false,
    };
    this.activeAttempts.set(attemptToken, entry);

    const loseHeartbeatOwnership = (reason: string) => {
      entry.heartbeatLost = true;
      stopHeartbeat();
      if (!abortController.signal.aborted) {
        abortController.abort(new Error(reason));
      }
    };

    // Never resurrect an expired lease. Check the same durable ownership
    // immediately before each external send, not merely on a background tick.
    const renewOwnedLease = () => this.db.client
        .update(outboundEmailDispatches)
        .set({
          attemptLeaseExpiresAt: sql`NOW() + (${this.outboundLeaseMs} * interval '1 millisecond')`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(outboundEmailDispatches.id, dispatchId),
            eq(outboundEmailDispatches.eventId, eventId),
            eq(outboundEmailDispatches.status, 'QUEUED'),
            eq(outboundEmailDispatches.attemptCount, attempt),
            eq(outboundEmailDispatches.attemptToken, attemptToken),
            isNull(outboundEmailDispatches.reconciledAt),
            sql`${outboundEmailDispatches.attemptLeaseExpiresAt} > clock_timestamp()`,
          ),
        )
        .returning({ id: outboundEmailDispatches.id });

    timer = setInterval(() => {
      if (heartbeatStopped || renewing) return;
      renewing = true;
      void renewOwnedLease()
        .then((rows) => {
          if (heartbeatStopped) return;
          if (rows.length === 0) {
            loseHeartbeatOwnership('outbound_ownership_lost');
            return;
          }
          consecutiveHeartbeatErrors = 0;
        })
        .catch(() => {
          if (heartbeatStopped) return;
          consecutiveHeartbeatErrors += 1;
          if (consecutiveHeartbeatErrors >= MAX_CONSECUTIVE_HEARTBEAT_ERRORS) {
            loseHeartbeatOwnership('outbound_heartbeat_lost');
          }
        })
        .finally(() => {
          renewing = false;
        });
    }, this.heartbeatIntervalMs);
    timer.unref?.();

    let finalStatus: 'ACCEPTED' | 'FAILED' | 'UNKNOWN' = 'UNKNOWN';
    let lastError: string | null = 'delivery_uncertain';
    let applied = false;
    try {
      const outcome = await attemptOutboundBatch(
        deliveryTargets,
        async (to, signal) => {
          if (this.shuttingDown) {
            entry.shutdownRequested = true;
            loseHeartbeatOwnership('process_shutdown');
            return { outcome: 'unknown' as const };
          }
          try {
            const rows = await renewOwnedLease();
            if (rows.length === 0) {
              loseHeartbeatOwnership('outbound_ownership_lost');
              return { outcome: 'unknown' as const };
            }
          } catch {
            loseHeartbeatOwnership('outbound_ownership_unverified');
            return { outcome: 'unknown' as const };
          }
          // Shutdown/abort may have arrived while the ownership query awaited.
          if (this.shuttingDown || signal?.aborted || abortController.signal.aborted) {
            if (this.shuttingDown) entry.shutdownRequested = true;
            loseHeartbeatOwnership('outbound_attempt_interrupted');
            return { outcome: 'unknown' as const };
          }
          return this.mail.sendAuthorizedCommunication(
            {
              to,
              subject: `[CYRIS] ${subjectSummary}`,
              text: emailBody,
            },
            { signal },
          );
        },
        { signal: abortController.signal },
      );
      stopHeartbeat();
      if (outcome.status === 'ACCEPTED') {
        finalStatus = 'ACCEPTED';
        lastError = null;
      } else if (entry.shutdownRequested) {
        finalStatus = 'UNKNOWN';
        lastError = 'process_shutdown_delivery_uncertain';
      } else if (entry.heartbeatLost || abortController.signal.aborted) {
        finalStatus = 'UNKNOWN';
        lastError = outcome.lastError ?? 'ownership_lost_delivery_uncertain';
      } else {
        finalStatus = outcome.status;
        lastError = outcome.lastError;
      }

      const [updated] = await this.db.client
        .update(outboundEmailDispatches)
        .set({
          status: finalStatus,
          lastError,
          attemptLeaseExpiresAt: null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(outboundEmailDispatches.id, dispatchId),
            eq(outboundEmailDispatches.eventId, eventId),
            eq(outboundEmailDispatches.status, 'QUEUED'),
            eq(outboundEmailDispatches.attemptCount, attempt),
            eq(outboundEmailDispatches.attemptToken, attemptToken),
            isNull(outboundEmailDispatches.reconciledAt),
          ),
        )
        .returning({ id: outboundEmailDispatches.id });
      applied = Boolean(updated);
    } finally {
      stopHeartbeat();
      this.activeAttempts.delete(attemptToken);
      resolveSettled();
    }

    return { status: finalStatus, lastError, applied };
  }

  private mapOutboundDispatch(
    dispatch: typeof outboundEmailDispatches.$inferSelect,
    senderName: string,
    reconciledByName: string | null,
    options?: { isPlatformAdmin?: boolean },
  ): OutboundEmailDispatchRecord {
    const status = dispatch.status as OutboundEmailDispatchRecord['status'];
    const activeSending = this.isOutboundAttemptActive(dispatch);
    const hasAttemptToken = dispatch.attemptToken !== null;
    const deliveryState: OutboundEmailDispatchRecord['deliveryState'] =
      status === 'QUEUED' ? (activeSending ? 'SENDING' : 'INTERRUPTED') : status;
    // Lease expiration alone never proves remote SMTP quiescence for a token-owned QUEUED row.
    // Ordinary reconciliation is allowed only for UNKNOWN, QUARANTINED, or legacy tokenless QUEUED rows.
    const canReconcile =
      dispatch.reconciledAt === null &&
      (status === 'UNKNOWN' || status === 'QUARANTINED' || (status === 'QUEUED' && !hasAttemptToken));
    const canRecoverDeadOwner =
      Boolean(options?.isPlatformAdmin) &&
      dispatch.reconciledAt === null &&
      status === 'QUEUED' &&
      hasAttemptToken &&
      !activeSending &&
      Boolean(dispatch.attemptOwnerId) &&
      dispatch.attemptOwnerId !== this.instanceId;
    return {
      id: dispatch.id,
      eventId: dispatch.eventId,
      senderName,
      recipientLabel: dispatch.recipientLabel,
      subjectSummary: dispatch.subjectSummary,
      noticeText: dispatch.noticeText,
      status,
      deliveryState,
      attemptCount: dispatch.attemptCount,
      attemptOwnerId: dispatch.attemptOwnerId ?? null,
      attemptLeaseExpiresAt: dispatch.attemptLeaseExpiresAt?.toISOString() ?? null,
      lastError: dispatch.lastError,
      canRetry: status === 'FAILED' && dispatch.attemptCount < MAX_OUTBOUND_ATTEMPTS && dispatch.reconciledAt === null,
      canReconcile,
      canRecoverDeadOwner,
      idempotencyKey: dispatch.idempotencyKey ?? null,
      reconciledAt: dispatch.reconciledAt?.toISOString() ?? null,
      reconciledByName,
      reconciliationResolution:
        (dispatch.reconciliationResolution as OutboundEmailDispatchRecord['reconciliationResolution']) ?? null,
      reconciliationNote: dispatch.reconciliationNote ?? null,
      quarantinedAt: dispatch.quarantinedAt?.toISOString() ?? null,
      quarantineReason: dispatch.quarantineReason ?? null,
      lastAttemptAt: dispatch.lastAttemptAt?.toISOString() ?? null,
      createdAt: dispatch.createdAt.toISOString(),
    };
  }

  async listOutboundDispatches(
    eventId: string,
    user: AuthenticatedUser,
  ): Promise<OutboundEmailDispatchRecord[]> {
    if (!(await this.canSendOutboundEmail(eventId, user))) {
      throw new ForbiddenException('Authorized outbound email permission required');
    }
    const isPlatformAdmin = await this.isPlatformAdministrator(user);
    const rows = await this.db.client
      .select({ dispatch: outboundEmailDispatches, senderName: users.displayName })
      .from(outboundEmailDispatches)
      .innerJoin(users, eq(users.id, outboundEmailDispatches.senderUserId))
      .where(eq(outboundEmailDispatches.eventId, eventId))
      .orderBy(desc(outboundEmailDispatches.createdAt))
      .limit(100);

    const reconcilerIds = [
      ...new Set(rows.map((r) => r.dispatch.reconciledByUserId).filter((id): id is string => Boolean(id))),
    ];
    const reconcilerMap = new Map<string, string>();
    if (reconcilerIds.length > 0) {
      const recRows = await this.db.client
        .select({ id: users.id, displayName: users.displayName })
        .from(users)
        .where(inArray(users.id, reconcilerIds));
      for (const r of recRows) reconcilerMap.set(r.id, r.displayName);
    }

    return rows.map(({ dispatch, senderName }) =>
      this.mapOutboundDispatch(
        dispatch,
        senderName,
        dispatch.reconciledByUserId ? (reconcilerMap.get(dispatch.reconciledByUserId) ?? null) : null,
        { isPlatformAdmin },
      ),
    );
  }

  /** Validate only the linked message, without opening the thread or marking anything read. */
  private async assertOutboundMessageLink(eventId: string, user: AuthenticatedUser, messageId: string): Promise<void> {
    await this.assertEventParticipant(eventId, user);
    const [message] = await this.db.client.select({
      senderUserId: internalMessages.senderUserId,
      audienceSnapshotted: internalMessages.audienceSnapshotted,
    }).from(internalMessages).where(and(
      eq(internalMessages.id, messageId),
      eq(internalMessages.eventId, eventId),
      eq(internalMessages.status, 'SENT'),
    )).limit(1);
    // Use the same response for missing, foreign, draft and inaccessible messages.
    const unavailable = () => new ForbiddenException('Linked message is not available to the sender in this operation');
    if (!message) throw unavailable();
    if (message.senderUserId === user.id) return;
    const [delivery] = await this.db.client.select({id: internalMessageUserDeliveries.id})
      .from(internalMessageUserDeliveries).where(and(
        eq(internalMessageUserDeliveries.messageId, messageId),
        eq(internalMessageUserDeliveries.eventId, eventId),
        eq(internalMessageUserDeliveries.userId, user.id),
      )).limit(1);
    if (delivery) return;
    if (!message.audienceSnapshotted) {
      const [legacy] = await this.db.client.select({id: internalMessageRecipients.id})
        .from(internalMessageRecipients).where(and(
          eq(internalMessageRecipients.messageId, messageId),
          eq(internalMessageRecipients.eventId, eventId),
          eq(internalMessageRecipients.recipientType, 'USER'),
          eq(internalMessageRecipients.recipientId, user.id),
        )).limit(1);
      if (legacy) return;
    }
    throw unavailable();
  }

  async sendOutboundEmail(
    eventId: string,
    user: AuthenticatedUser,
    input: SendOutboundEmailInput,
  ): Promise<OutboundEmailDispatchRecord> {
    if (this.shuttingDown) {
      throw new ServiceUnavailableException('Communications service is shutting down');
    }
    if (!(await this.canSendOutboundEmail(eventId, user))) {
      throw new ForbiddenException('Authorized outbound email permission required');
    }
    const ev = await this.assertEventWritable(eventId);
    if (input.linkedMessageId) await this.assertOutboundMessageLink(eventId, user, input.linkedMessageId);
    const targets = await this.resolveOutboundTargets(eventId, input.recipientType, input.recipientId);
    const captureRecipient = this.config.values.SMTP_MODE === 'capture' ? this.config.values.SMTP_TEST_RECIPIENT : undefined;
    if(this.config.values.SMTP_MODE==='capture'&&!captureRecipient)throw new ConflictException('Capture recipient is not configured');
    const deliveryTargets = captureRecipient ? [captureRecipient] : targets.mailboxes;
    const recipientHash = outboundRecipientFingerprint(input.recipientType,input.recipientId,targets.mailboxes,this.config.values.SMTP_MODE,deliveryTargets);
    const idempotencyKey = input.idempotencyKey?.trim() || null;

    const assertExistingMatches = async (existingRow: typeof outboundEmailDispatches.$inferSelect) => {
      if (
        existingRow.recipientHash !== recipientHash ||
        existingRow.subjectSummary !== input.subjectSummary ||
        existingRow.noticeText !== input.noticeText ||
        (existingRow.messageId ?? null) !== (input.linkedMessageId ?? null)
      ) {
        throw new ConflictException('Idempotency key already used for a different outbound email payload');
      }
      return (await this.getOutboundDispatchById(eventId, existingRow.id))!;
    };

    if (idempotencyKey) {
      const [existing] = await this.db.client
        .select()
        .from(outboundEmailDispatches)
        .where(
          and(
            eq(outboundEmailDispatches.eventId, eventId),
            eq(outboundEmailDispatches.idempotencyKey, idempotencyKey),
          ),
        )
        .limit(1);
      if (existing) {
        return assertExistingMatches(existing);
      }
    }

    if (this.rateLimit) {
      await this.rateLimit.enforceLimit({
        bucket: 'communication-outbound-email',
        subject: eventId,
        maxAttempts: 10,
        windowSeconds: 300,
      });
    }

    const id = generateId();
    const attemptToken = generateId();
    const now = new Date();
    const emailBody = this.buildSafeOutboundEmailText(ev.name, eventId, input.noticeText);
    try {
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
        attemptOwnerId: this.instanceId,
        attemptToken,
        attemptLeaseExpiresAt: sql`NOW() + (${this.outboundLeaseMs} * interval '1 millisecond')`,
        lastError: null,
        lastAttemptAt: now,
        idempotencyKey,
        createdAt: now,
        updatedAt: now,
      });
    } catch (err) {
      if (idempotencyKey && isPgUniqueViolation(err)) {
        const [winner] = await this.db.client
          .select()
          .from(outboundEmailDispatches)
          .where(
            and(
              eq(outboundEmailDispatches.eventId, eventId),
              eq(outboundEmailDispatches.idempotencyKey, idempotencyKey),
            ),
          )
          .limit(1);
        if (winner) return assertExistingMatches(winner);
      }
      throw err;
    }

    // Persist leased ownership before touching SMTP. QUEUED is never auto-retried,
    // and reconciliation is blocked while the live attempt lease remains active.
    await this.audit.record({eventId,actorUserId:user.id,action:'communication.outbound_email.started',
      category:'communication',resourceType:'outbound_email_dispatch',resourceId:id,
      metadata:{attempt:1,attemptOwnerId:this.instanceId,recipientCount:deliveryTargets.length,hasIdempotencyKey:Boolean(idempotencyKey)}});
    const { status: finalStatus, lastError, applied } = await this.executeLeasedOutboundAttempt({
      dispatchId: id,
      eventId,
      attempt: 1,
      attemptToken,
      deliveryTargets,
      subjectSummary: input.subjectSummary,
      emailBody,
    });

    await this.audit.record({
      eventId,
      actorUserId: user.id,
      action: applied ? 'communication.outbound_email.dispatched' : 'communication.outbound_email.fenced_late_completion',
      category: 'communication',
      resourceType: 'outbound_email_dispatch',
      resourceId: id,
      metadata: {
        recipientType: input.recipientType,
        recipientCount: targets.mailboxes.length,
        status: finalStatus,
        lastError,
        applied,
      },
    });

    return (await this.getOutboundDispatchById(eventId, id))!;
  }

  async retryOutboundEmail(
    eventId: string,
    user: AuthenticatedUser,
    dispatchId: string,
  ): Promise<OutboundEmailDispatchRecord> {
    if (this.shuttingDown) {
      throw new ServiceUnavailableException('Communications service is shutting down');
    }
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
    if (existing.status === 'QUARANTINED') {
      throw new ConflictException('Quarantined dispatch from backup restoration cannot be retried; reconcile and review before creating a new dispatch');
    }
    if (existing.status === 'UNKNOWN') {
      throw new ConflictException('Cannot retry ambiguous relay delivery (UNKNOWN); verify recipient and reconcile before resending');
    }
    if (existing.status !== 'FAILED') {
      throw new ConflictException('Only failed dispatches may be retried');
    }
    if (existing.reconciledAt !== null) {
      throw new ConflictException('Reconciled dispatch cannot be retried');
    }
    if (existing.attemptCount >= MAX_OUTBOUND_ATTEMPTS) {
      throw new ConflictException('Maximum delivery attempts reached');
    }

    if (existing.messageId) await this.assertOutboundMessageLink(eventId, user, existing.messageId);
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
    const attemptToken=generateId();
    // A single atomic claim must win before any external side effect.
    const [claimed]=await this.db.client.update(outboundEmailDispatches)
      .set({
        status:'QUEUED',
        attemptCount:attempt,
        attemptOwnerId:this.instanceId,
        attemptToken,
        attemptLeaseExpiresAt:sql`NOW() + (${this.outboundLeaseMs} * interval '1 millisecond')`,
        lastError:null,
        lastAttemptAt:now,
        updatedAt:now,
      })
      .where(and(eq(outboundEmailDispatches.id,dispatchId),eq(outboundEmailDispatches.eventId,eventId),
        eq(outboundEmailDispatches.status,'FAILED'),eq(outboundEmailDispatches.attemptCount,existing.attemptCount),
        isNull(outboundEmailDispatches.reconciledAt)))
      .returning({id:outboundEmailDispatches.id});
    if(!claimed)throw new ConflictException('Dispatch has already been claimed or changed');
    await this.audit.record({eventId,actorUserId:user.id,action:'communication.outbound_email.started',
      category:'communication',resourceType:'outbound_email_dispatch',resourceId:dispatchId,
      metadata:{attempt,attemptOwnerId:this.instanceId,recipientCount:deliveryTargets.length}});
    const { status: finalStatus, lastError, applied } = await this.executeLeasedOutboundAttempt({
      dispatchId,
      eventId,
      attempt,
      attemptToken,
      deliveryTargets,
      subjectSummary: existing.subjectSummary,
      emailBody,
    });

    await this.audit.record({
      eventId,
      actorUserId: user.id,
      action: applied ? 'communication.outbound_email.retried' : 'communication.outbound_email.fenced_late_completion',
      category: 'communication',
      resourceType: 'outbound_email_dispatch',
      resourceId: dispatchId,
      metadata: { attempt: existing.attemptCount + 1, status: finalStatus, lastError, applied },
    });

    return (await this.getOutboundDispatchById(eventId, dispatchId))!;
  }

  async reconcileOutboundEmail(
    eventId: string,
    user: AuthenticatedUser,
    dispatchId: string,
    input: ReconcileOutboundEmailInput,
  ): Promise<OutboundEmailDispatchRecord> {
    if (!(await this.canSendOutboundEmail(eventId, user))) {
      throw new ForbiddenException('Authorized outbound email permission required');
    }
    await this.assertEventWritable(eventId);
    const [existing] = await this.db.client
      .select()
      .from(outboundEmailDispatches)
      .where(and(eq(outboundEmailDispatches.id, dispatchId), eq(outboundEmailDispatches.eventId, eventId)))
      .limit(1);
    if (!existing) throw new NotFoundException('Outbound email dispatch not found');
    if (existing.reconciledAt !== null) {
      throw new ConflictException('Outbound email dispatch has already been reconciled');
    }
    if (!['QUEUED', 'UNKNOWN', 'QUARANTINED'].includes(existing.status)) {
      throw new ConflictException('Only legacy tokenless queued, ambiguous (UNKNOWN), or quarantined dispatches can be reconciled');
    }
    if (existing.status === 'QUEUED' && existing.attemptToken !== null) {
      throw new ConflictException(
        this.isOutboundAttemptActive(existing)
          ? 'Outbound delivery attempt is still actively in progress; wait until it settles before reconciling'
          : 'Token-owned outbound delivery has not settled; lease expiration does not prove remote transport quiescence. Wait for the owning process to settle it or have a platform administrator confirm process termination.',
      );
    }

    const now = new Date();
    const previousDeliveryState = existing.status === 'QUEUED' ? 'INTERRUPTED' : existing.status;
    await this.db.client.transaction(async (tx) => {
      const [claimed] = await tx
        .update(outboundEmailDispatches)
        .set({
          reconciledAt: now,
          reconciledByUserId: user.id,
          reconciliationResolution: input.resolution,
          reconciliationNote: input.note,
          attemptToken: null,
          attemptLeaseExpiresAt: null,
          ...(existing.status === 'QUEUED'
            ? { lastError: sql`COALESCE(${outboundEmailDispatches.lastError}, 'legacy_queued_reconciled')` }
            : {}),
          updatedAt: now,
        })
        .where(
          and(
            eq(outboundEmailDispatches.id, dispatchId),
            eq(outboundEmailDispatches.eventId, eventId),
            isNull(outboundEmailDispatches.reconciledAt),
            eq(outboundEmailDispatches.status, existing.status),
            eq(outboundEmailDispatches.attemptCount, existing.attemptCount),
            existing.status === 'QUEUED' ? isNull(outboundEmailDispatches.attemptToken) : sql`true`,
          ),
        )
        .returning({ id: outboundEmailDispatches.id });
      if (!claimed) {
        throw new ConflictException(
          existing.status === 'QUEUED'
            ? 'Token-owned outbound delivery cannot be reconciled directly or already changed'
            : 'Outbound email dispatch changed or was already reconciled',
        );
      }

      await this.audit.record({
        eventId,
        actorUserId: user.id,
        action: 'communication.outbound_email.reconciled',
        category: 'communication',
        resourceType: 'outbound_email_dispatch',
        resourceId: dispatchId,
        txClient: tx,
        metadata: {
          previousStatus: existing.status,
          previousDeliveryState,
          resolution: input.resolution,
          noteLength: input.note.length,
        },
      });
    });

    const isPlatformAdmin = await this.isPlatformAdministrator(user);
    return (await this.getOutboundDispatchById(eventId, dispatchId, { isPlatformAdmin }))!;
  }

  /**
   * Explicit, platform-administrator operational recovery for a genuinely terminated API process.
   * Lease expiration alone never proves remote SMTP quiescence; the platform administrator must
   * verify that the exact owning instance has stopped before transitioning the row conservatively
   * to UNKNOWN (never retryable FAILED, never auto-resent) so ordinary reconciliation can proceed.
   */
  async recoverInterruptedOutboundEmail(
    eventId: string,
    user: AuthenticatedUser,
    dispatchId: string,
    input: RecoverInterruptedOutboundEmailInput,
  ): Promise<OutboundEmailDispatchRecord> {
    if (!(await this.isPlatformAdministrator(user))) {
      throw new ForbiddenException('Platform administrator permission required to confirm terminated outbound owner process');
    }
    await this.assertEventWritable(eventId);
    const [existing] = await this.db.client
      .select()
      .from(outboundEmailDispatches)
      .where(and(eq(outboundEmailDispatches.id, dispatchId), eq(outboundEmailDispatches.eventId, eventId)))
      .limit(1);
    if (!existing) throw new NotFoundException('Outbound email dispatch not found');
    if (existing.reconciledAt !== null) {
      throw new ConflictException('Outbound email dispatch has already been reconciled');
    }
    if (existing.status !== 'QUEUED' || existing.attemptToken === null || !existing.attemptOwnerId) {
      throw new ConflictException('Only token-owned queued outbound dispatches require dead-owner recovery');
    }
    if (this.activeAttempts.has(existing.attemptToken) || existing.attemptOwnerId === this.instanceId) {
      throw new ConflictException('Owning API process is alive; cannot declare it terminated while active');
    }
    if (existing.attemptOwnerId !== input.confirmedOwnerId) {
      throw new ConflictException('Confirmed owner process ID does not match the recorded attempt owner');
    }
    if (this.isOutboundAttemptActive(existing)) {
      throw new ConflictException('Outbound delivery lease is still active; wait for lease expiration and verify process termination');
    }

    const now = new Date();
    await this.db.client.transaction(async (tx) => {
      const [recovered] = await tx
        .update(outboundEmailDispatches)
        .set({
          status: 'UNKNOWN',
          attemptToken: null,
          attemptLeaseExpiresAt: null,
          lastError: 'owner_process_confirmed_dead',
          updatedAt: now,
        })
        .where(
          and(
            eq(outboundEmailDispatches.id, dispatchId),
            eq(outboundEmailDispatches.eventId, eventId),
            eq(outboundEmailDispatches.status, 'QUEUED'),
            isNull(outboundEmailDispatches.reconciledAt),
            eq(outboundEmailDispatches.attemptCount, existing.attemptCount),
            eq(outboundEmailDispatches.attemptToken, existing.attemptToken!),
            eq(outboundEmailDispatches.attemptOwnerId, input.confirmedOwnerId),
            sql`(${outboundEmailDispatches.attemptLeaseExpiresAt} IS NULL OR ${outboundEmailDispatches.attemptLeaseExpiresAt} <= clock_timestamp())`,
          ),
        )
        .returning({ id: outboundEmailDispatches.id });
      if (!recovered) {
        throw new ConflictException('Outbound dispatch is still actively leased or already transitioned');
      }

      await this.audit.record({
        eventId,
        actorUserId: user.id,
        action: 'communication.outbound_email.dead_owner_recovered',
        category: 'communication',
        resourceType: 'outbound_email_dispatch',
        resourceId: dispatchId,
        txClient: tx,
        metadata: {
          previousOwnerId: existing.attemptOwnerId,
          attempt: existing.attemptCount,
          noteLength: input.note.length,
        },
      });
    });

    return (await this.getOutboundDispatchById(eventId, dispatchId, { isPlatformAdmin: true }))!;
  }
}
