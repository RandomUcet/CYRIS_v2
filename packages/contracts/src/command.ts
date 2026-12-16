import { z } from 'zod';
import { IncidentResponseSchema } from './investigation.js';
import { OperationalTaskItemSchema } from './tasks.js';
import { MedicalOperationalSummaryResponseSchema } from './medical.js';

export const OperationalPictureResponseSchema = z.object({
  eventId: z.string().uuid(),
  criticalIncidents: z.array(IncidentResponseSchema),
  priorityTasks: z.array(OperationalTaskItemSchema),
  recentActivities: z.array(
    z.object({
      id: z.string().uuid(),
      activityType: z.string(),
      occurredAt: z.string(),
      title: z.string(),
      summary: z.string().optional(),
      actorUserId: z.string().nullable().optional(),
    })
  ),
  medicalSummary: MedicalOperationalSummaryResponseSchema.nullable(),
  generatedAt: z.string(),
});

export type OperationalPictureResponse = z.infer<typeof OperationalPictureResponseSchema>;

export const CreateSitrepRequestSchema = z.object({
  title: z.string().min(1).max(255),
  summary: z.string().min(1).max(10000),
  incidentIds: z.array(z.string().uuid()).default([]),
  taskIds: z.array(z.string().uuid()).default([]),
  includeMedicalSummary: z.boolean().default(true),
  visibility: z.enum(['EVENT', 'UNIT', 'RESTRICTED', 'SCENARIO']).default('EVENT'),
});

export type CreateSitrepRequest = z.infer<typeof CreateSitrepRequestSchema>;

/** One organizer-only, read-only operational snapshot across EXCON modules. */
export const ExconDashboardResponseSchema = z.object({
  asOf: z.string(),
  event: z.object({id:z.string().uuid(),name:z.string(),status:z.string(),timezone:z.string()}),
  defcon: z.object({level:z.number().int().min(1).max(5).nullable(),updatedAt:z.string().nullable()}),
  activePhase: z.object({id:z.string().uuid(),code:z.string(),title:z.string()}).nullable(),
  phases: z.object({total:z.number().int(),completed:z.number().int()}),
  scenarioClock: z.object({mode:z.string(),scenarioTime:z.string(),paused:z.boolean(),speedMultiplier:z.number()}),
  phaseTimeline: z.array(z.object({id:z.string().uuid(),code:z.string(),title:z.string(),sequence:z.number().int(),status:z.string(),plannedStartAt:z.string().nullable(),plannedEndAt:z.string().nullable()})),
  injects: z.object({total:z.number().int(),ready:z.number().int(),blocked:z.number().int(),scheduled:z.number().int(),released:z.number().int(),draft:z.number().int()}),
  upcomingInjects: z.array(z.object({
    id:z.string().uuid(),number:z.string(),title:z.string(),status:z.string(),priority:z.string(),
    scheduledAt:z.string().nullable(),
  })),
  broadcasts: z.object({draft:z.number().int(),scheduled:z.number().int(),failed:z.number().int(),sent:z.number().int()}),
  upcomingBroadcasts: z.array(z.object({
    id:z.string().uuid(),title:z.string(),kind:z.string(),scheduledAt:z.string(),audience:z.string(),unitName:z.string().nullable(),
  })),
  recentBroadcasts: z.array(z.object({
    id:z.string(),title:z.string(),kind:z.string(),delivered:z.number().int(),read:z.number().int(),sentAt:z.string(),
  })),
  participation:z.object({
    activeUsers:z.number().int(),activeTeams:z.number().int(),
    briefingReceipts:z.number().int(),briefingsRead:z.number().int(),briefingsAcknowledged:z.number().int(),
    broadcastReceipts:z.number().int(),broadcastsRead:z.number().int(),urgentUnread:z.number().int(),
  }),
  holds:z.object({
    active:z.number().int(),
    modules:z.array(z.string()),
    unitHolds:z.number().int().optional(),
    userHolds:z.number().int().optional(),
  }),
  operations:z.object({
    tasks:z.object({
      open:z.number().int(),
      inProgress:z.number().int(),
      blocked:z.number().int(),
      overdue:z.number().int(),
      unassigned:z.number().int(),
      completed:z.number().int(),
    }),
    incidents:z.object({open:z.number().int(),critical:z.number().int()}),
    cases:z.object({open:z.number().int()}),
    specialistQueues:z.object({
      labPending:z.number().int(),
      labAwaitingApproval:z.number().int(),
      forensicsPending:z.number().int(),
      forensicsAwaitingApproval:z.number().int(),
      medicalActive:z.number().int(),
      courtOpen:z.number().int(),
    }),
    evaluation:z.object({
      objectives:z.number().int(),
      observations:z.number().int(),
      aarStatus:z.enum(['ACTIVE','LOCKED','PUBLISHED']),
    }),
  }).optional(),
  teamProgress:z.array(z.object({
    unitId:z.string().uuid(),
    name:z.string(),
    code:z.string(),
    memberCount:z.number().int(),
    openTasks:z.number().int(),
    blockedTasks:z.number().int(),
    overdueTasks:z.number().int(),
    activeHolds:z.number().int(),
    briefingsTotal:z.number().int(),
    briefingsAcknowledged:z.number().int(),
  })).optional(),
  recentActivity:z.array(z.object({
    id:z.string().uuid(),
    activityType:z.string(),
    occurredAt:z.string(),
    title:z.string(),
    summary:z.string().nullable(),
    actorName:z.string().nullable(),
  })).optional(),
});
export type ExconDashboardResponse = z.infer<typeof ExconDashboardResponseSchema>;
