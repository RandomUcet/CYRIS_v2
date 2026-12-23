import { Injectable, Logger } from '@nestjs/common';
import { eq, and, gte, lte, desc, isNull, notInArray, notLike, or, count, sql, inArray } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { DatabaseService } from '../database/database.service.js';
import {
  auditEvents,
  users, roles, organizationalUnits, resources, persons, organisations, locations, vehicles, devices, licences, incidents, cases, evidence, operationalTasks, documents, medicalEncounters, labAnalyses, forensicAnalyses, courtCases,
  outboxEvents,
  AuditActorType,
  AuditOutcome,
  OutboxStatus,
  type AuditActorTypeValue,
  type AuditOutcomeValue,
} from '@cyris/db';
import { generateId } from '@cyris/shared';
import { privateControlTypes } from '../disruptions/module-resources.js';
import { redactSensitiveData } from '../../common/redaction.js';
import type { AuditQueryFilters, AuditListResponse, AuditEventItem } from '@cyris/contracts';

const liveEventIdExpression=sql<string|null>`(SELECT e.id FROM public.events e WHERE e.id=${auditEvents.eventId})`;
const historicalExerciseName=sql<string|null>`coalesce((SELECT e.name FROM public.events e WHERE e.id=${auditEvents.eventId}),(SELECT r.name FROM public.removed_exercise_receipts r WHERE r.event_id=${auditEvents.eventId}))`;
const actorAccount=alias(users,'audit_actor_account');
const targetAccount=alias(users,'audit_target_account');
// Text comparison is intentional: historical resource IDs are not always UUIDs.
const actorJoin=eq(auditEvents.actorUserId,actorAccount.id);
const targetJoin=and(eq(auditEvents.resourceType,'user'),sql`${auditEvents.resourceId} = ${targetAccount.id}::text`);

function visibleAuditActions(isPlatformAdmin: boolean) {
  if (isPlatformAdmin) return undefined;
  return and(
    or(isNull(auditEvents.eventId),sql`EXISTS (SELECT 1 FROM public.events e WHERE e.id=${auditEvents.eventId})`),
    notLike(auditEvents.action, 'exercise.disruption.%'),
    notLike(auditEvents.action, 'exercise.recovery%'),
    or(isNull(auditEvents.resourceType), notInArray(auditEvents.resourceType, privateControlTypes)),
  );
}

export interface RecordAuditParams {
  action: string;
  category: string;
  actorUserId?: string | null;
  actorType?: AuditActorTypeValue;
  eventId?: string | null;
  resourceType?: string | null;
  resourceId?: string | null;
  outcome?: AuditOutcomeValue;
  ipAddress?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
  metadata?: Record<string, unknown>;
  changes?: Record<string, unknown> | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  txClient?: any;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly databaseService: DatabaseService) {}

  /**
   * Records an immutable audit event and creates an atomic outbox entry for archival.
   * Central structured redaction is guaranteed on all metadata and change payloads.
   */
  async record(params: RecordAuditParams): Promise<string> {
    const db = params.txClient || this.databaseService.client;
    const auditId = generateId();
    const occurredAt = new Date();

    const cleanMetadata = redactSensitiveData(params.metadata || {});
    const cleanChanges = params.changes ? redactSensitiveData(params.changes) : null;

    const auditRow = {
      id: auditId,
      occurredAt,
      actorUserId: params.actorUserId ?? null,
      actorType: params.actorType ?? AuditActorType.USER,
      eventId: params.eventId ?? null,
      action: params.action,
      category: params.category,
      resourceType: params.resourceType ?? null,
      resourceId: params.resourceId ?? null,
      outcome: params.outcome ?? AuditOutcome.SUCCESS,
      ipAddress: params.ipAddress ?? null,
      userAgent: params.userAgent ?? null,
      requestId: params.requestId ?? null,
      metadata: cleanMetadata,
      changes: cleanChanges,
    };

    const outboxRow = {
      id: generateId(),
      eventType: 'audit.archival',
      payload: {
        ...auditRow,
        occurredAt: occurredAt.toISOString(),
      },
      status: OutboxStatus.PENDING,
      retryCount: 0,
      createdAt: occurredAt,
    };

    try {
      if (params.txClient) {
        await db.insert(auditEvents).values(auditRow);
        await db.insert(outboxEvents).values(outboxRow);
      } else {
        await db.transaction(async (tx: any) => {
          await tx.insert(auditEvents).values(auditRow);
          await tx.insert(outboxEvents).values(outboxRow);
        });
      }
    } catch (err) {
      // If transaction fails, log error so that audit failures are traceable
      this.logger.error(`Failed to record audit event '${params.action}': ${(err as Error).message}`);
      throw err;
    }

    return auditId;
  }

  /**
   * Enrich only the already selected page, using current canonical records.
   * Domain labels are platform-admin-only; an audit reader is not implicitly
   * granted domain access. Match exact event and type, including legacy rows.
   * Use numbers alone for medical, laboratory, forensic and court targets.
   */
  private async canonicalLabels(rows:AuditEventItem[],isPlatformAdmin:boolean):Promise<AuditEventItem[]>{
    if(!isPlatformAdmin)return rows;
    const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const ids=[...new Set(rows.filter(r=>!r.resourceDisplayName&&r.eventId&&r.resourceId&&uuid.test(r.resourceId)).map(r=>r.resourceId!.toLowerCase()))];
    if(!ids.length)return rows;
    const [labels, roleRows, unitRows] = await Promise.all([
      this.databaseService.client.select({
        id:resources.id,eventId:resources.eventId,type:resources.resourceType,
        label:sql<string|null>`case ${resources.resourceType}
          when 'person' then nullif(concat_ws(' · ', ${persons.identifier},${persons.displayName}),'')
          when 'organisation' then nullif(concat_ws(' · ',${organisations.identifier},${organisations.name}),'')
          when 'location' then nullif(concat_ws(' · ',${locations.identifier},${locations.name}),'')
          when 'vehicle' then nullif(concat_ws(' · ',${vehicles.identifier},${vehicles.label}),'')
          when 'device' then nullif(concat_ws(' · ',${devices.identifier},${devices.label}),'')
          when 'licence' then nullif(concat_ws(' · ',${licences.identifier},${licences.title}),'')
          when 'incident' then nullif(concat_ws(' · ',${incidents.incidentNumber},${incidents.title}),'')
          when 'case' then nullif(concat_ws(' · ',${cases.caseNumber},${cases.title}),'')
          when 'evidence' then nullif(concat_ws(' · ',${evidence.evidenceNumber},${evidence.title}),'')
          when 'operational_task' then nullif(concat_ws(' · ',${operationalTasks.taskNumber},${operationalTasks.title}),'')
          when 'document' then ${documents.documentNumber}
          when 'medical_encounter' then ${medicalEncounters.medicalNumber}
          when 'lab_analysis' then ${labAnalyses.analysisNumber}
          when 'forensic_analysis' then ${forensicAnalyses.analysisNumber}
          when 'court_case' then ${courtCases.courtCaseNumber}
          else null end`,
      }).from(resources)
        .leftJoin(persons,eq(persons.id,resources.id)).leftJoin(organisations,eq(organisations.id,resources.id))
        .leftJoin(locations,eq(locations.id,resources.id)).leftJoin(vehicles,eq(vehicles.id,resources.id))
        .leftJoin(devices,eq(devices.id,resources.id)).leftJoin(licences,eq(licences.id,resources.id))
        .leftJoin(incidents,eq(incidents.id,resources.id)).leftJoin(cases,eq(cases.id,resources.id))
        .leftJoin(evidence,eq(evidence.id,resources.id)).leftJoin(operationalTasks,eq(operationalTasks.id,resources.id))
        .leftJoin(documents,eq(documents.id,resources.id)).leftJoin(medicalEncounters,eq(medicalEncounters.id,resources.id))
        .leftJoin(labAnalyses,eq(labAnalyses.id,resources.id)).leftJoin(forensicAnalyses,eq(forensicAnalyses.id,resources.id))
        .leftJoin(courtCases,eq(courtCases.id,resources.id)).where(inArray(resources.id,ids)),
      this.databaseService.client.select({ id: roles.id, eventId: roles.eventId, name: roles.name, slug: roles.slug })
        .from(roles).where(inArray(roles.id, ids)),
      this.databaseService.client.select({ id: organizationalUnits.id, eventId: organizationalUnits.eventId, name: organizationalUnits.name, slug: organizationalUnits.slug })
        .from(organizationalUnits).where(inArray(organizationalUnits.id, ids)),
    ]);
    const byId=new Map(labels.map(row=>[row.id,row]));
    const rolesById=new Map(roleRows.map(row=>[row.id,row]));
    const unitsById=new Map(unitRows.map(row=>[row.id,row]));
    return rows.map(row=>{
      const metaName = typeof row.metadata?.name === 'string' && row.metadata.name.trim()
        ? row.metadata.name.trim()
        : typeof row.metadata?.unitName === 'string' && row.metadata.unitName.trim()
          ? row.metadata.unitName.trim()
          : typeof row.metadata?.roleName === 'string' && row.metadata.roleName.trim()
            ? row.metadata.roleName.trim()
            : typeof row.metadata?.title === 'string' && row.metadata.title.trim()
              ? row.metadata.title.trim()
              : null;
      if(row.resourceDisplayName||!row.resourceId||!row.eventId)return row;
      const lowerId = row.resourceId.toLowerCase();
      if (row.resourceType === 'role') {
        const roleRow = rolesById.get(lowerId);
        if (roleRow && roleRow.eventId === row.eventId) {
          return {
            ...row,
            resourceDisplayName: roleRow.name,
            ...(metaName && metaName !== roleRow.name ? { historicalResourceLabel: metaName } : {}),
          };
        }
      }
      if (row.resourceType === 'unit' || row.resourceType === 'organizational_unit') {
        const unitRow = unitsById.get(lowerId);
        if (unitRow && unitRow.eventId === row.eventId) {
          return {
            ...row,
            resourceDisplayName: unitRow.name,
            ...(metaName && metaName !== unitRow.name ? { historicalResourceLabel: metaName } : {}),
          };
        }
      }
      const label=byId.get(lowerId);
      if (label?.eventId===row.eventId&&label.type===row.resourceType&&label.label) {
        return {
          ...row,
          resourceDisplayName: label.label,
          ...(metaName && metaName !== label.label ? { historicalResourceLabel: metaName } : {}),
        };
      }
      return metaName ? { ...row, historicalResourceLabel: metaName } : row;
    });
  }

  /**
   * Read-only query method for the Admin Audit API.
   * Paginated, structured filtering.
   */
  async list(filters: AuditQueryFilters, isPlatformAdmin = false): Promise<AuditListResponse> {
    const db = this.databaseService.client;
    const page = Math.max(1, filters.page ?? 1);
    const limit = Math.min(100, Math.max(1, filters.limit ?? 20));
    const offset = (page - 1) * limit;

    const conditions = [visibleAuditActions(isPlatformAdmin)];

    if (filters.eventId) {
      conditions.push(eq(auditEvents.eventId, filters.eventId));
    }
    if (filters.actorUserId) {
      conditions.push(eq(auditEvents.actorUserId, filters.actorUserId));
    }
    if (filters.action) {
      conditions.push(eq(auditEvents.action, filters.action));
    }
    if (filters.category) {
      conditions.push(eq(auditEvents.category, filters.category));
    }
    if (filters.resourceType) {
      conditions.push(eq(auditEvents.resourceType, filters.resourceType));
    }
    if (filters.resourceId) {
      conditions.push(eq(auditEvents.resourceId, filters.resourceId));
    }
    if (filters.q?.trim()) {
      const term=filters.q.trim();
      // Literal substring matching: parameterized, no user-controlled ILIKE wildcards.
      // Applied before paging, to the full authorized audit history.
      conditions.push(or(
        sql`strpos(lower(${auditEvents.action}), lower(${term})) > 0`,
        sql`strpos(lower(${auditEvents.category}), lower(${term})) > 0`,
        sql`strpos(lower(coalesce(${auditEvents.resourceId}, '')), lower(${term})) > 0`,
        sql`strpos(lower(coalesce(${auditEvents.actorUserId}::text, '')), lower(${term})) > 0`,
        sql`strpos(lower(coalesce(${auditEvents.ipAddress}, '')), lower(${term})) > 0`,
        sql`strpos(lower(coalesce(${actorAccount.displayName}, '')), lower(${term})) > 0`,
        sql`strpos(lower(coalesce(${targetAccount.displayName}, '')), lower(${term})) > 0`,
      )!);
    }
    if (filters.outcome) {
      conditions.push(eq(auditEvents.outcome, filters.outcome));
    }
    if (filters.from) {
      conditions.push(gte(auditEvents.occurredAt, new Date(filters.from)));
    }
    if (filters.to) {
      conditions.push(lte(auditEvents.occurredAt, new Date(filters.to)));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [totalResult] = await db
      .select({ count: count() })
      .from(auditEvents)
      .leftJoin(actorAccount,actorJoin).leftJoin(targetAccount,targetJoin)
      .where(whereClause);

    const total = totalResult ? Number(totalResult.count) : 0;

    const rows = await db
      .select({row:auditEvents,liveEventId:liveEventIdExpression,exerciseName:historicalExerciseName,actorDisplayName:actorAccount.displayName,resourceDisplayName:targetAccount.displayName})
      .from(auditEvents)
      .leftJoin(actorAccount,actorJoin).leftJoin(targetAccount,targetJoin)
      .where(whereClause)
      .orderBy(desc(auditEvents.occurredAt),desc(auditEvents.id))
      .limit(limit)
      .offset(offset);

    const items: AuditEventItem[] = rows.map(({row:r,liveEventId,exerciseName,actorDisplayName,resourceDisplayName}) => ({
      actorDisplayName,resourceDisplayName,
      id: r.id,
      occurredAt: r.occurredAt.toISOString(),
      actorUserId: r.actorUserId,
      actorType: r.actorType,
      eventId:liveEventId,
      ...(isPlatformAdmin?{originalEventId:r.eventId,exerciseName}:{}),
      action: r.action,
      category: r.category,
      resourceType: r.resourceType,
      resourceId: r.resourceId,
      outcome: r.outcome,
      ipAddress: r.ipAddress,
      userAgent: r.userAgent,
      requestId: r.requestId,
      metadata: (r.metadata as Record<string, unknown>) || {},
      changes: (r.changes as Record<string, unknown>) || null,
    }));

    return {
      items:await this.canonicalLabels(items,isPlatformAdmin),
      total,
      page,
      limit,
    };
  }

  /**
   * Retrieves a single audit event by ID.
   */
  async getById(id: string, isPlatformAdmin = false): Promise<AuditEventItem | null> {
    const db = this.databaseService.client;
    const [result] = await db
      .select({row:auditEvents,liveEventId:liveEventIdExpression,exerciseName:historicalExerciseName,actorDisplayName:actorAccount.displayName,resourceDisplayName:targetAccount.displayName})
      .from(auditEvents)
      .leftJoin(actorAccount,actorJoin).leftJoin(targetAccount,targetJoin)
      .where(and(eq(auditEvents.id, id), visibleAuditActions(isPlatformAdmin)))
      .limit(1);

    if (!result) return null;
    const {row,liveEventId,exerciseName,actorDisplayName,resourceDisplayName}=result;
    const item:AuditEventItem = {
      actorDisplayName,resourceDisplayName,
      id: row.id,
      occurredAt: row.occurredAt.toISOString(),
      actorUserId: row.actorUserId,
      actorType: row.actorType,
      eventId:liveEventId,
      ...(isPlatformAdmin?{originalEventId:row.eventId,exerciseName}:{}),
      action: row.action,
      category: row.category,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      outcome: row.outcome,
      ipAddress: row.ipAddress,
      userAgent: row.userAgent,
      requestId: row.requestId,
      metadata: (row.metadata as Record<string, unknown>) || {},
      changes: (row.changes as Record<string, unknown>) || null,
    };
    return (await this.canonicalLabels([item],isPlatformAdmin))[0]??null;
  }
}
