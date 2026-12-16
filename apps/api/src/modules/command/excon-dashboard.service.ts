import { Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, count, desc, eq, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { AuthorizationService } from '../authorization/authorization.service.js';
import {
  events, commandDefconStates, scenarioPhases, scenarioInjects,
  exerciseBroadcastPlans, organizationalUnits, eventMemberships, membershipUnitAssignments, users,
  scenarioBriefingReceipts, scenarioInjectReleases, notifications, operationalHolds, scenarioClocks, calculateScenarioTime,
  operationalTasks, incidents, cases, labAnalyses, forensicAnalyses, medicalEncounters, courtRequests,
  evaluationObjectives, evaluationObservations, activityEvents, resources,
} from '@cyris/db';
import { Permissions } from '@cyris/shared';
import type { AuthenticatedUser } from '../auth/session.service.js';
import type { ExconDashboardResponse } from '@cyris/contracts';

type StatusRow = {status:string; n:number};
/** Safely convert zero-or-more grouped database rows into an explicit counter. */
export function statusCounter(rows:StatusRow[],status:string):number {
  return rows.find(row=>row.status===status)?.n??0;
}

@Injectable()
export class ExconDashboardService {
  constructor(private readonly database:DatabaseService,private readonly authz:AuthorizationService) {}

  async overview(eventId:string,actor:AuthenticatedUser):Promise<ExconDashboardResponse> {
    // Explicit organizer permission is essential: scenario drafts and future
    // inject titles must never leak to ordinary participants.
    await this.authz.assertAuthorized({
      user:actor,permission:Permissions.SCENARIO_MANAGE,context:{eventId},
    });
    const db=this.database.client;
    const now=new Date();
    const nowIso=now.toISOString();
    const [event]=await db.select({
      id:events.id,name:events.name,status:events.status,timezone:events.defaultTimezone,
    }).from(events).where(eq(events.id,eventId)).limit(1);
    if(!event)throw new NotFoundException('Exercise not found');

    const activeHoldWindow=and(
      eq(operationalHolds.eventId,eventId),
      isNull(operationalHolds.restoredAt),
      lte(operationalHolds.startsAt,now),
      or(isNull(operationalHolds.expiresAt),gt(operationalHolds.expiresAt,now)),
    );
    const liveHold=and(activeHoldWindow,eq(operationalHolds.targetType,'EVENT'));
    const [
      defconRows, phaseRows, injectRows, planRows, nextInjectRows,
      nextPlanRows, memberRows, teamRows, briefingRows, messageRows,
      recentMessageRows, holdRows, allLiveHolds, clockRows,
      taskAggRows, incidentAggRows, caseAggRows, labAggRows,
      forensicsAggRows, medicalAggRows, courtAggRows, objectiveRows,
      observationCountRows, activeUnits, unitMemberCounts, unitTaskCounts,
      unitHoldCounts, unitBriefingCounts, activityRows,
    ]=await Promise.all([
      db.select({level:commandDefconStates.level,updatedAt:commandDefconStates.updatedAt})
        .from(commandDefconStates).where(eq(commandDefconStates.eventId,eventId)).limit(1),
      db.select({id:scenarioPhases.id,code:scenarioPhases.code,title:scenarioPhases.title,status:scenarioPhases.status,sequence:scenarioPhases.sequence,plannedStartAt:scenarioPhases.plannedStartAt,plannedEndAt:scenarioPhases.plannedEndAt})
        .from(scenarioPhases).where(eq(scenarioPhases.eventId,eventId)).orderBy(asc(scenarioPhases.sequence),asc(scenarioPhases.id)),
      db.select({status:scenarioInjects.status,n:count()})
        .from(scenarioInjects).where(eq(scenarioInjects.eventId,eventId)).groupBy(scenarioInjects.status),
      db.select({status:exerciseBroadcastPlans.status,n:count()})
        .from(exerciseBroadcastPlans).where(eq(exerciseBroadcastPlans.eventId,eventId)).groupBy(exerciseBroadcastPlans.status),
      db.select({id:scenarioInjects.id,number:scenarioInjects.injectNumber,title:scenarioInjects.title,
        status:scenarioInjects.status,priority:scenarioInjects.priority,scheduledAt:scenarioInjects.scheduledAt})
        .from(scenarioInjects).where(and(eq(scenarioInjects.eventId,eventId),
          inArray(scenarioInjects.status,['READY','SCHEDULED','BLOCKED'])))
        .orderBy(sql`CASE WHEN ${scenarioInjects.status}='READY' THEN 0 WHEN ${scenarioInjects.status}='SCHEDULED' THEN 1 ELSE 2 END`,
          asc(scenarioInjects.scheduledAt),asc(scenarioInjects.injectNumber)).limit(8),
      db.select({id:exerciseBroadcastPlans.id,title:exerciseBroadcastPlans.title,kind:exerciseBroadcastPlans.kind,
        scheduledAt:exerciseBroadcastPlans.scheduledAt,audience:exerciseBroadcastPlans.audience,
        unitName:organizationalUnits.name})
        .from(exerciseBroadcastPlans)
        .leftJoin(organizationalUnits,eq(organizationalUnits.id,exerciseBroadcastPlans.unitId))
        .where(and(eq(exerciseBroadcastPlans.eventId,eventId),eq(exerciseBroadcastPlans.status,'SCHEDULED')))
        .orderBy(asc(exerciseBroadcastPlans.scheduledAt)).limit(8),
      db.select({n:count()}).from(eventMemberships)
        .innerJoin(users,eq(users.id,eventMemberships.userId))
        .where(and(eq(eventMemberships.eventId,eventId),eq(eventMemberships.status,'ACTIVE'),eq(users.status,'ACTIVE'))),
      db.select({n:count()}).from(organizationalUnits)
        .where(and(eq(organizationalUnits.eventId,eventId),isNull(organizationalUnits.archivedAt))),
      db.select({
        total:count(),
        read:sql<number>`count(${scenarioBriefingReceipts.readAt})::int`,
        acknowledged:sql<number>`count(${scenarioBriefingReceipts.acknowledgedAt})::int`,
      }).from(scenarioBriefingReceipts)
        .innerJoin(scenarioInjectReleases,eq(scenarioInjectReleases.id,scenarioBriefingReceipts.releaseId))
        .where(eq(scenarioInjectReleases.eventId,eventId)),
      db.select({
        total:count(),read:sql<number>`count(${notifications.readAt})::int`,
        urgentUnread:sql<number>`count(*) FILTER (WHERE ${notifications.severity}='URGENT' AND ${notifications.readAt} IS NULL)::int`,
      }).from(notifications).where(and(eq(notifications.eventId,eventId),
        eq(notifications.templateKey,'exercise.broadcast'))),
      db.select({
        id:notifications.sourceEventId,
        title:sql<string>`max(${notifications.templateParams}->>'title')`,
        kind:sql<string>`max(${notifications.templateParams}->>'kind')`,
        delivered:count(),
        read:sql<number>`count(${notifications.readAt})::int`,
        sentAt:sql<Date>`max(${notifications.createdAt})`,
      }).from(notifications).where(and(eq(notifications.eventId,eventId),
        eq(notifications.templateKey,'exercise.broadcast')))
        .groupBy(notifications.sourceEventId)
        .orderBy(desc(sql`max(${notifications.createdAt})`)).limit(6),
      db.select({id:operationalHolds.id,module:operationalHolds.module})
        .from(operationalHolds).where(liveHold),
      db.select({targetType:operationalHolds.targetType,n:count()})
        .from(operationalHolds).where(activeHoldWindow).groupBy(operationalHolds.targetType),
      db.select().from(scenarioClocks).where(eq(scenarioClocks.eventId,eventId)).limit(1),
      db.select({
        open:sql<number>`count(*) FILTER (WHERE ${operationalTasks.status} IN ('OPEN','ACKNOWLEDGED'))::int`,
        inProgress:sql<number>`count(*) FILTER (WHERE ${operationalTasks.status} = 'IN_PROGRESS')::int`,
        blocked:sql<number>`count(*) FILTER (WHERE ${operationalTasks.status} = 'BLOCKED')::int`,
        overdue:sql<number>`count(*) FILTER (WHERE ${operationalTasks.dueAt} < ${nowIso}::timestamptz AND ${operationalTasks.status} NOT IN ('COMPLETED','CANCELLED'))::int`,
        unassigned:sql<number>`count(*) FILTER (WHERE ${operationalTasks.assignedUserId} IS NULL AND ${operationalTasks.assignedUnitId} IS NULL AND ${operationalTasks.status} NOT IN ('COMPLETED','CANCELLED'))::int`,
        completed:sql<number>`count(*) FILTER (WHERE ${operationalTasks.status} = 'COMPLETED')::int`,
      }).from(operationalTasks).where(eq(operationalTasks.eventId,eventId)),
      db.select({
        open:sql<number>`count(*) FILTER (WHERE ${incidents.status} NOT IN ('RESOLVED','CLOSED','ARCHIVED'))::int`,
        critical:sql<number>`count(*) FILTER (WHERE ${incidents.priority} IN ('CRITICAL','URGENT','HIGH') AND ${incidents.status} NOT IN ('RESOLVED','CLOSED','ARCHIVED'))::int`,
      }).from(incidents)
        .innerJoin(resources,eq(resources.id,incidents.id))
        .where(eq(resources.eventId,eventId)),
      db.select({
        open:sql<number>`count(*) FILTER (WHERE ${cases.status} NOT IN ('CLOSED','ARCHIVED'))::int`,
      }).from(cases)
        .innerJoin(resources,eq(resources.id,cases.id))
        .where(eq(resources.eventId,eventId)),
      db.select({
        pending:sql<number>`count(*) FILTER (WHERE ${labAnalyses.status} IN ('REQUESTED','SAMPLE_RECEIVED','IN_PROGRESS'))::int`,
        awaitingApproval:sql<number>`count(*) FILTER (WHERE ${labAnalyses.status} = 'COMPLETED')::int`,
      }).from(labAnalyses)
        .innerJoin(resources,eq(resources.id,labAnalyses.id))
        .where(eq(resources.eventId,eventId)),
      db.select({
        pending:sql<number>`count(*) FILTER (WHERE ${forensicAnalyses.status} IN ('REQUESTED','ACCEPTED','IN_PROGRESS'))::int`,
        awaitingApproval:sql<number>`count(*) FILTER (WHERE ${forensicAnalyses.status} = 'COMPLETED')::int`,
      }).from(forensicAnalyses).where(eq(forensicAnalyses.eventId,eventId)),
      db.select({
        active:sql<number>`count(*) FILTER (WHERE ${medicalEncounters.status} NOT IN ('CLOSED','DECEASED'))::int`,
      }).from(medicalEncounters).where(eq(medicalEncounters.eventId,eventId)),
      db.select({
        open:sql<number>`count(*) FILTER (WHERE ${courtRequests.status} IN ('OPEN','IN_PROGRESS'))::int`,
      }).from(courtRequests).where(eq(courtRequests.eventId,eventId)),
      db.select({status:evaluationObjectives.status})
        .from(evaluationObjectives).where(eq(evaluationObjectives.eventId,eventId)),
      db.select({n:count()}).from(evaluationObservations).where(eq(evaluationObservations.eventId,eventId)),
      db.select({id:organizationalUnits.id,name:organizationalUnits.name,slug:organizationalUnits.slug})
        .from(organizationalUnits)
        .where(and(eq(organizationalUnits.eventId,eventId),isNull(organizationalUnits.archivedAt)))
        .orderBy(asc(organizationalUnits.name)),
      db.select({
        unitId:membershipUnitAssignments.unitId,
        n:sql<number>`count(DISTINCT ${eventMemberships.userId})::int`,
      }).from(membershipUnitAssignments)
        .innerJoin(eventMemberships,eq(eventMemberships.id,membershipUnitAssignments.membershipId))
        .innerJoin(users,eq(users.id,eventMemberships.userId))
        .where(and(eq(eventMemberships.eventId,eventId),eq(eventMemberships.status,'ACTIVE'),eq(users.status,'ACTIVE')))
        .groupBy(membershipUnitAssignments.unitId),
      db.select({
        unitId:operationalTasks.assignedUnitId,
        open:sql<number>`count(*) FILTER (WHERE ${operationalTasks.status} IN ('OPEN','ACKNOWLEDGED','IN_PROGRESS'))::int`,
        blocked:sql<number>`count(*) FILTER (WHERE ${operationalTasks.status} = 'BLOCKED')::int`,
        overdue:sql<number>`count(*) FILTER (WHERE ${operationalTasks.dueAt} < ${nowIso}::timestamptz AND ${operationalTasks.status} NOT IN ('COMPLETED','CANCELLED'))::int`,
      }).from(operationalTasks)
        .where(eq(operationalTasks.eventId,eventId))
        .groupBy(operationalTasks.assignedUnitId),
      db.select({
        unitId:operationalHolds.targetId,
        n:count(),
      }).from(operationalHolds)
        .where(and(activeHoldWindow,eq(operationalHolds.targetType,'UNIT')))
        .groupBy(operationalHolds.targetId),
      db.select({
        unitId:membershipUnitAssignments.unitId,
        total:count(),
        acknowledged:sql<number>`count(${scenarioBriefingReceipts.acknowledgedAt})::int`,
      }).from(scenarioBriefingReceipts)
        .innerJoin(scenarioInjectReleases,eq(scenarioInjectReleases.id,scenarioBriefingReceipts.releaseId))
        .innerJoin(eventMemberships,and(
          eq(eventMemberships.eventId,scenarioInjectReleases.eventId),
          eq(eventMemberships.userId,scenarioBriefingReceipts.userId),
          eq(eventMemberships.status,'ACTIVE'),
        ))
        .innerJoin(membershipUnitAssignments,eq(membershipUnitAssignments.membershipId,eventMemberships.id))
        .where(eq(scenarioInjectReleases.eventId,eventId))
        .groupBy(membershipUnitAssignments.unitId),
      db.select({
        id:activityEvents.id,
        activityType:activityEvents.activityType,
        occurredAt:activityEvents.occurredAt,
        title:activityEvents.title,
        summary:activityEvents.summary,
        actorName:users.displayName,
      }).from(activityEvents)
        .leftJoin(users,eq(users.id,activityEvents.actorUserId))
        .where(eq(activityEvents.eventId,eventId))
        .orderBy(desc(activityEvents.occurredAt),desc(activityEvents.id))
        .limit(10),
    ]);

    const clock=clockRows[0];
    const activePhase=phaseRows.find(row=>row.status==='ACTIVE')??null;
    const injectN=(status:string)=>statusCounter(injectRows,status);
    const planN=(status:string)=>statusCounter(planRows,status);
    const isLocked=objectiveRows.some(o=>o.status==='LOCKED');
    const isPublished=objectiveRows.length>0&&objectiveRows.every(o=>o.status==='PUBLISHED');
    const memberByUnit=new Map(unitMemberCounts.map(r=>[r.unitId,r.n]));
    const tasksByUnit=new Map(unitTaskCounts.filter(r=>r.unitId).map(r=>[r.unitId!,r]));
    const holdsByUnit=new Map(unitHoldCounts.filter(r=>r.unitId).map(r=>[r.unitId!,Number(r.n)]));
    const briefingsByUnit=new Map(unitBriefingCounts.map(r=>[r.unitId,r]));
    const liveTypeCount=(t:string)=>Number(allLiveHolds.find(r=>r.targetType===t)?.n??0);

    return {
      asOf:now.toISOString(),event,
      defcon:{level:defconRows[0]?.level??null,updatedAt:defconRows[0]?.updatedAt?.toISOString()??null},
      activePhase:activePhase&&{id:activePhase.id,code:activePhase.code,title:activePhase.title},
      phases:{total:phaseRows.length,completed:phaseRows.filter(row=>row.status==='COMPLETED').length},
      scenarioClock:{mode:clock?.mode??'REAL_TIME',scenarioTime:calculateScenarioTime(clock,now).toISOString(),paused:Boolean(clock?.pausedAt||clock?.pausedScenarioTime),speedMultiplier:clock?.speedMultiplier??1},
      phaseTimeline:phaseRows.map(row=>({...row,plannedStartAt:row.plannedStartAt?.toISOString()??null,plannedEndAt:row.plannedEndAt?.toISOString()??null})),
      injects:{
        total:injectRows.reduce((n,row)=>n+row.n,0),ready:injectN('READY'),
        blocked:injectN('BLOCKED'),scheduled:injectN('SCHEDULED'),
        released:injectN('RELEASED'),draft:injectN('DRAFT'),
      },
      upcomingInjects:nextInjectRows.map(item=>({...item,scheduledAt:item.scheduledAt?.toISOString()??null})),
      broadcasts:{draft:planN('DRAFT'),scheduled:planN('SCHEDULED'),failed:planN('FAILED'),sent:planN('SENT')},
      upcomingBroadcasts:nextPlanRows.map(item=>({
        ...item,scheduledAt:item.scheduledAt!.toISOString(),
      })),
      recentBroadcasts:recentMessageRows.map(item=>({
        id:item.id??'',title:item.title,kind:item.kind,
        delivered:item.delivered,read:item.read,
        sentAt:new Date(item.sentAt).toISOString(),
      })),
      participation:{
        activeUsers:memberRows[0]?.n??0,activeTeams:teamRows[0]?.n??0,
        briefingReceipts:briefingRows[0]?.total??0,
        briefingsRead:briefingRows[0]?.read??0,briefingsAcknowledged:briefingRows[0]?.acknowledged??0,
        broadcastReceipts:messageRows[0]?.total??0,
        broadcastsRead:messageRows[0]?.read??0,urgentUnread:messageRows[0]?.urgentUnread??0,
      },
      holds:{
        active:holdRows.length,
        modules:[...new Set(holdRows.map(row=>row.module))].sort(),
        unitHolds:liveTypeCount('UNIT'),
        userHolds:liveTypeCount('USER'),
      },
      operations:{
        tasks:{
          open:taskAggRows[0]?.open??0,
          inProgress:taskAggRows[0]?.inProgress??0,
          blocked:taskAggRows[0]?.blocked??0,
          overdue:taskAggRows[0]?.overdue??0,
          unassigned:taskAggRows[0]?.unassigned??0,
          completed:taskAggRows[0]?.completed??0,
        },
        incidents:{
          open:incidentAggRows[0]?.open??0,
          critical:incidentAggRows[0]?.critical??0,
        },
        cases:{open:caseAggRows[0]?.open??0},
        specialistQueues:{
          labPending:labAggRows[0]?.pending??0,
          labAwaitingApproval:labAggRows[0]?.awaitingApproval??0,
          forensicsPending:forensicsAggRows[0]?.pending??0,
          forensicsAwaitingApproval:forensicsAggRows[0]?.awaitingApproval??0,
          medicalActive:medicalAggRows[0]?.active??0,
          courtOpen:courtAggRows[0]?.open??0,
        },
        evaluation:{
          objectives:objectiveRows.length,
          observations:Number(observationCountRows[0]?.n??0),
          aarStatus:isPublished?'PUBLISHED':isLocked?'LOCKED':'ACTIVE',
        },
      },
      teamProgress:activeUnits.map(unit=>{
        const taskStat=tasksByUnit.get(unit.id);
        const briefStat=briefingsByUnit.get(unit.id);
        return {
          unitId:unit.id,
          name:unit.name,
          code:unit.slug.toUpperCase(),
          memberCount:memberByUnit.get(unit.id)??0,
          openTasks:taskStat?.open??0,
          blockedTasks:taskStat?.blocked??0,
          overdueTasks:taskStat?.overdue??0,
          activeHolds:holdsByUnit.get(unit.id)??0,
          briefingsTotal:Number(briefStat?.total??0),
          briefingsAcknowledged:briefStat?.acknowledged??0,
        };
      }),
      recentActivity:activityRows.map(row=>({
        id:row.id,
        activityType:row.activityType,
        occurredAt:row.occurredAt.toISOString(),
        title:row.title,
        summary:row.summary??null,
        actorName:row.actorName??null,
      })),
    };
  }
}
