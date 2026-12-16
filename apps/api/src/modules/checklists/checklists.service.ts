import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { AuthorizationService } from '../authorization/authorization.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/session.service.js';
import {
  auditEvents,
  eventMemberships,
  events,
  evidence,
  forensicAnalyses,
  labAnalyses,
  MembershipStatus,
  membershipUnitAssignments,
  organizationalUnits,
  teamChecklistTemplates,
  users,
} from '@cyris/db';
import { generateId, Permissions } from '@cyris/shared';
import {
  buildTeamChecklistSnapshot,
  evidenceChecklistItems,
  forensicIntakeChecklistV1,
  labIntakeChecklistV1,
  type ChecklistAnswerState,
  type ChecklistEvidenceScope,
  type ChecklistExecutionsQuery,
  type ChecklistItemDefinition,
  type ChecklistKind,
  type PublishTeamChecklistTemplate,
  type ResolvedTeamChecklist,
  type TeamChecklistExecutionException,
  type TeamChecklistExecutionRecord,
  type TeamChecklistSnapshot,
  type TeamChecklistSubmission,
  type TeamChecklistTemplateResponse,
} from '@cyris/contracts';

function normalizeEvidenceScope(evidenceType?: string): 'DIGITAL' | 'PHYSICAL' {
  return /DIGITAL|USB|DEVICE|DISK/i.test(evidenceType ?? '') ? 'DIGITAL' : 'PHYSICAL';
}

function versionPrefix(kind: ChecklistKind): string {
  if (kind === 'LAB_INTAKE') return 'lab-intake';
  if (kind === 'FORENSIC_INTAKE') return 'forensic-intake';
  return 'collection';
}

@Injectable()
export class ChecklistsService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authorizationService: AuthorizationService,
    private readonly auditService: AuditService
  ) {}

  private get db() {
    return this.databaseService.client;
  }

  async listTemplates(
    eventId: string,
    user: AuthenticatedUser,
    kind?: ChecklistKind
  ): Promise<TeamChecklistTemplateResponse[]> {
    await this.authorizationService.assertAuthorized({
      user,
      permission: Permissions.SCENARIO_MANAGE,
      context: { eventId },
    });

    const [rows, countRows] = await Promise.all([
      this.db
        .select({
          template: teamChecklistTemplates,
          unitName: organizationalUnits.name,
          createdByName: users.displayName,
        })
        .from(teamChecklistTemplates)
        .leftJoin(organizationalUnits, eq(organizationalUnits.id, teamChecklistTemplates.unitId))
        .leftJoin(users, eq(users.id, teamChecklistTemplates.createdByUserId))
        .where(
          and(
            eq(teamChecklistTemplates.eventId, eventId),
            kind ? eq(teamChecklistTemplates.checklistKind, kind) : undefined
          )
        )
        .orderBy(
          desc(teamChecklistTemplates.isActive),
          asc(teamChecklistTemplates.checklistKind),
          sql`${teamChecklistTemplates.unitId} NULLS FIRST`,
          asc(teamChecklistTemplates.evidenceScope),
          desc(teamChecklistTemplates.version)
        ),
      this.db
        .select({
          templateId: sql<string>`coalesce(${auditEvents.metadata}->'collectionChecklist'->>'templateId', ${auditEvents.metadata}->'checklist'->>'templateId', ${auditEvents.metadata}->'intakeChecklist'->>'templateId')`,
          count: sql<number>`count(*)::int`,
        })
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.eventId, eventId),
            sql`(
              (${auditEvents.resourceType} = 'evidence' AND ${auditEvents.action} IN ('evidence.created', 'evidence.lab_received')
               AND coalesce(${auditEvents.metadata}->'collectionChecklist'->>'templateId', ${auditEvents.metadata}->'checklist'->>'templateId') IS NOT NULL)
              OR
              (${auditEvents.resourceType} = 'forensic_analysis'
               AND ${auditEvents.metadata}->'intakeChecklist'->>'templateId' IS NOT NULL)
            )`
          )
        )
        .groupBy(
          sql`coalesce(${auditEvents.metadata}->'collectionChecklist'->>'templateId', ${auditEvents.metadata}->'checklist'->>'templateId', ${auditEvents.metadata}->'intakeChecklist'->>'templateId')`
        ),
    ]);

    const executionCounts = new Map(
      countRows.filter((c) => Boolean(c.templateId)).map((c) => [c.templateId, Number(c.count) || 0])
    );

    return rows.map((row) => ({
      id: row.template.id,
      eventId: row.template.eventId,
      unitId: row.template.unitId ?? null,
      unitName: row.unitName ?? null,
      checklistKind: row.template.checklistKind as ChecklistKind,
      evidenceScope: row.template.evidenceScope as ChecklistEvidenceScope,
      version: row.template.version,
      versionCode: row.template.versionCode,
      title: row.template.title,
      items: row.template.items,
      isActive: row.template.isActive,
      executionCount: executionCounts.get(row.template.id) ?? 0,
      createdByUserId: row.template.createdByUserId ?? null,
      createdByName: row.createdByName ?? null,
      createdAt: row.template.createdAt.toISOString(),
    }));
  }

  async listExecutions(
    eventId: string,
    user: AuthenticatedUser,
    query: ChecklistExecutionsQuery
  ): Promise<TeamChecklistExecutionRecord[]> {
    await this.authorizationService.assertAuthorized({
      user,
      permission: Permissions.SCENARIO_MANAGE,
      context: { eventId },
    });

    const kindCondition =
      query.kind === 'EVIDENCE_COLLECTION'
        ? sql`${auditEvents.resourceType} = 'evidence' AND ${auditEvents.action} = 'evidence.created' AND ${auditEvents.metadata}->'collectionChecklist' IS NOT NULL`
        : query.kind === 'LAB_INTAKE'
          ? sql`${auditEvents.resourceType} = 'evidence' AND ${auditEvents.action} = 'evidence.lab_received' AND ${auditEvents.metadata}->'checklist' IS NOT NULL`
          : query.kind === 'FORENSIC_INTAKE'
            ? sql`${auditEvents.resourceType} = 'forensic_analysis' AND ${auditEvents.metadata}->'intakeChecklist' IS NOT NULL`
            : sql`(
                (${auditEvents.resourceType} = 'evidence' AND ${auditEvents.action} = 'evidence.created' AND ${auditEvents.metadata}->'collectionChecklist' IS NOT NULL)
                OR
                (${auditEvents.resourceType} = 'evidence' AND ${auditEvents.action} = 'evidence.lab_received' AND ${auditEvents.metadata}->'checklist' IS NOT NULL)
                OR
                (${auditEvents.resourceType} = 'forensic_analysis' AND ${auditEvents.metadata}->'intakeChecklist' IS NOT NULL)
              )`;

    const rows = await this.db
      .select({
        id: auditEvents.id,
        action: auditEvents.action,
        occurredAt: auditEvents.occurredAt,
        actorUserId: auditEvents.actorUserId,
        resourceType: auditEvents.resourceType,
        resourceId: auditEvents.resourceId,
        metadata: auditEvents.metadata,
      })
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.eventId, eventId),
          kindCondition,
          query.templateId
            ? sql`coalesce(${auditEvents.metadata}->'collectionChecklist'->>'templateId', ${auditEvents.metadata}->'checklist'->>'templateId', ${auditEvents.metadata}->'intakeChecklist'->>'templateId') = ${query.templateId}`
            : undefined
        )
      )
      .orderBy(desc(auditEvents.occurredAt), desc(auditEvents.id))
      .limit(query.limit ?? 50);

    if (rows.length === 0) return [];

    const evidenceIds = [
      ...new Set(
        rows
          .filter((r) => r.resourceType === 'evidence')
          .map((r) => r.resourceId)
          .filter((id): id is string => Boolean(id))
      ),
    ];
    const forensicIds = [
      ...new Set(
        rows
          .filter((r) => r.resourceType === 'forensic_analysis')
          .map((r) => r.resourceId)
          .filter((id): id is string => Boolean(id))
      ),
    ];
    const actorIds = [...new Set(rows.map((r) => r.actorUserId).filter((id): id is string => Boolean(id)))];
    const analysisIds = [
      ...new Set(
        rows
          .map((r) => {
            const meta = r.metadata as Record<string, unknown> | null;
            return typeof meta?.analysisId === 'string' ? meta.analysisId : null;
          })
          .filter((id): id is string => Boolean(id))
      ),
    ];

    const [evidenceRows, analysisRows, forensicRows, actorRows] = await Promise.all([
      evidenceIds.length > 0
        ? this.db
            .select({
              id: evidence.id,
              evidenceNumber: evidence.evidenceNumber,
              title: evidence.title,
            })
            .from(evidence)
            .where(inArray(evidence.id, evidenceIds))
        : Promise.resolve([]),
      analysisIds.length > 0
        ? this.db
            .select({
              id: labAnalyses.id,
              analysisNumber: labAnalyses.analysisNumber,
            })
            .from(labAnalyses)
            .where(inArray(labAnalyses.id, analysisIds))
        : Promise.resolve([]),
      forensicIds.length > 0
        ? this.db
            .select({
              id: forensicAnalyses.id,
              analysisNumber: forensicAnalyses.analysisNumber,
              analysisType: forensicAnalyses.analysisType,
            })
            .from(forensicAnalyses)
            .where(inArray(forensicAnalyses.id, forensicIds))
        : Promise.resolve([]),
      actorIds.length > 0
        ? this.db
            .select({
              id: users.id,
              displayName: users.displayName,
            })
            .from(users)
            .where(inArray(users.id, actorIds))
        : Promise.resolve([]),
    ]);

    const evidenceMap = new Map(evidenceRows.map((e) => [e.id, e]));
    const analysisMap = new Map(analysisRows.map((a) => [a.id, a.analysisNumber]));
    const forensicMap = new Map(forensicRows.map((f) => [f.id, f]));
    const actorMap = new Map(actorRows.map((u) => [u.id, u.displayName]));

    return rows.map((row) => {
      const meta = (row.metadata as Record<string, unknown> | null) ?? {};
      const checklistKind: ChecklistKind =
        row.resourceType === 'forensic_analysis'
          ? 'FORENSIC_INTAKE'
          : row.action === 'evidence.lab_received'
            ? 'LAB_INTAKE'
            : 'EVIDENCE_COLLECTION';
      const raw = (
        checklistKind === 'FORENSIC_INTAKE'
          ? meta.intakeChecklist
          : checklistKind === 'LAB_INTAKE'
            ? meta.checklist
            : meta.collectionChecklist
      ) as Record<string, unknown> | undefined;
      const answers = Array.isArray(raw?.answers)
        ? (raw.answers as Array<Record<string, unknown>>)
        : [];
      let doneCount = 0;
      let notDoneCount = 0;
      let notApplicableCount = 0;
      const exceptions: TeamChecklistExecutionException[] = [];

      for (const ans of answers) {
        const state = ans.state as ChecklistAnswerState | undefined;
        if (state === 'DONE') {
          doneCount += 1;
        } else {
          if (state === 'NOT_DONE') notDoneCount += 1;
          else if (state === 'NOT_APPLICABLE') notApplicableCount += 1;
          exceptions.push({
            id: String(ans.id ?? ''),
            cs: String(ans.cs ?? ans.en ?? ''),
            en: String(ans.en ?? ans.cs ?? ''),
            ...(typeof ans.de === 'string' && ans.de ? { de: ans.de } : {}),
            ...(typeof ans.pl === 'string' && ans.pl ? { pl: ans.pl } : {}),
            state: state === 'NOT_APPLICABLE' ? 'NOT_APPLICABLE' : 'NOT_DONE',
            ...(typeof ans.note === 'string' && ans.note ? { note: ans.note } : {}),
          });
        }
      }

      const ev = row.resourceType === 'evidence' && row.resourceId ? evidenceMap.get(row.resourceId) : undefined;
      const fa =
        row.resourceType === 'forensic_analysis' && row.resourceId
          ? forensicMap.get(row.resourceId)
          : undefined;
      const analysisId =
        row.resourceType === 'forensic_analysis'
          ? (row.resourceId ?? null)
          : typeof meta.analysisId === 'string'
            ? meta.analysisId
            : null;

      return {
        auditEventId: row.id,
        checklistKind,
        recordedAt:
          typeof raw?.recordedAt === 'string' && raw.recordedAt
            ? raw.recordedAt
            : row.occurredAt.toISOString(),
        actorUserId: row.actorUserId ?? null,
        actorName: row.actorUserId ? (actorMap.get(row.actorUserId) ?? null) : null,
        templateId: typeof raw?.templateId === 'string' ? raw.templateId : null,
        templateTitle: typeof raw?.templateTitle === 'string' ? raw.templateTitle : null,
        versionCode:
          typeof raw?.version === 'string' && raw.version
            ? raw.version
            : checklistKind === 'LAB_INTAKE'
              ? 'lab-intake-v1'
              : checklistKind === 'FORENSIC_INTAKE'
                ? 'forensic-intake-v1'
                : 'collection-v1',
        resourceId: row.resourceId ?? null,
        resourceNumber:
          ev?.evidenceNumber ??
          fa?.analysisNumber ??
          (typeof meta.evidenceNumber === 'string'
            ? meta.evidenceNumber
            : typeof meta.analysisNumber === 'string'
              ? meta.analysisNumber
              : null),
        resourceTitle:
          ev?.title ??
          fa?.analysisType ??
          (typeof meta.title === 'string' ? meta.title : null),
        analysisId,
        analysisNumber: analysisId
          ? (fa?.analysisNumber ?? analysisMap.get(analysisId) ?? null)
          : null,
        doneCount,
        notDoneCount,
        notApplicableCount,
        totalCount: answers.length,
        exceptions,
      };
    });
  }

  async getActiveChecklist(
    eventId: string,
    user: AuthenticatedUser,
    params: {
      kind: ChecklistKind;
      evidenceType?: string;
      unitId?: string;
    }
  ): Promise<ResolvedTeamChecklist> {
    const [ev] = await this.db
      .select({ id: events.id })
      .from(events)
      .where(eq(events.id, eventId))
      .limit(1);
    if (!ev) {
      throw new NotFoundException(`Event '${eventId}' not found`);
    }

    const isPlatformAdmin = await this.authorizationService.authorize({
      user,
      permission: Permissions.PLATFORM_MANAGE,
    });

    const [membership] = await this.db
      .select({ id: eventMemberships.id })
      .from(eventMemberships)
      .where(
        and(
          eq(eventMemberships.eventId, eventId),
          eq(eventMemberships.userId, user.id),
          eq(eventMemberships.status, MembershipStatus.ACTIVE)
        )
      )
      .limit(1);

    if (!isPlatformAdmin && !membership) {
      throw new ForbiddenException('Active exercise membership required');
    }

    let resolvedUnitId: string | null = null;
    if (params.unitId) {
      const [unit] = await this.db
        .select({ id: organizationalUnits.id })
        .from(organizationalUnits)
        .where(
          and(
            eq(organizationalUnits.id, params.unitId),
            eq(organizationalUnits.eventId, eventId),
            isNull(organizationalUnits.archivedAt)
          )
        )
        .limit(1);
      if (!unit) {
        throw new BadRequestException('Selected team/unit was not found in this exercise');
      }
      resolvedUnitId = unit.id;
    } else if (membership) {
      const [assignedUnit] = await this.db
        .select({ unitId: organizationalUnits.id })
        .from(membershipUnitAssignments)
        .innerJoin(organizationalUnits, eq(organizationalUnits.id, membershipUnitAssignments.unitId))
        .where(
          and(
            eq(membershipUnitAssignments.membershipId, membership.id),
            eq(organizationalUnits.eventId, eventId),
            isNull(organizationalUnits.archivedAt)
          )
        )
        .orderBy(asc(organizationalUnits.name), asc(organizationalUnits.id))
        .limit(1);
      resolvedUnitId = assignedUnit?.unitId ?? null;
    }

    const specificScope: ChecklistEvidenceScope =
      params.kind === 'EVIDENCE_COLLECTION' ? normalizeEvidenceScope(params.evidenceType) : 'ALL';

    const activeRows = await this.db
      .select({
        template: teamChecklistTemplates,
        unitName: organizationalUnits.name,
      })
      .from(teamChecklistTemplates)
      .leftJoin(organizationalUnits, eq(organizationalUnits.id, teamChecklistTemplates.unitId))
      .where(
        and(
          eq(teamChecklistTemplates.eventId, eventId),
          eq(teamChecklistTemplates.checklistKind, params.kind),
          eq(teamChecklistTemplates.isActive, true)
        )
      );

    const candidates: Array<{ unitId: string | null; scope: ChecklistEvidenceScope }> = [];
    if (resolvedUnitId && params.kind === 'EVIDENCE_COLLECTION') {
      candidates.push({ unitId: resolvedUnitId, scope: specificScope });
    }
    if (resolvedUnitId) {
      candidates.push({ unitId: resolvedUnitId, scope: 'ALL' });
    }
    if (params.kind === 'EVIDENCE_COLLECTION') {
      candidates.push({ unitId: null, scope: specificScope });
    }
    candidates.push({ unitId: null, scope: 'ALL' });

    for (const candidate of candidates) {
      const matched = activeRows.find(
        (row) =>
          (row.template.unitId ?? null) === candidate.unitId &&
          row.template.evidenceScope === candidate.scope
      );
      if (matched) {
        return {
          source: 'TEMPLATE',
          templateId: matched.template.id,
          unitId: matched.template.unitId ?? null,
          unitName: matched.unitName ?? null,
          checklistKind: matched.template.checklistKind as ChecklistKind,
          evidenceScope: matched.template.evidenceScope as ChecklistEvidenceScope,
          version: matched.template.version,
          versionCode: matched.template.versionCode,
          title: matched.template.title,
          items: matched.template.items,
        };
      }
    }

    if (params.kind === 'LAB_INTAKE') {
      return {
        source: 'BUILTIN',
        templateId: null,
        unitId: null,
        unitName: null,
        checklistKind: 'LAB_INTAKE',
        evidenceScope: 'ALL',
        version: 1,
        versionCode: 'lab-intake-v1',
        title: 'Lab Sample Intake',
        items: labIntakeChecklistV1.map((item) => ({ ...item })),
      };
    }

    if (params.kind === 'FORENSIC_INTAKE') {
      return {
        source: 'BUILTIN',
        templateId: null,
        unitId: null,
        unitName: null,
        checklistKind: 'FORENSIC_INTAKE',
        evidenceScope: 'ALL',
        version: 1,
        versionCode: 'forensic-intake-v1',
        title: 'Digital Forensics Intake',
        items: forensicIntakeChecklistV1.map((item) => ({ ...item })),
      };
    }

    return {
      source: 'BUILTIN',
      templateId: null,
      unitId: null,
      unitName: null,
      checklistKind: 'EVIDENCE_COLLECTION',
      evidenceScope: specificScope,
      version: 1,
      versionCode: 'collection-v1',
      title: 'Evidence Collection',
      items: evidenceChecklistItems(params.evidenceType ?? specificScope).map((item) => ({ ...item })),
    };
  }

  async publishTemplate(
    eventId: string,
    data: PublishTeamChecklistTemplate,
    user: AuthenticatedUser
  ): Promise<TeamChecklistTemplateResponse> {
    await this.authorizationService.assertAuthorized({
      user,
      permission: Permissions.SCENARIO_MANAGE,
      context: { eventId },
    });

    const [ev] = await this.db
      .select({ id: events.id, status: events.status })
      .from(events)
      .where(eq(events.id, eventId))
      .limit(1);
    if (!ev) {
      throw new NotFoundException(`Event '${eventId}' not found`);
    }
    if (ev.status === 'ARCHIVED') {
      throw new ConflictException('Archived exercises cannot modify checklist templates');
    }

    const targetUnitId = data.unitId ?? null;
    let unitName: string | null = null;
    if (targetUnitId) {
      const [unit] = await this.db
        .select({ id: organizationalUnits.id, name: organizationalUnits.name })
        .from(organizationalUnits)
        .where(
          and(
            eq(organizationalUnits.id, targetUnitId),
            eq(organizationalUnits.eventId, eventId),
            isNull(organizationalUnits.archivedAt)
          )
        )
        .limit(1);
      if (!unit) {
        throw new BadRequestException('Selected team/unit was not found or is archived in this exercise');
      }
      unitName = unit.name;
    }

    const scope: ChecklistEvidenceScope =
      data.checklistKind === 'EVIDENCE_COLLECTION' ? data.evidenceScope : 'ALL';

    const cleanItems: ChecklistItemDefinition[] = data.items.map((item) => ({
      id: item.id.trim(),
      cs: item.cs.trim(),
      en: item.en.trim(),
      ...(item.de?.trim() ? { de: item.de.trim() } : {}),
      ...(item.pl?.trim() ? { pl: item.pl.trim() } : {}),
    }));

    return this.db.transaction(async (tx) => {
      const lockKey = `checklist:${eventId}:${targetUnitId ?? 'global'}:${data.checklistKind}:${scope}`;
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`);

      const unitCondition = targetUnitId
        ? eq(teamChecklistTemplates.unitId, targetUnitId)
        : isNull(teamChecklistTemplates.unitId);

      const [maxRow] = await tx
        .select({
          maxVersion: sql<number>`coalesce(max(${teamChecklistTemplates.version}), 0)::int`,
        })
        .from(teamChecklistTemplates)
        .where(
          and(
            eq(teamChecklistTemplates.eventId, eventId),
            unitCondition,
            eq(teamChecklistTemplates.checklistKind, data.checklistKind),
            eq(teamChecklistTemplates.evidenceScope, scope)
          )
        );

      const nextVersion = Number(maxRow?.maxVersion ?? 0) + 1;
      const versionCode = `${versionPrefix(data.checklistKind)}-v${nextVersion}`;

      await tx
        .update(teamChecklistTemplates)
        .set({ isActive: false })
        .where(
          and(
            eq(teamChecklistTemplates.eventId, eventId),
            unitCondition,
            eq(teamChecklistTemplates.checklistKind, data.checklistKind),
            eq(teamChecklistTemplates.evidenceScope, scope),
            eq(teamChecklistTemplates.isActive, true)
          )
        );

      const templateId = generateId();
      const [created] = await tx
        .insert(teamChecklistTemplates)
        .values({
          id: templateId,
          eventId,
          unitId: targetUnitId,
          checklistKind: data.checklistKind,
          evidenceScope: scope,
          version: nextVersion,
          versionCode,
          title: data.title.trim(),
          items: cleanItems,
          isActive: true,
          createdByUserId: user.id,
        })
        .returning();

      await this.auditService.record({
        action: 'exercise.checklist_template.published',
        category: 'scenario',
        eventId,
        resourceType: 'team_checklist_template',
        resourceId: created!.id,
        actorUserId: user.id,
        metadata: {
          unitId: targetUnitId,
          unitName,
          checklistKind: data.checklistKind,
          evidenceScope: scope,
          version: nextVersion,
          versionCode,
          title: created!.title,
          itemCount: cleanItems.length,
        },
        txClient: tx,
      });

      return {
        id: created!.id,
        eventId: created!.eventId,
        unitId: created!.unitId ?? null,
        unitName,
        checklistKind: created!.checklistKind as ChecklistKind,
        evidenceScope: created!.evidenceScope as ChecklistEvidenceScope,
        version: created!.version,
        versionCode: created!.versionCode,
        title: created!.title,
        items: created!.items,
        isActive: created!.isActive,
        createdByUserId: created!.createdByUserId ?? null,
        createdByName: user.displayName,
        createdAt: created!.createdAt.toISOString(),
      };
    });
  }

  async deactivateTemplate(
    eventId: string,
    templateId: string,
    user: AuthenticatedUser
  ): Promise<{ id: string; isActive: false }> {
    await this.authorizationService.assertAuthorized({
      user,
      permission: Permissions.SCENARIO_MANAGE,
      context: { eventId },
    });

    const [ev] = await this.db
      .select({ id: events.id, status: events.status })
      .from(events)
      .where(eq(events.id, eventId))
      .limit(1);
    if (!ev) {
      throw new NotFoundException(`Event '${eventId}' not found`);
    }
    if (ev.status === 'ARCHIVED') {
      throw new ConflictException('Archived exercises cannot modify checklist templates');
    }

    return this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(teamChecklistTemplates)
        .where(
          and(
            eq(teamChecklistTemplates.id, templateId),
            eq(teamChecklistTemplates.eventId, eventId)
          )
        )
        .limit(1);

      if (!existing) {
        throw new NotFoundException(`Checklist template '${templateId}' not found`);
      }

      if (existing.isActive) {
        await tx
          .update(teamChecklistTemplates)
          .set({ isActive: false })
          .where(eq(teamChecklistTemplates.id, existing.id));

        await this.auditService.record({
          action: 'exercise.checklist_template.deactivated',
          category: 'scenario',
          eventId,
          resourceType: 'team_checklist_template',
          resourceId: existing.id,
          actorUserId: user.id,
          metadata: {
            unitId: existing.unitId,
            checklistKind: existing.checklistKind,
            evidenceScope: existing.evidenceScope,
            version: existing.version,
            versionCode: existing.versionCode,
          },
          txClient: tx,
        });
      }

      return { id: existing.id, isActive: false };
    });
  }

  async buildSubmissionSnapshot(
    eventId: string,
    kind: ChecklistKind,
    submission: TeamChecklistSubmission,
    userId: string,
    recordedAt: string,
    evidenceType?: string
  ): Promise<TeamChecklistSnapshot> {
    const [template] = await this.db
      .select()
      .from(teamChecklistTemplates)
      .where(
        and(
          eq(teamChecklistTemplates.id, submission.templateId),
          eq(teamChecklistTemplates.eventId, eventId),
          eq(teamChecklistTemplates.checklistKind, kind)
        )
      )
      .limit(1);

    if (!template) {
      throw new BadRequestException('Selected checklist template does not exist for this exercise');
    }
    if (!template.isActive) {
      throw new BadRequestException('Checklist template is no longer active; reload the current checklist');
    }
    if (
      kind === 'EVIDENCE_COLLECTION' &&
      template.evidenceScope !== 'ALL' &&
      template.evidenceScope !== normalizeEvidenceScope(evidenceType)
    ) {
      throw new BadRequestException('Checklist template does not apply to this evidence type');
    }

    const snapshot = buildTeamChecklistSnapshot({
      template: {
        id: template.id,
        versionCode: template.versionCode,
        title: template.title,
        items: template.items,
      },
      submission,
      recordedBy: userId,
      recordedAt,
      ...(evidenceType ? { evidenceType } : {}),
    });

    if (!snapshot) {
      throw new BadRequestException(
        'Checklist must match the active template version with complete answers and reasons for exceptions'
      );
    }

    return snapshot;
  }
}
