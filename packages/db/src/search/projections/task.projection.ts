import { and, eq, inArray } from 'drizzle-orm';
import type { SearchDocument } from '@cyris/contracts';
import { normalizeSearchText, Permissions } from '@cyris/shared';
import { operationalTasks, resources } from '../../schema/index.js';
import type { CyrisDb, SearchProjectionProvider } from '../projection.interface.js';

const INDEXABLE_VISIBILITIES = ['EVENT', 'UNIT'] as const;

export class TaskSearchProjectionProvider implements SearchProjectionProvider {
  getSupportedTypes(): string[] {
    return ['operational_task', 'task'];
  }

  async buildDocument(db: CyrisDb, _type: string, id: string): Promise<SearchDocument | null> {
    const [row] = await db
      .select({ task: operationalTasks, resource: resources })
      .from(operationalTasks)
      .innerJoin(resources, eq(operationalTasks.id, resources.id))
      .where(eq(operationalTasks.id, id))
      .limit(1);

    if (!row) return null;
    if (row.resource.visibility === 'RESTRICTED' || row.resource.visibility === 'SCENARIO') {
      return null;
    }

    return this.mapToDocument(row.task, row.resource);
  }

  async listAllDocuments(db: CyrisDb, _type: string, eventId?: string): Promise<SearchDocument[]> {
    const visibilityFilter = inArray(resources.visibility, [...INDEXABLE_VISIBILITIES]);
    const whereClause = eventId
      ? and(eq(resources.eventId, eventId), visibilityFilter)
      : visibilityFilter;

    const rows = await db
      .select({ task: operationalTasks, resource: resources })
      .from(operationalTasks)
      .innerJoin(resources, eq(operationalTasks.id, resources.id))
      .where(whereClause);

    return rows.map((r) => this.mapToDocument(r.task, r.resource));
  }

  private mapToDocument(
    task: typeof operationalTasks.$inferSelect,
    resource: typeof resources.$inferSelect
  ): SearchDocument {
    const content = [task.description, task.completionNote, task.blockedReason]
      .filter(Boolean)
      .join(' ');
    const searchable = `${task.taskNumber} ${task.title} ${task.priority} ${task.status} ${content}`;

    return {
      id: `operational_task:${task.id}`,
      canonicalId: task.id,
      resourceType: 'operational_task',
      eventId: resource.eventId,
      title: `${task.taskNumber}: ${task.title}`,
      subtitle: `Task · ${task.priority} · ${task.status}`,
      content,
      normalizedContent: normalizeSearchText(searchable),
      identifiers: [task.id, task.taskNumber],
      tags: ['task', 'operational', task.priority.toLowerCase(), task.status.toLowerCase()],
      status: task.status,
      requiredPermission: Permissions.TASK_READ,
      visibility: resource.visibility === 'UNIT' ? 'UNIT' : 'EVENT',
      unitIds: [task.assignedUnitId, task.owningUnitId, resource.owningUnitId].filter(
        (u): u is string => Boolean(u)
      ),
      ownerUserId: resource.ownerUserId || '',
      assignedUserIds: task.assignedUserId ? [task.assignedUserId] : [],
      route: `/events/${resource.eventId}/tasks?id=${task.id}`,
      createdAt: task.createdAt ? task.createdAt.getTime() : 0,
      updatedAt: task.updatedAt ? task.updatedAt.getTime() : 0,
    };
  }
}
