import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import { eq, and, desc, count, inArray, notInArray, sql, isNull, isNotNull, or, gt } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { ResourceService } from '../resources/resource.service.js';
import { ResourceAccessService } from '../resources/resource-access.service.js';
import { IdentifierAllocatorService } from '../resources/identifier-allocator.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ActivityService } from '../resources/activity.service.js';
import { SearchIndexerService } from '../search/search-indexer.service.js';
import type { AuthenticatedUser } from '../auth/session.service.js';
import {
  operationalTasks,
  resources,
  type ResourceVisibilityValue,
  users,
  organizationalUnits,
  eventMemberships,
  resourceRelationships,
  labAnalyses,forensicAnalyses,medicalEncounters,
  membershipUnitAssignments,
  previewTeamAccounts,
  MembershipStatus,
  UserStatus,
} from '@cyris/db';
import { generateId, normalizeSearchText, Permissions, type PermissionKey } from '@cyris/shared';
import type {
  OperationalTaskItem,
  OperationalTaskDetail,
  TaskAssignmentOptions,
  TaskAction,
  CreateOperationalTaskRequest,
  UpdateOperationalTaskRequest,
  AssignOperationalTaskRequest,
  AcknowledgeOperationalTaskRequest,
  StartOperationalTaskRequest,
  BlockOperationalTaskRequest,
  CompleteOperationalTaskRequest,
  CancelOperationalTaskRequest,
  ReopenOperationalTaskRequest,
  TaskQueryFilters,
  MyWorkQuery,
  MyWorkResponse,
  MyWorkItem,
} from '@cyris/contracts';
import { NotificationsService } from '../notifications/notifications.service.js';
import { AuthorizationService } from '../authorization/authorization.service.js';
import { isActionableMyWorkItem, isMyWorkItemOverdue, isMyWorkViewAllowed, sortAndPaginateMyWork } from './my-work.js';
import { DisruptionsService } from '../disruptions/disruptions.service.js';
import { listCourtWork } from '../court/court-work.js';
import { AnalysisReportRevisionsService } from '../laboratory/analysis-report-revisions.service.js';

@Injectable()
export class TasksService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly resourceService: ResourceService,
    private readonly resourceAccessService: ResourceAccessService,
    private readonly identifierAllocator: IdentifierAllocatorService,
    private readonly auditService: AuditService,
    private readonly activityService: ActivityService,
    private readonly searchIndexer: SearchIndexerService,
    private readonly notificationsService: NotificationsService,
    private readonly authorizationService: AuthorizationService,
    private readonly disruptionsService: DisruptionsService,
    @Optional() private readonly reportRevisions?: AnalysisReportRevisionsService
  ) {}

  private get db() {
    return this.databaseService.client;
  }

  /**
   * Creates a new operational task.
   * Registered as a first-class event resource (resources.id === operational_tasks.id).
   */
  async createTask(
    eventId: string,
    dto: CreateOperationalTaskRequest,
    user: AuthenticatedUser
  ): Promise<OperationalTaskItem> {
    await this.authorizationService.assertAuthorized({
      user, permission: Permissions.TASK_CREATE,
      context: { eventId, unitId: dto.owningUnitId || dto.assignedUnitId },
    });
    await this.validateAssignmentTargets(eventId, dto.owningUnitId);
    if (dto.assignedUnitId || dto.assignedUserId) {
      await this.authorizationService.assertAuthorized({
        user, permission: Permissions.TASK_ASSIGN,
        context: { eventId, unitId: dto.assignedUnitId },
      });
    }
    if (dto.sourceResourceId && !await this.canReadLinkedResource(eventId, dto.sourceResourceId, user)) {
      throw new ForbiddenException('Source resource is not accessible in this exercise');
    }
    await this.disruptionsService.assertTaskWriteAllowed(eventId, user, dto.assignedUnitId);
    await this.validateAssignmentTargets(eventId, dto.assignedUnitId, dto.assignedUserId);
    const taskId = generateId();

    const result = await this.db.transaction(async (tx) => {
      // 0. Optional balanced auto-assignment inside unit lock
      let resolvedAssignedUserId = dto.assignedUserId || null;
      const autoAssigned = Boolean(dto.autoAssign && dto.assignedUnitId && !resolvedAssignedUserId);
      if (autoAssigned && dto.assignedUnitId) {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`task-assign:${eventId}:${dto.assignedUnitId}`}))`);
        resolvedAssignedUserId = await this.selectAutoAssignee(eventId, dto.assignedUnitId, tx);
      }

      // 1. Concurrency-safe identifier allocation: TASK-0001
      const taskNumber = await this.identifierAllocator.allocate(
        eventId,
        'TASK',
        'TASK',
        tx
      );

      // 2. Base resource registration
      await this.resourceService.registerResource(eventId, 'operational_task', {
        id: taskId,
        visibility: dto.visibility as ResourceVisibilityValue,
        owningUnitId: dto.owningUnitId || dto.assignedUnitId || null,
        ownerUserId: user.id,
        txClient: tx,
      });

      // 3. Insert domain operational task
      const [created] = await tx
        .insert(operationalTasks)
        .values({
          id: taskId,
          eventId,
          taskNumber,
          title: dto.title,
          description: dto.description || null,
          status: 'OPEN',
          priority: dto.priority || 'NORMAL',
          owningUnitId: dto.owningUnitId || dto.assignedUnitId || null,
          assignedUnitId: dto.assignedUnitId || null,
          assignedUserId: resolvedAssignedUserId,
          sourceType: dto.sourceType || 'MANUAL',
          sourceResourceId: dto.sourceResourceId || null,
          dueAt: dto.dueAt ? new Date(dto.dueAt) : null,
          createdByUserId: user.id,
        })
        .returning();

      // 4. Link relationship to source if specified
      if (dto.sourceResourceId) {
        await this.resourceService.createRelationship({
          eventId,
          sourceResourceId: dto.sourceResourceId,
          targetResourceId: taskId,
          relationshipType: 'GENERATED_TASK',
          createdByUserId: user.id,
          metadata: { taskNumber },
          txClient: tx,
        });
      }

      // 5. Audit
      await this.auditService.record({
        action: 'task.created',
        category: 'tasks',
        eventId,
        resourceType: 'operational_task',
        resourceId: taskId,
        actorUserId: user.id,
        metadata: {
          taskNumber,
          title: dto.title,
          priority: dto.priority,
          assignedUnitId: dto.assignedUnitId,
          assignedUserId: resolvedAssignedUserId,
          autoAssigned: autoAssigned && Boolean(resolvedAssignedUserId),
          sourceType: dto.sourceType,
          sourceResourceId: dto.sourceResourceId,
        },
        txClient: tx,
      });

      // 6. Activity Timeline
      await this.activityService.recordActivity(
        {
          eventId,
          resourceId: taskId,
          activityType: 'task.created',
          actorUserId: user.id,
          title: `Task Created: ${taskNumber} — ${dto.title}`,
          summary: `Priority: ${dto.priority || 'NORMAL'} | Source: ${dto.sourceType || 'MANUAL'}`,
        },
        tx
      );

      // 7. Search index outbox event
      await this.searchIndexer.emitSearchUpsert('operational_task', taskId, tx);


      return this.mapTaskItem(created!, {
        visibility: dto.visibility,
        ownerUserId: user.id,
      });
    });

    const notifyUserId = result.assignedUserId ?? null;
    if (notifyUserId) {
      await this.notificationsService.emit({
        userId: notifyUserId,
        eventId,
        type: 'TASK_ASSIGNED',
        severity: 'ACTION',
        templateKey: 'task.assigned',
        templateParams: {
          taskNumber: result.taskNumber,
          title: dto.title,
        },
        resourceId: taskId,
        actionUrl: `/events/${eventId}/tasks/${taskId}`,
        sourceEventId: `task-assign-${taskId}-${notifyUserId}`,
      });
    }
    return result;
  }

  async updateTask(taskId: string, dto: UpdateOperationalTaskRequest, user: AuthenticatedUser, expectedEventId?: string): Promise<OperationalTaskDetail> {
    return this.mutateTask(taskId, user, expectedEventId, Permissions.TASK_UPDATE, async () => ({
      action: 'task.updated',
      updates: {
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
        ...(dto.dueAt !== undefined ? { dueAt: dto.dueAt ? new Date(dto.dueAt) : null } : {}),
      },
      metadata: { fields: Object.keys(dto) },
    }));
  }

  async assignTask(taskId: string, dto: AssignOperationalTaskRequest, user: AuthenticatedUser, expectedEventId?: string): Promise<OperationalTaskDetail> {
    let changed = false;
    const result = await this.mutateTask(taskId, user, expectedEventId, Permissions.TASK_ASSIGN, async (existing) => {
      await this.validateAssignmentTargets(existing.eventId, dto.assignedUnitId, dto.assignedUserId);
      if (dto.assignedUnitId || dto.assignedUserId) {
        await this.authorizationService.assertAuthorized({ user, permission: Permissions.TASK_ASSIGN,
          context: { eventId: existing.eventId, unitId: dto.assignedUnitId ?? undefined } });
      }
      const assignedUnitId = dto.assignedUnitId ?? null;
      const assignedUserId = dto.assignedUserId ?? null;
      changed = existing.assignedUnitId !== assignedUnitId || existing.assignedUserId !== assignedUserId;
      return {
        action: 'task.assigned', noOp: !changed,
        updates: { assignedUnitId, assignedUserId },
        title: `Task Assigned: ${existing.taskNumber}`, summary: dto.notes,
        metadata: { assignedUnitId, assignedUserId, notes: dto.notes },
      };
    });
    if (changed && dto.assignedUserId) {
      await this.notificationsService.emit({
        userId: dto.assignedUserId, eventId: result.eventId, type: 'TASK_ASSIGNED', severity: 'ACTION',
        templateKey: 'task.assigned', templateParams: { taskNumber: result.taskNumber, title: result.title },
        resourceId: taskId, actionUrl: `/events/${result.eventId}/tasks/${taskId}`,
        sourceEventId: `task-assign-${taskId}-${dto.assignedUserId}-${result.updatedAt}`,
      });
    }
    return result;
  }

  async listAssignmentOptions(eventId: string, taskId: string, user: AuthenticatedUser): Promise<TaskAssignmentOptions> {
    const [task] = await this.db
      .select({ assignedUnitId: operationalTasks.assignedUnitId })
      .from(operationalTasks)
      .innerJoin(resources, eq(resources.id, operationalTasks.id))
      .where(and(
        eq(operationalTasks.id, taskId),
        eq(operationalTasks.eventId, eventId),
        eq(resources.eventId, eventId),
        eq(resources.resourceType, 'operational_task')
      ))
      .limit(1);
    if (!task) throw new NotFoundException('Task not found in this event');

    const permissions = await this.resourceAccessService.canAccessResourcePermissions(user, taskId, [
      Permissions.TASK_READ,
      Permissions.TASK_ASSIGN,
    ]);
    if (!permissions.has(Permissions.TASK_READ)) throw new NotFoundException('Task not found in this event');
    if (!permissions.has(Permissions.TASK_ASSIGN)) {
      throw new ForbiddenException('You do not have permission to change this task assignment');
    }
    await this.disruptionsService.assertTaskWriteAllowed(eventId, user, task.assignedUnitId);

    const [canAssignWithoutUnit, activeUnits] = await Promise.all([
      this.authorizationService.authorize({ user, permission: Permissions.TASK_ASSIGN, context: { eventId } }),
      this.db.select({ id: organizationalUnits.id, name: organizationalUnits.name })
        .from(organizationalUnits)
        .where(this.activeTaskUnits(eventId))
        .orderBy(organizationalUnits.name, organizationalUnits.id),
    ]);
    const allowed = canAssignWithoutUnit ? [] : await Promise.all(activeUnits.map(({ id }) =>
      this.authorizationService.authorize({ user, permission: Permissions.TASK_ASSIGN, context: { eventId, unitId: id } })
    ));
    const units = canAssignWithoutUnit ? activeUnits : activeUnits.filter((_, index) => allowed[index]);
    if (!canAssignWithoutUnit && units.length === 0) {
      return { units, assignees: [], canAssignWithoutUnit };
    }

    const unitIds = units.map(({ id }) => id);
    const candidates = await this.db
      .select({ id: users.id, displayName: users.displayName, unitId: membershipUnitAssignments.unitId })
      .from(eventMemberships)
      .innerJoin(users, eq(users.id, eventMemberships.userId))
      .leftJoin(membershipUnitAssignments, and(
        eq(membershipUnitAssignments.membershipId, eventMemberships.id),
        unitIds.length > 0 ? inArray(membershipUnitAssignments.unitId, unitIds) : sql`false`
      ))
      .where(and(
        this.activeTaskAssignees(eventId),
        canAssignWithoutUnit ? undefined : isNotNull(membershipUnitAssignments.unitId)
      ))
      .orderBy(users.displayName, users.id, membershipUnitAssignments.unitId);
    const assignees = new Map<string, TaskAssignmentOptions['assignees'][number]>();
    for (const { id, displayName, unitId } of candidates) {
      const assignee = assignees.get(id) ?? { id, displayName, unitIds: [] };
      if (unitId) assignee.unitIds.push(unitId);
      assignees.set(id, assignee);
    }
    return { units, assignees: [...assignees.values()], canAssignWithoutUnit };
  }

  async acknowledgeTask(taskId: string, dto: AcknowledgeOperationalTaskRequest, user: AuthenticatedUser, expectedEventId?: string): Promise<OperationalTaskDetail> {
    return this.mutateTask(taskId, user, expectedEventId, Permissions.TASK_ACKNOWLEDGE, async (existing) => {
      this.assertTaskActive(existing, 'acknowledge');
      return { action: 'task.acknowledged', noOp: existing.status !== 'OPEN',
        updates: { status: 'ACKNOWLEDGED', acknowledgedAt: new Date() },
        title: `Task Acknowledged: ${existing.taskNumber}`, summary: dto.notes,
        metadata: { notes: dto.notes } };
    });
  }

  async startTask(taskId: string, dto: StartOperationalTaskRequest, user: AuthenticatedUser, expectedEventId?: string): Promise<OperationalTaskDetail> {
    return this.mutateTask(taskId, user, expectedEventId, Permissions.TASK_WORK, async (existing) => {
      this.assertTaskActive(existing, 'start');
      return { action: 'task.started', noOp: existing.status === 'IN_PROGRESS',
        updates: { status: 'IN_PROGRESS', startedAt: existing.startedAt ?? new Date(), blockedReason: null },
        title: `Task In Progress: ${existing.taskNumber}`, summary: dto.notes,
        metadata: { notes: dto.notes } };
    });
  }

  async blockTask(taskId: string, dto: BlockOperationalTaskRequest, user: AuthenticatedUser, expectedEventId?: string): Promise<OperationalTaskDetail> {
    return this.mutateTask(taskId, user, expectedEventId, Permissions.TASK_WORK, async (existing) => {
      this.assertTaskActive(existing, 'block');
      return { action: 'task.blocked', noOp: existing.status === 'BLOCKED' && existing.blockedReason === dto.reason,
        updates: { status: 'BLOCKED', blockedReason: dto.reason },
        title: `Task Blocked: ${existing.taskNumber}`, summary: dto.reason,
        metadata: { reason: dto.reason } };
    });
  }

  async completeTask(taskId: string, dto: CompleteOperationalTaskRequest, user: AuthenticatedUser, expectedEventId?: string): Promise<OperationalTaskDetail> {
    return this.mutateTask(taskId, user, expectedEventId, Permissions.TASK_COMPLETE, async (existing) => {
      if (existing.status === 'CANCELLED') throw new BadRequestException('Cannot complete a cancelled task. Reopen it first.');
      return { action: 'task.completed', noOp: existing.status === 'COMPLETED',
        updates: { status: 'COMPLETED', completedAt: new Date(), completionNote: dto.completionNote ?? null, blockedReason: null },
        title: `Task Completed: ${existing.taskNumber}`, summary: dto.completionNote,
        metadata: { note: dto.completionNote } };
    });
  }

  async cancelTask(taskId: string, dto: CancelOperationalTaskRequest, user: AuthenticatedUser, expectedEventId?: string): Promise<OperationalTaskDetail> {
    return this.mutateTask(taskId, user, expectedEventId, Permissions.TASK_CANCEL, async (existing) => {
      if (existing.status === 'COMPLETED') throw new BadRequestException('Cannot cancel a completed task. Reopen it first.');
      return { action: 'task.cancelled', noOp: existing.status === 'CANCELLED',
        updates: { status: 'CANCELLED', blockedReason: dto.reason },
        title: `Task Cancelled: ${existing.taskNumber}`, summary: dto.reason,
        metadata: { reason: dto.reason } };
    });
  }

  async reopenTask(taskId: string, dto: ReopenOperationalTaskRequest, user: AuthenticatedUser, expectedEventId?: string): Promise<OperationalTaskDetail> {
    return this.mutateTask(taskId, user, expectedEventId, Permissions.TASK_UPDATE, async (existing) => {
      if (!['COMPLETED', 'CANCELLED'].includes(existing.status)) throw new BadRequestException('Only a completed or cancelled task can be reopened');
      return { action: 'task.reopened',
        updates: { status: dto.newStatus ?? 'OPEN', completedAt: null, completionNote: null, blockedReason: null },
        title: `Task Reopened: ${existing.taskNumber}`, summary: dto.reason,
        metadata: { reason: dto.reason } };
    });
  }

  private assertTaskActive(task: typeof operationalTasks.$inferSelect, action: string): void {
    if (['COMPLETED', 'CANCELLED'].includes(task.status)) {
      throw new BadRequestException(`Cannot ${action} task in ${task.status} status. Reopen it first.`);
    }
  }

  /** Serialize each task transition and atomically persist state, audit and outbox.
   * Retried acknowledgement/start/completion does not regress state or duplicate audit.
   */
  private async mutateTask(
    taskId: string,
    user: AuthenticatedUser,
    expectedEventId: string | undefined,
    permission: PermissionKey,
    buildChange: (task: typeof operationalTasks.$inferSelect) => Promise<{
      action: string;
      updates: Partial<typeof operationalTasks.$inferInsert>;
      noOp?: boolean;
      title?: string;
      summary?: string | null;
      metadata?: Record<string, unknown>;
    }>,
  ): Promise<OperationalTaskDetail> {
    await this.db.transaction(async (tx) => {
      const [existing] = await tx.select().from(operationalTasks)
        .where(and(eq(operationalTasks.id, taskId), expectedEventId ? eq(operationalTasks.eventId, expectedEventId) : undefined))
        .limit(1).for('update');
      if (!existing) throw new NotFoundException(`Task '${taskId}' not found in this event`);
      await this.resourceAccessService.assertCanAccessResource(user, taskId, permission, tx);
      await this.disruptionsService.assertTaskWriteAllowed(existing.eventId, user, existing.assignedUnitId);
      const change = await buildChange(existing);
      if (change.noOp) return;
      const now = new Date();
      await tx.update(operationalTasks).set({ ...change.updates, updatedAt: now })
        .where(and(eq(operationalTasks.id, taskId), eq(operationalTasks.eventId, existing.eventId)));
      await this.auditService.record({
        action: change.action, category: 'tasks', eventId: existing.eventId,
        resourceType: 'operational_task', resourceId: taskId, actorUserId: user.id,
        metadata: { taskNumber: existing.taskNumber, ...change.metadata },
        changes: { previousStatus: existing.status, newStatus: change.updates.status ?? existing.status },
        txClient: tx,
      });
      if (change.title) await this.activityService.recordActivity({
        eventId: existing.eventId, resourceId: taskId, activityType: change.action,
        actorUserId: user.id, title: change.title, summary: change.summary,
      }, tx);
      await this.searchIndexer.emitSearchUpsert('operational_task', taskId, tx);
    });
    return this.getTaskDetail(taskId, user, expectedEventId);
  }

  /**
   * Retrieves single task detail with relationships and access check.
   */
  async getTaskDetail(taskId: string, user: AuthenticatedUser, expectedEventId?: string): Promise<OperationalTaskDetail> {
    await this.resourceAccessService.assertCanAccessResource(
      user,
      taskId,
      Permissions.TASK_READ
    );

    const [row] = await this.db
      .select({
        task: operationalTasks,
        resource: resources,
        owningUnit: organizationalUnits,
        createdByUser: users,
      })
      .from(operationalTasks)
      .innerJoin(resources, eq(operationalTasks.id, resources.id))
      .leftJoin(organizationalUnits, eq(operationalTasks.owningUnitId, organizationalUnits.id))
      .leftJoin(users, eq(operationalTasks.createdByUserId, users.id))
      .where(eq(operationalTasks.id, taskId))
      .limit(1);

    if (!row) {
      throw new NotFoundException(`Task '${taskId}' not found`);
    }
    if (expectedEventId && row.task.eventId !== expectedEventId) {
      throw new NotFoundException(`Task '${taskId}' not found in this event`);
    }
    await this.disruptionsService.assertTaskReadAllowed(row.task.eventId, user, row.task.assignedUnitId);

    // Resolve assigned unit/user labels and related resources in parallel
    const [assignedUnitRows, assignedUserRows, relations] = await Promise.all([
      row.task.assignedUnitId
        ? this.db
            .select({ name: organizationalUnits.name })
            .from(organizationalUnits)
            .where(eq(organizationalUnits.id, row.task.assignedUnitId))
            .limit(1)
        : Promise.resolve([]),
      row.task.assignedUserId
        ? this.db
            .select({ displayName: users.displayName })
            .from(users)
            .where(eq(users.id, row.task.assignedUserId))
            .limit(1)
        : Promise.resolve([]),
      this.db
        .select({
          rel: resourceRelationships,
          targetResource: resources,
        })
        .from(resourceRelationships)
        .innerJoin(resources, eq(resourceRelationships.targetResourceId, resources.id))
        .where(
          and(
            eq(resourceRelationships.sourceResourceId, taskId),
            isNull(resourceRelationships.removedAt),
            eq(resources.eventId, row.task.eventId)
          )
        ),
    ]);

    const assignedUnitName = assignedUnitRows[0]?.name;
    const assignedUserDisplayName = assignedUserRows[0]?.displayName;

    // Resolve source resource if any
    let sourceResource: OperationalTaskDetail['sourceResource'] = null;
    if (row.task.sourceResourceId && (await this.canReadLinkedResource(row.task.eventId, row.task.sourceResourceId, user))) {
      const [s] = await this.db
        .select({ id: resources.id, resourceType: resources.resourceType })
        .from(resources)
        .where(eq(resources.id, row.task.sourceResourceId))
        .limit(1);
      if (s) {
        const identity = (await this.resourceService.resolveIdentities([s.id])).get(s.id);
        sourceResource = { ...s, identifier: identity?.identifier, title: identity?.title };
      }
    }

    const readableRelationIds = await this.filterReadableLinkedResources(
      row.task.eventId,
      relations.map((relation) => relation.targetResource.id),
      user
    );
    const visibleRelations = relations.filter((relation) => readableRelationIds.has(relation.targetResource.id));
    return {
      availableActions: await this.availableActions(row.task, user),
      ...this.mapTaskItem(row.task, {
        visibility: row.resource.visibility,
        ownerUserId: row.resource.ownerUserId,
        owningUnitName: row.owningUnit?.name,
        assignedUnitName,
        assignedUserDisplayName,
      }),
      sourceResourceId: sourceResource?.id ?? null,
      sourceResource,
      relatedResources: visibleRelations.map((r) => ({
        id: r.targetResource.id,
        resourceType: r.targetResource.resourceType,
        relationshipType: r.rel.relationshipType,
      })),
    };
  }

  private async availableActions(task: typeof operationalTasks.$inferSelect, user: AuthenticatedUser): Promise<TaskAction[]> {
    try {
      await this.disruptionsService.assertTaskWriteAllowed(task.eventId, user, task.assignedUnitId);
    } catch (error) {
      if (error instanceof ForbiddenException) return [];
      throw error;
    }
    const candidates: Array<[PermissionKey, TaskAction[]]> = [[Permissions.TASK_ASSIGN, ['assign']]];
    if (task.status === 'COMPLETED' || task.status === 'CANCELLED') {
      candidates.push([Permissions.TASK_UPDATE, ['reopen']]);
    } else {
      if (task.status === 'OPEN') candidates.push([Permissions.TASK_ACKNOWLEDGE, ['acknowledge']]);
      const work: TaskAction[] = [];
      if (task.status !== 'IN_PROGRESS') work.push('start');
      if (task.status !== 'BLOCKED') work.push('block');
      candidates.push([Permissions.TASK_WORK, work], [Permissions.TASK_COMPLETE, ['complete']], [Permissions.TASK_CANCEL, ['cancel']]);
    }
    const granted = await this.resourceAccessService.canAccessResourcePermissions(
      user,
      task.id,
      candidates.map(([permission]) => permission)
    );
    return candidates.flatMap(([permission, actions]) => (granted.has(permission) ? actions : []));
  }

  /**
   * Lists tasks with authorization filtering.
   */
  async listTasks(
    eventId: string,
    filters: TaskQueryFilters,
    user: AuthenticatedUser
  ): Promise<OperationalTaskItem[]> {
    await this.assertModuleAccess(eventId, user, Permissions.TASK_READ);
    await this.disruptionsService.assertTaskReadAllowed(eventId, user);
    const whereConditions = [eq(operationalTasks.eventId, eventId)];

    if (filters.status) {
      whereConditions.push(eq(operationalTasks.status, filters.status));
    }
    if (filters.priority) {
      whereConditions.push(eq(operationalTasks.priority, filters.priority));
    }
    if (filters.assignedUnitId) {
      whereConditions.push(eq(operationalTasks.assignedUnitId, filters.assignedUnitId));
    }
    if (filters.assignedUserId) {
      whereConditions.push(eq(operationalTasks.assignedUserId, filters.assignedUserId));
    }
    if (filters.owningUnitId) {
      whereConditions.push(eq(operationalTasks.owningUnitId, filters.owningUnitId));
    }
    if (filters.sourceResourceId) {
      whereConditions.push(eq(operationalTasks.sourceResourceId, filters.sourceResourceId));
    }

    const rows = await this.db
      .select({
        task: operationalTasks,
        resource: resources,
      })
      .from(operationalTasks)
      .innerJoin(resources, eq(operationalTasks.id, resources.id))
      .where(and(...whereConditions))
      .orderBy(desc(operationalTasks.createdAt));

    const accessibleTaskIds = await this.resourceAccessService.filterAccessibleResourceIds(
      user,
      eventId,
      rows.map((r) => r.task.id),
      Permissions.TASK_READ
    );

    const candidateRows = rows.filter((r) => accessibleTaskIds.has(r.task.id));
    const distinctAssignedUnits = Array.from(
      new Set(
        candidateRows
          .map((r) => r.task.assignedUnitId)
          .filter((id): id is string => Boolean(id))
      )
    );
    const blockedAssignedUnits = new Set<string>();
    await Promise.all(
      distinctAssignedUnits.map(async (unitId) => {
        try {
          await this.disruptionsService.assertTaskReadAllowed(eventId, user, unitId);
        } catch (error) {
          if (error instanceof ForbiddenException) {
            blockedAssignedUnits.add(unitId);
            return;
          }
          throw error;
        }
      })
    );
    const allowedRows = candidateRows.filter(
      (r) => !r.task.assignedUnitId || !blockedAssignedUnits.has(r.task.assignedUnitId)
    );

    if (allowedRows.length === 0) {
      return [];
    }

    const sourceIds = Array.from(
      new Set(
        allowedRows
          .map((r) => r.task.sourceResourceId)
          .filter((id): id is string => Boolean(id))
      )
    );
    const unitIds = Array.from(
      new Set(
        allowedRows
          .flatMap((r) => [r.task.owningUnitId, r.task.assignedUnitId])
          .filter((id): id is string => Boolean(id))
      )
    );
    const userIds = Array.from(
      new Set(
        allowedRows
          .map((r) => r.task.assignedUserId)
          .filter((id): id is string => Boolean(id))
      )
    );

    const [readableSourceIds, unitRows, userRows] = await Promise.all([
      this.filterReadableLinkedResources(eventId, sourceIds, user),
      unitIds.length > 0
        ? this.db
            .select({ id: organizationalUnits.id, name: organizationalUnits.name })
            .from(organizationalUnits)
            .where(inArray(organizationalUnits.id, unitIds))
        : Promise.resolve([]),
      userIds.length > 0
        ? this.db
            .select({ id: users.id, displayName: users.displayName })
            .from(users)
            .where(inArray(users.id, userIds))
        : Promise.resolve([]),
    ]);

    const unitNameById = new Map(unitRows.map((u) => [u.id, u.name]));
    const userNameById = new Map(userRows.map((u) => [u.id, u.displayName]));

    const accessible: OperationalTaskItem[] = allowedRows.map((r) => {
      const visibleTask =
        r.task.sourceResourceId && !readableSourceIds.has(r.task.sourceResourceId)
          ? { ...r.task, sourceResourceId: null }
          : r.task;
      return this.mapTaskItem(visibleTask, {
        visibility: r.resource.visibility,
        ownerUserId: r.resource.ownerUserId,
        owningUnitName: r.task.owningUnitId ? unitNameById.get(r.task.owningUnitId) : undefined,
        assignedUnitName: r.task.assignedUnitId ? unitNameById.get(r.task.assignedUnitId) : undefined,
        assignedUserDisplayName: r.task.assignedUserId ? userNameById.get(r.task.assignedUserId) : undefined,
      });
    });

    return accessible;
  }

  async listMyWork(eventId: string, query: MyWorkQuery, user: AuthenticatedUser): Promise<MyWorkResponse> {
    const domains = [
      { read: Permissions.TASK_READ, request: Permissions.TASK_CREATE, module: 'tasks' },
      { read: Permissions.LAB_READ, request: Permissions.LAB_REQUEST, module: 'lab' },
      { read: Permissions.FORENSICS_READ, request: Permissions.FORENSICS_REQUEST, module: 'forensics' },
      { read: Permissions.MEDICAL_READ, request: Permissions.MEDICAL_READ, module: 'medical' },
    ] as const;

    const capabilityPermissions: PermissionKey[] = [
      Permissions.TASK_READ,
      Permissions.TASK_CREATE,
      Permissions.LAB_READ,
      Permissions.LAB_REQUEST,
      Permissions.FORENSICS_READ,
      Permissions.FORENSICS_REQUEST,
      Permissions.MEDICAL_READ,
      Permissions.LAB_APPROVE,
      Permissions.FORENSICS_APPROVE,
    ];

    const [
      capabilities,
      eventWideReadFlags,
      eventWideRequestFlags,
      unitWideReadFlags,
      canReadCourtRequests,
      approveLabEventWide,
      approveForensicsEventWide,
    ] = await Promise.all([
      this.authorizationService.eventCapabilities({
        user,
        eventId,
        permissions: capabilityPermissions,
        resourceScopes: ['OWN', 'ASSIGNED'],
      }),
      Promise.all(
        domains.map((d) =>
          this.authorizationService.authorize({ user, permission: d.read, context: { eventId } })
        )
      ),
      Promise.all(
        domains.map((d) =>
          d.request === d.read
            ? Promise.resolve(false)
            : this.authorizationService.authorize({ user, permission: d.request, context: { eventId } })
        )
      ),
      query.unitId
        ? Promise.all(
            domains.map((d) =>
              this.authorizationService.authorize({
                user,
                permission: d.read,
                context: { eventId, unitId: query.unitId },
              })
            )
          )
        : Promise.resolve(domains.map(() => false)),
      this.authorizationService.authorize({
        user,
        permission: Permissions.COURT_REQUEST_READ,
        context: { eventId },
      }),
      this.authorizationService.authorize({
        user,
        permission: Permissions.LAB_APPROVE,
        context: { eventId },
      }),
      this.authorizationService.authorize({
        user,
        permission: Permissions.FORENSICS_APPROVE,
        context: { eventId },
      }),
    ]);

    const access = domains.map((d, idx) => {
      const eventWide = eventWideReadFlags[idx]!;
      const readable = eventWide || capabilities.has(d.read);
      const requestable =
        d.request === d.read
          ? readable
          : eventWideRequestFlags[idx]! || capabilities.has(d.request);
      return {
        ...d,
        readable,
        requestable,
        eventWide,
        unitWide: unitWideReadFlags[idx]!,
      };
    });

    if (!canReadCourtRequests && !access.some((d) => d.readable || d.requestable)) {
      throw new ForbiddenException('Work queues are not available in this exercise');
    }

    const canViewEvent = access.some((d) => d.eventWide);
    const canApproveLab = access[1]!.readable && (approveLabEventWide || capabilities.has(Permissions.LAB_APPROVE));
    const canApproveForensics =
      access[2]!.readable && (approveForensicsEventWide || capabilities.has(Permissions.FORENSICS_APPROVE));
    const canApprove = canApproveLab || canApproveForensics;

    if (query.view === 'unit' && !query.unitId) {
      throw new BadRequestException('unitId is required for a unit work queue');
    }

    const [units, impacts, activeMemberUnits, canRespondCourtRequests] = await Promise.all([
      this.db
        .select({ id: organizationalUnits.id, name: organizationalUnits.name })
        .from(organizationalUnits)
        .where(and(eq(organizationalUnits.eventId, eventId), isNull(organizationalUnits.archivedAt))),
      this.disruptionsService.getModuleImpacts(eventId, user),
      !canViewEvent || query.view === 'personal' || query.view === 'completed'
        ? this.authorizationService.getActiveEventUnitIds(user, eventId)
        : Promise.resolve<ReadonlySet<string>>(new Set()),
      canReadCourtRequests && query.view === 'personal'
        ? this.authorizationService.authorize({
            user,
            permission: Permissions.COURT_REQUEST_RESPOND,
            context: { eventId },
          })
        : Promise.resolve(false),
    ]);

    let availableUnits: Array<{ id: string; name: string }>;
    if (canViewEvent) {
      availableUnits = units;
    } else {
      const candidateUnits = units.filter((u) => activeMemberUnits.has(u.id));
      const unitAllowedFlags = await Promise.all(
        candidateUnits.map(async (unit) => {
          const checks = await Promise.all(
            access.map((d) =>
              this.authorizationService.authorize({
                user,
                permission: d.read,
                context: { eventId, unitId: unit.id },
              })
            )
          );
          return checks.some(Boolean);
        })
      );
      availableUnits = candidateUnits.filter((_, idx) => unitAllowedFlags[idx]);
    }

    if (
      !isMyWorkViewAllowed(
        query.view,
        access.some((d) => d.unitWide) && availableUnits.some((u) => u.id === query.unitId),
        canViewEvent,
        Boolean(query.unitId),
        canApprove
      )
    ) {
      throw new ForbiddenException('Work queue scope is not authorized');
    }

    const show = (d: (typeof access)[number]) =>
      impacts.get(d.module) !== 'UNAVAILABLE' &&
      (query.view === 'approval'
        ? !impacts.has(d.module) &&
          (d.module === 'lab' ? canApproveLab : d.module === 'forensics' ? canApproveForensics : false)
        : query.view === 'event'
          ? d.eventWide
          : query.view === 'unit'
            ? d.unitWide
            : query.view === 'requested' || query.view === 'completed'
              ? d.readable || d.requestable
              : d.readable);

    const legalVisible =
      canReadCourtRequests &&
      impacts.get('court') !== 'UNAVAILABLE' &&
      (query.view === 'requested' || query.view === 'completed' || (query.view === 'personal' && canRespondCourtRequests));
    const medicalVisible = show(access[3]!) && ['personal', 'unit', 'event', 'completed'].includes(query.view);
    const availableKinds: MyWorkItem['kind'][] = [];
    if (show(access[0]!)) availableKinds.push('TASK');
    if (show(access[1]!)) availableKinds.push('LAB_ANALYSIS');
    if (show(access[2]!)) availableKinds.push('FORENSIC_ANALYSIS');
    if (legalVisible) availableKinds.push('COURT_REQUEST');
    if (medicalVisible) availableKinds.push('MEDICAL_ENCOUNTER');

    const includesKind = (kind: MyWorkItem['kind']) =>
      availableKinds.includes(kind) && (!query.kind || query.kind === kind);

    const ownUnits = (query.view === 'personal' || query.view === 'completed') ? Array.from(activeMemberUnits) : [];
    const medicalTarget =
      (query.view === 'personal' || query.view === 'completed')
        ? or(
            eq(medicalEncounters.assignedUserId, user.id),
            ownUnits.length
              ? and(isNull(medicalEncounters.assignedUserId), inArray(medicalEncounters.assignedUnitId, ownUnits))
              : undefined
          )
        : query.view === 'unit'
          ? eq(medicalEncounters.assignedUnitId, query.unitId!)
          : undefined;

    const [taskRows, labRows, forensicRows, medicalRows, legalItems, globalSummaryRows] = await Promise.all([
      includesKind('TASK') && query.view !== 'approval'
        ? this.db
            .select({
              id: operationalTasks.id,
              taskNumber: operationalTasks.taskNumber,
              title: operationalTasks.title,
              status: operationalTasks.status,
              priority: operationalTasks.priority,
              dueAt: operationalTasks.dueAt,
              assignedUserId: operationalTasks.assignedUserId,
              assignedUnitId: operationalTasks.assignedUnitId,
              updatedAt: operationalTasks.updatedAt,
            })
            .from(operationalTasks)
            .innerJoin(resources, eq(resources.id, operationalTasks.id))
            .where(
              and(
                eq(operationalTasks.eventId, eventId),
                eq(resources.eventId, eventId),
                eq(resources.resourceType, 'operational_task'),
                query.view === 'completed'
                  ? inArray(operationalTasks.status, ['COMPLETED', 'CANCELLED'])
                  : query.view !== 'requested'
                    ? notInArray(operationalTasks.status, ['COMPLETED', 'CANCELLED'])
                    : undefined,
                query.view === 'personal'
                  ? eq(operationalTasks.assignedUserId, user.id)
                  : query.view === 'completed'
                    ? or(eq(operationalTasks.assignedUserId, user.id), eq(operationalTasks.createdByUserId, user.id))
                  : query.view === 'requested'
                    ? eq(operationalTasks.createdByUserId, user.id)
                    : query.view === 'unit'
                      ? eq(operationalTasks.assignedUnitId, query.unitId!)
                      : undefined
              )
            )
        : Promise.resolve([]),
      includesKind('LAB_ANALYSIS')
        ? this.db
            .select({
              id: labAnalyses.id,
              analysisNumber: labAnalyses.analysisNumber,
              analysisType: labAnalyses.analysisType,
              status: labAnalyses.status,
              assignedToUserId: labAnalyses.assignedToUserId,
              assignedUnitId: labAnalyses.assignedUnitId,
              approvedAt: labAnalyses.approvedAt,
              updatedAt: labAnalyses.updatedAt,
            })
            .from(labAnalyses)
            .innerJoin(resources, eq(resources.id, labAnalyses.id))
            .where(
              and(
                eq(resources.eventId, eventId),
                eq(resources.resourceType, 'lab_analysis'),
                query.view === 'approval'
                  ? eq(labAnalyses.status, 'COMPLETED')
                  : query.view === 'completed'
                    ? inArray(labAnalyses.status, ['APPROVED', 'REJECTED', 'CANCELLED'])
                  : query.view !== 'requested'
                    ? notInArray(labAnalyses.status, ['APPROVED', 'REJECTED', 'CANCELLED'])
                    : undefined,
                query.view === 'personal'
                  ? eq(labAnalyses.assignedToUserId, user.id)
                  : query.view === 'completed'
                    ? or(eq(labAnalyses.assignedToUserId, user.id), eq(labAnalyses.requestedByUserId, user.id))
                  : query.view === 'requested'
                    ? eq(labAnalyses.requestedByUserId, user.id)
                    : query.view === 'unit'
                      ? eq(labAnalyses.assignedUnitId, query.unitId!)
                      : undefined
              )
            )
        : Promise.resolve([]),
      includesKind('FORENSIC_ANALYSIS')
        ? this.db
            .select({
              id: forensicAnalyses.id,
              analysisNumber: forensicAnalyses.analysisNumber,
              analysisType: forensicAnalyses.analysisType,
              status: forensicAnalyses.status,
              assignedToUserId: forensicAnalyses.assignedToUserId,
              assignedUnitId: forensicAnalyses.assignedUnitId,
              approvedAt: forensicAnalyses.approvedAt,
              updatedAt: forensicAnalyses.updatedAt,
            })
            .from(forensicAnalyses)
            .innerJoin(resources, eq(resources.id, forensicAnalyses.id))
            .where(
              and(
                eq(forensicAnalyses.eventId, eventId),
                eq(resources.eventId, eventId),
                eq(resources.resourceType, 'forensic_analysis'),
                query.view === 'approval'
                  ? eq(forensicAnalyses.status, 'COMPLETED')
                  : query.view === 'completed'
                    ? inArray(forensicAnalyses.status, ['APPROVED', 'REJECTED', 'CANCELLED'])
                  : query.view !== 'requested'
                    ? notInArray(forensicAnalyses.status, ['APPROVED', 'REJECTED', 'CANCELLED'])
                    : undefined,
                query.view === 'personal'
                  ? eq(forensicAnalyses.assignedToUserId, user.id)
                  : query.view === 'completed'
                    ? or(eq(forensicAnalyses.assignedToUserId, user.id), eq(forensicAnalyses.requestedByUserId, user.id))
                  : query.view === 'requested'
                    ? eq(forensicAnalyses.requestedByUserId, user.id)
                    : query.view === 'unit'
                      ? eq(forensicAnalyses.assignedUnitId, query.unitId!)
                      : undefined
              )
            )
        : Promise.resolve([]),
      // Medical records are not outgoing requests. Never expose clinical prose or patient identities in this mixed queue.
      includesKind('MEDICAL_ENCOUNTER')
        ? this.db
            .select({
              id: medicalEncounters.id,
              number: medicalEncounters.medicalNumber,
              status: medicalEncounters.status,
              assignedUserId: medicalEncounters.assignedUserId,
              assignedUnitId: medicalEncounters.assignedUnitId,
              updatedAt: medicalEncounters.updatedAt,
            })
            .from(medicalEncounters)
            .innerJoin(resources, eq(resources.id, medicalEncounters.id))
            .where(
              and(
                eq(medicalEncounters.eventId, eventId),
                eq(resources.eventId, eventId),
                eq(resources.resourceType, 'medical_encounter'),
                query.view === 'completed'
                  ? inArray(medicalEncounters.status, ['CLOSED', 'DECEASED'])
                  : inArray(medicalEncounters.status, ['RECEIVED', 'TRIAGED', 'UNDER_CARE', 'STABILIZED', 'TRANSFERRED']),
                medicalTarget
              )
            )
        : Promise.resolve([]),
      includesKind('COURT_REQUEST')
        ? listCourtWork(this.db, this.authorizationService, this.resourceAccessService, eventId, user, query.view)
        : Promise.resolve([]),
      !query.kind
        ? this.db
            .select({
              pendingBriefings: sql<number>`(SELECT count(*)::int FROM scenario_briefing_receipts sbr INNER JOIN scenario_inject_releases sir ON sir.id = sbr.release_id WHERE sir.event_id = ${eventId} AND sbr.user_id = ${user.id} AND sbr.acknowledged_at IS NULL)`,
              unreadMessages: sql<number>`(SELECT count(*)::int FROM internal_message_user_deliveries imd WHERE imd.event_id = ${eventId} AND imd.user_id = ${user.id} AND imd.folder = 'INBOX' AND imd.read_at IS NULL)`,
              resultsReady: sql<number>`((SELECT count(*)::int FROM lab_analyses la INNER JOIN resources r ON r.id = la.id WHERE r.event_id = ${eventId} AND la.requested_by_user_id = ${user.id} AND la.status = 'APPROVED') + (SELECT count(*)::int FROM forensic_analyses fa WHERE fa.event_id = ${eventId} AND fa.requested_by_user_id = ${user.id} AND fa.status = 'APPROVED') + (SELECT count(*)::int FROM court_requests cr WHERE cr.event_id = ${eventId} AND cr.requested_by_user_id = ${user.id} AND cr.status = 'FULFILLED'))`,
            })
            .from(sql`(SELECT 1) AS _`)
        : Promise.resolve([]),
    ]);

    const names = new Map(units.map((u) => [u.id, u.name]));
    const taskCandidates = taskRows
      .map(
        (r): MyWorkItem => ({
          id: r.id,
          eventId,
          kind: 'TASK',
          identifier: r.taskNumber,
          title: r.title,
          status: r.status,
          priority: r.priority as OperationalTaskItem['priority'],
          dueAt: r.dueAt?.toISOString() ?? null,
          assignedToUserId: r.assignedUserId,
          assignedUnitId: r.assignedUnitId,
          updatedAt: r.updatedAt.toISOString(),
          href: `/events/${eventId}/tasks/${r.id}`,
        })
      )
      .filter((item) => query.view === 'requested' || query.view === 'completed' || isActionableMyWorkItem(item));

    const labCandidates = labRows
      .map(
        (r): MyWorkItem => ({
          id: r.id,
          eventId,
          kind: 'LAB_ANALYSIS',
          identifier: r.analysisNumber,
          title: r.analysisType,
          status: r.status,
          assignedToUserId: r.assignedToUserId,
          assignedUnitId: r.assignedUnitId,
          reportAvailable: r.status === 'APPROVED' && !!r.approvedAt,
          approvedAt: r.approvedAt?.toISOString() ?? null,
          updatedAt: r.updatedAt.toISOString(),
          href: `/events/${eventId}/lab/${r.id}`,
        })
      )
      .filter((item) => query.view === 'requested' || query.view === 'completed' || isActionableMyWorkItem(item));

    const forensicCandidates = forensicRows
      .map(
        (r): MyWorkItem => ({
          id: r.id,
          eventId,
          kind: 'FORENSIC_ANALYSIS',
          identifier: r.analysisNumber,
          title: r.analysisType,
          status: r.status,
          assignedToUserId: r.assignedToUserId,
          assignedUnitId: r.assignedUnitId,
          reportAvailable: r.status === 'APPROVED' && !!r.approvedAt,
          approvedAt: r.approvedAt?.toISOString() ?? null,
          updatedAt: r.updatedAt.toISOString(),
          href: `/events/${eventId}/forensics/${r.id}`,
        })
      )
      .filter((item) => query.view === 'requested' || query.view === 'completed' || isActionableMyWorkItem(item));

    const [
      readableTaskIds,
      readableLabIds,
      readableForensicIds,
      readableMedicalIds,
      approvableLabIds,
      approvableForensicIds,
    ] = await Promise.all([
      taskCandidates.length > 0
        ? this.resourceAccessService.filterAccessibleResourceIds(
            user,
            eventId,
            taskCandidates.map((item) => item.id),
            Permissions.TASK_READ
          )
        : Promise.resolve(new Set<string>()),
      labCandidates.length > 0
        ? this.resourceAccessService.filterAccessibleResourceIds(
            user,
            eventId,
            labCandidates.map((item) => item.id),
            Permissions.LAB_READ
          )
        : Promise.resolve(new Set<string>()),
      forensicCandidates.length > 0
        ? this.resourceAccessService.filterAccessibleResourceIds(
            user,
            eventId,
            forensicCandidates.map((item) => item.id),
            Permissions.FORENSICS_READ
          )
        : Promise.resolve(new Set<string>()),
      medicalRows.length > 0
        ? this.resourceAccessService.filterAccessibleResourceIds(
            user,
            eventId,
            medicalRows.map((row) => row.id),
            Permissions.MEDICAL_READ
          )
        : Promise.resolve(new Set<string>()),
      query.view === 'approval' && labCandidates.length > 0
        ? this.resourceAccessService.filterAccessibleResourceIds(
            user,
            eventId,
            labCandidates.filter((item) => item.status === 'COMPLETED').map((item) => item.id),
            Permissions.LAB_APPROVE
          )
        : Promise.resolve(new Set<string>()),
      query.view === 'approval' && forensicCandidates.length > 0
        ? this.resourceAccessService.filterAccessibleResourceIds(
            user,
            eventId,
            forensicCandidates.filter((item) => item.status === 'COMPLETED').map((item) => item.id),
            Permissions.FORENSICS_APPROVE
          )
        : Promise.resolve(new Set<string>()),
    ]);

    const items: MyWorkItem[] = [];
    for (const row of medicalRows) {
      if (!readableMedicalIds.has(row.id)) continue;
      items.push({
        id: row.id,
        eventId,
        kind: 'MEDICAL_ENCOUNTER',
        identifier: row.number,
        title: row.number,
        status: row.status,
        assignedToUserId: row.assignedUserId,
        assignedUnitId: row.assignedUnitId,
        assignedUnitName: row.assignedUnitId ? names.get(row.assignedUnitId) : undefined,
        updatedAt: row.updatedAt.toISOString(),
        href: `/events/${eventId}/medical/${row.id}`,
      });
    }
    for (const item of taskCandidates) {
      if (query.view === 'approval') continue;
      if (!readableTaskIds.has(item.id)) continue;
      items.push({ ...item, assignedUnitName: item.assignedUnitId ? names.get(item.assignedUnitId) : undefined });
    }
    const visibleLabIds = labCandidates.filter((i) => readableLabIds.has(i.id)).map((i) => i.id);
    const visibleForensicIds = forensicCandidates.filter((i) => readableForensicIds.has(i.id)).map((i) => i.id);
    const [labRevMap, forensicRevMap, labCaseMap, forensicCaseMap] = await Promise.all([
      this.reportRevisions && visibleLabIds.length
        ? this.reportRevisions.getLatestRevisionsBatch(eventId, 'lab_analysis', visibleLabIds)
        : Promise.resolve(new Map()),
      this.reportRevisions && visibleForensicIds.length
        ? this.reportRevisions.getLatestRevisionsBatch(eventId, 'forensic_analysis', visibleForensicIds)
        : Promise.resolve(new Map()),
      this.reportRevisions && visibleLabIds.length
        ? this.reportRevisions.getSourceCasesForAnalysesBatch(eventId, 'lab_analysis', visibleLabIds, user)
        : Promise.resolve(new Map()),
      this.reportRevisions && visibleForensicIds.length
        ? this.reportRevisions.getSourceCasesForAnalysesBatch(eventId, 'forensic_analysis', visibleForensicIds, user)
        : Promise.resolve(new Map()),
    ]);

    for (const item of labCandidates) {
      if (!readableLabIds.has(item.id)) continue;
      if (query.view === 'approval' && (item.status !== 'COMPLETED' || !approvableLabIds.has(item.id))) continue;
      const rev = labRevMap.get(item.id);
      const srcCase = labCaseMap.get(item.id);
      items.push({
        ...item,
        assignedUnitName: item.assignedUnitId ? names.get(item.assignedUnitId) : undefined,
        ...(rev ? {
          latestRevisionId: rev.revisionId,
          latestRevisionNumber: rev.revisionNumber,
          receiptStatus: rev.receiptStatus,
          acknowledgedAt: rev.acknowledgedAt,
          acknowledgedByName: rev.acknowledgedByName,
          href: `/events/${eventId}/lab/${item.id}?revision=${rev.revisionId}`,
        } : {}),
        ...(srcCase ? {
          sourceCaseId: srcCase.id,
          sourceCaseNumber: srcCase.caseNumber,
          sourceCaseTitle: srcCase.title,
        } : {}),
      });
    }
    for (const item of forensicCandidates) {
      if (!readableForensicIds.has(item.id)) continue;
      if (query.view === 'approval' && (item.status !== 'COMPLETED' || !approvableForensicIds.has(item.id))) continue;
      const rev = forensicRevMap.get(item.id);
      const srcCase = forensicCaseMap.get(item.id);
      items.push({
        ...item,
        assignedUnitName: item.assignedUnitId ? names.get(item.assignedUnitId) : undefined,
        ...(rev ? {
          latestRevisionId: rev.revisionId,
          latestRevisionNumber: rev.revisionNumber,
          receiptStatus: rev.receiptStatus,
          acknowledgedAt: rev.acknowledgedAt,
          acknowledgedByName: rev.acknowledgedByName,
          href: `/events/${eventId}/forensics/${item.id}?revision=${rev.revisionId}`,
        } : {}),
        ...(srcCase ? {
          sourceCaseId: srcCase.id,
          sourceCaseNumber: srcCase.caseNumber,
          sourceCaseTitle: srcCase.title,
        } : {}),
      });
    }
    if (legalItems.length > 0) {
      items.push(
        ...legalItems.map((item) => ({
          ...item,
          assignedUnitName: item.assignedUnitId ? names.get(item.assignedUnitId) : undefined,
        }))
      );
    }

    // Exact authorized awaiting-receipt count for THIS requester, computed BEFORE pagination.
    let awaitingReceiptCount = 0;
    if (this.reportRevisions) {
      const [reqLabRows, reqForensicRows] = await Promise.all([
        this.db
          .select({ id: labAnalyses.id })
          .from(labAnalyses)
          .innerJoin(resources, eq(resources.id, labAnalyses.id))
          .where(and(eq(resources.eventId, eventId), eq(labAnalyses.requestedByUserId, user.id), eq(labAnalyses.status, 'APPROVED'))),
        this.db
          .select({ id: forensicAnalyses.id })
          .from(forensicAnalyses)
          .innerJoin(resources, eq(resources.id, forensicAnalyses.id))
          .where(and(eq(forensicAnalyses.eventId, eventId), eq(forensicAnalyses.requestedByUserId, user.id), eq(forensicAnalyses.status, 'APPROVED'))),
      ]);
      const [reqLabAllowed, reqForensicAllowed] = await Promise.all([
        reqLabRows.length
          ? this.resourceAccessService.filterAccessibleResourceIds(user, eventId, reqLabRows.map((r) => r.id), Permissions.LAB_READ)
          : Promise.resolve(new Set<string>()),
        reqForensicRows.length
          ? this.resourceAccessService.filterAccessibleResourceIds(user, eventId, reqForensicRows.map((r) => r.id), Permissions.FORENSICS_READ)
          : Promise.resolve(new Set<string>()),
      ]);
      const [reqLabRevs, reqForensicRevs] = await Promise.all([
        reqLabAllowed.size ? this.reportRevisions.getLatestRevisionsBatch(eventId, 'lab_analysis', [...reqLabAllowed]) : Promise.resolve(new Map()),
        reqForensicAllowed.size ? this.reportRevisions.getLatestRevisionsBatch(eventId, 'forensic_analysis', [...reqForensicAllowed]) : Promise.resolve(new Map()),
      ]);
      for (const rev of reqLabRevs.values()) if (rev.receiptStatus === 'AWAITING_RECEIPT') awaitingReceiptCount++;
      for (const rev of reqForensicRevs.values()) if (rev.receiptStatus === 'AWAITING_RECEIPT') awaitingReceiptCount++;
    }

    const nowMs = Date.now();
    const overdueCount = items.filter((item) => isMyWorkItemOverdue(item, nowMs)).length;
    const urgentCount = items.filter((item) => item.status === 'BLOCKED' || item.priority === 'URGENT' || isMyWorkItemOverdue(item, nowMs)).length;
    const needle = query.q ? normalizeSearchText(query.q.trim()) : '';
    const filteredItems = items.filter((item) => {
      if (query.overdueOnly && !isMyWorkItemOverdue(item, nowMs)) return false;
      if (query.awaitingReceiptOnly && query.view === 'requested' && item.receiptStatus !== 'AWAITING_RECEIPT') return false;
      if (!needle) return true;
      return normalizeSearchText(`${item.identifier} ${item.title} ${item.assignedUnitName ?? ''} ${item.sourceCaseNumber ?? ''} ${item.sourceCaseTitle ?? ''} ${item.kind}`).includes(needle);
    });

    const paged = sortAndPaginateMyWork(filteredItems, query.page, query.limit, query.sort ?? 'updated', nowMs);
    const otherAssigneeIds = [
      ...new Set(
        paged.items
          .map((item) => item.assignedToUserId)
          .filter((id): id is string => Boolean(id) && id !== user.id)
      ),
    ];
    const assigneeNames = new Map<string, string>();
    if (user.displayName) assigneeNames.set(user.id, user.displayName);
    if (otherAssigneeIds.length > 0) {
      const userRows = await this.db
        .select({ id: users.id, displayName: users.displayName })
        .from(users)
        .where(inArray(users.id, otherAssigneeIds));
      for (const u of userRows) assigneeNames.set(u.id, u.displayName);
    }
    const itemsWithOwners = paged.items.map((item) =>
      item.assignedToUserId && assigneeNames.has(item.assignedToUserId)
        ? { ...item, assignedToDisplayName: assigneeNames.get(item.assignedToUserId) }
        : item
    );
    return {
      items: itemsWithOwners,
      total: paged.total,
      page: query.page,
      limit: query.limit,
      view: query.view,
      availableKinds,
      availableViews: [
        'personal',
        ...(availableUnits.length ? ['unit' as const] : []),
        ...(canViewEvent ? ['event' as const] : []),
        'requested',
        ...(canApprove ? ['approval' as const] : []),
        'completed',
      ],
      availableUnits,
      summary: {
        urgentCount,
        overdueCount,
        pendingBriefingsCount: Number(globalSummaryRows[0]?.pendingBriefings ?? 0),
        unreadMessagesCount: Number(globalSummaryRows[0]?.unreadMessages ?? 0),
        resultsReadyCount: Number(globalSummaryRows[0]?.resultsReady ?? 0),
        awaitingReceiptCount,
      },
    };
  }

  private async selectAutoAssignee(
    eventId: string,
    unitId: string,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    txClient: any
  ): Promise<string | null> {
    const now = new Date();
    const members = await txClient
      .select({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        status: users.status,
      })
      .from(eventMemberships)
      .innerJoin(membershipUnitAssignments, eq(membershipUnitAssignments.membershipId, eventMemberships.id))
      .innerJoin(users, eq(users.id, eventMemberships.userId))
      .leftJoin(previewTeamAccounts, eq(previewTeamAccounts.userId, users.id))
      .where(
        and(
          eq(eventMemberships.eventId, eventId),
          eq(eventMemberships.status, MembershipStatus.ACTIVE),
          eq(membershipUnitAssignments.unitId, unitId),
          eq(users.status, UserStatus.ACTIVE),
          isNull(previewTeamAccounts.userId),
          or(isNull(users.testExpiresAt), gt(users.testExpiresAt, now))
        )
      );

    const required = [Permissions.TASK_READ, Permissions.TASK_WORK] as const;
    const eligibleIds: string[] = [];
    const seen = new Set<string>();
    for (const member of members) {
      if (seen.has(member.id)) continue;
      seen.add(member.id);
      const allowed = await this.authorizationService.eventCapabilities({
        user: member,
        permissions: required,
        eventId,
        unitId,
        resourceScopes: ['ASSIGNED'],
        requireUnitMembership: true,
      });
      if (required.every((permission) => allowed.has(permission))) {
        eligibleIds.push(member.id);
      }
    }
    if (eligibleIds.length === 0) return null;

    const workloadRows = await txClient
      .select({ assignedUserId: operationalTasks.assignedUserId })
      .from(operationalTasks)
      .where(
        and(
          eq(operationalTasks.eventId, eventId),
          eq(operationalTasks.assignedUnitId, unitId),
          inArray(operationalTasks.status, ['OPEN', 'ACKNOWLEDGED', 'IN_PROGRESS', 'BLOCKED']),
          inArray(operationalTasks.assignedUserId, eligibleIds)
        )
      );
    const loadByUser = new Map<string, number>();
    for (const id of eligibleIds) loadByUser.set(id, 0);
    for (const row of workloadRows) {
      if (row.assignedUserId) loadByUser.set(row.assignedUserId, (loadByUser.get(row.assignedUserId) ?? 0) + 1);
    }
    eligibleIds.sort((a, b) => (loadByUser.get(a) ?? 0) - (loadByUser.get(b) ?? 0) || a.localeCompare(b));
    return eligibleIds[0] ?? null;
  }

  private activeTaskUnits(eventId: string) {
    return and(eq(organizationalUnits.eventId, eventId), isNull(organizationalUnits.archivedAt));
  }

  private activeTaskAssignees(eventId: string) {
    return and(
      eq(eventMemberships.eventId, eventId),
      eq(eventMemberships.status, MembershipStatus.ACTIVE),
      eq(users.status, UserStatus.ACTIVE)
    );
  }

  private async validateAssignmentTargets(
    eventId: string,
    assignedUnitId?: string | null,
    assignedUserId?: string | null
  ) {
    if (assignedUnitId) {
      const [unit] = await this.db
        .select({ id: organizationalUnits.id })
        .from(organizationalUnits)
        .where(and(eq(organizationalUnits.id, assignedUnitId), this.activeTaskUnits(eventId)))
        .limit(1);
      if (!unit) {
        throw new BadRequestException('Assigned organizational unit must be active in the task event');
      }
    }
    if (assignedUserId) {
      const [membership] = await this.db
        .select({ id: eventMemberships.id })
        .from(eventMemberships)
        .innerJoin(users, eq(users.id, eventMemberships.userId))
        .where(and(eq(eventMemberships.userId, assignedUserId), this.activeTaskAssignees(eventId)))
        .limit(1);
      if (!membership) {
        throw new BadRequestException('Assigned user must be an active member of the task event');
      }
      if (assignedUnitId) {
        const [assignment] = await this.db.select({ id: membershipUnitAssignments.id })
          .from(membershipUnitAssignments)
          .where(and(eq(membershipUnitAssignments.membershipId, membership.id), eq(membershipUnitAssignments.unitId, assignedUnitId)))
          .limit(1);
        if (!assignment) throw new BadRequestException('Assigned user must belong to the assigned unit');
      }
    }
  }

  private async canUseModule(eventId: string, user: AuthenticatedUser, permission: PermissionKey): Promise<boolean> {
    return await this.authorizationService.authorize({ user, permission, context: { eventId } }) ||
      await this.authorizationService.hasEventCapability({ user, permission, eventId, resourceScopes: ['OWN', 'ASSIGNED'] });
  }

  private async assertModuleAccess(eventId: string, user: AuthenticatedUser, permission: PermissionKey): Promise<void> {
    if (!await this.canUseModule(eventId, user, permission)) throw new ForbiddenException('Module is not available in this exercise');
  }

  private static readonly linkedPermissionByType: Record<string, PermissionKey> = {
    incident: Permissions.INCIDENT_READ, case: Permissions.CASE_READ,
    evidence: Permissions.EVIDENCE_READ, lab_analysis: Permissions.LAB_READ,
    forensic_analysis: Permissions.FORENSICS_READ, technical_indicator: Permissions.INDICATOR_READ,
    court_case: Permissions.COURT_READ, medical_encounter: Permissions.MEDICAL_READ,
    operational_task: Permissions.TASK_READ, document: Permissions.DOCUMENT_READ,
    person: Permissions.REGISTRY_READ, organisation: Permissions.REGISTRY_READ,
    location: Permissions.REGISTRY_READ, vehicle: Permissions.REGISTRY_READ,
    device: Permissions.REGISTRY_READ, weapon: Permissions.REGISTRY_READ,
  };

  private async filterReadableLinkedResources(
    eventId: string,
    resourceIds: string[],
    user: AuthenticatedUser
  ): Promise<Set<string>> {
    const readable = new Set<string>();
    if (resourceIds.length === 0) return readable;
    const linkedRows = await this.db
      .select({ id: resources.id, resourceType: resources.resourceType })
      .from(resources)
      .where(and(inArray(resources.id, resourceIds), eq(resources.eventId, eventId)));
    const idsByPermission = new Map<PermissionKey, string[]>();
    for (const row of linkedRows) {
      const permission = TasksService.linkedPermissionByType[row.resourceType];
      if (!permission) continue;
      let ids = idsByPermission.get(permission);
      if (!ids) {
        ids = [];
        idsByPermission.set(permission, ids);
      }
      ids.push(row.id);
    }
    await Promise.all(
      Array.from(idsByPermission.entries()).map(async ([permission, ids]) => {
        const allowed = await this.resourceAccessService.filterAccessibleResourceIds(
          user,
          eventId,
          ids,
          permission
        );
        for (const id of allowed) readable.add(id);
      })
    );
    return readable;
  }

  private async canReadLinkedResource(eventId: string, resourceId: string, user: AuthenticatedUser): Promise<boolean> {
    const linked = await this.resourceService.getResource(resourceId);
    if (!linked || linked.eventId !== eventId) return false;
    const permission = TasksService.linkedPermissionByType[linked.resourceType];
    return Boolean(permission && await this.resourceAccessService.canAccessResource(user, resourceId, permission));
  }

  private async getUnitName(unitId: string | null) {
    if (!unitId) return undefined;
    const [unit] = await this.db
      .select({ name: organizationalUnits.name })
      .from(organizationalUnits)
      .where(eq(organizationalUnits.id, unitId))
      .limit(1);
    return unit?.name;
  }

  private async getUserName(userId: string | null) {
    if (!userId) return undefined;
    const [user] = await this.db
      .select({ displayName: users.displayName })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return user?.displayName;
  }

  private mapTaskItem(
    t: typeof operationalTasks.$inferSelect,
    meta: {
      visibility?: string;
      ownerUserId?: string | null;
      owningUnitName?: string;
      assignedUnitName?: string;
      assignedUserDisplayName?: string;
    }
  ): OperationalTaskItem {
    return {
      id: t.id,
      eventId: t.eventId,
      taskNumber: t.taskNumber,
      title: t.title,
      description: t.description,
      status: t.status as any,
      priority: t.priority as any,
      visibility: (meta.visibility as any) || 'EVENT',
      owningUnitId: t.owningUnitId,
      owningUnitName: meta.owningUnitName,
      assignedUnitId: t.assignedUnitId,
      assignedUnitName: meta.assignedUnitName,
      assignedUserId: t.assignedUserId,
      assignedUserDisplayName: meta.assignedUserDisplayName,
      sourceType: t.sourceType,
      sourceResourceId: t.sourceResourceId,
      dueAt: t.dueAt ? t.dueAt.toISOString() : null,
      acknowledgedAt: t.acknowledgedAt ? t.acknowledgedAt.toISOString() : null,
      startedAt: t.startedAt ? t.startedAt.toISOString() : null,
      completedAt: t.completedAt ? t.completedAt.toISOString() : null,
      completionNote: t.completionNote,
      blockedReason: t.blockedReason,
      createdByUserId: t.createdByUserId,
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
    };
  }
}
