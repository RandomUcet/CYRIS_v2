import { Injectable, Logger, NotFoundException, ForbiddenException } from '@nestjs/common';
import { eq, and, isNull, desc, or, inArray, lte } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { PreferencesService } from '../preferences/preferences.service.js';
import { InAppNotificationProvider } from './providers/in-app-notification.provider.js';
import { NotificationEmailOutboxService, type NotificationEmailPayload } from './notification-email-outbox.service.js';
import { notifications, users, labAnalyses, forensicAnalyses, medicalEncounters, courtRequests, courtCases, resources, eventMemberships, membershipUnitAssignments, organizationalUnits, evidenceCustodyDispatches, evidence, previewTeamAccounts, events, operationalTasks } from '@cyris/db';
import { generateId, Permissions } from '@cyris/shared';
import { ResourceAccessService } from '../resources/resource-access.service.js';
import { canRespondToUnit } from '../court/court-recipient-policy.js';
import { AuthorizationService } from '../authorization/authorization.service.js';
import { readModuleImpacts } from '../disruptions/read-module-impacts.js';
import { serviceModuleForAction } from '../disruptions/module-resources.js';
import type {
  CreateNotificationInput,
  NotificationItem,
  NotificationListResponse,
  NotificationSeverityValue,
  ServiceModule, RestrictedServiceMode,
} from '@cyris/contracts';

const analysisNotificationKeys = new Set([
  'lab.request.status', 'lab.assigned', 'forensics.request.status', 'forensics.assigned',
]);

type NotificationTransaction = Pick<DatabaseService['client'], 'select' | 'insert'>;

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly preferencesService: PreferencesService,
    private readonly inAppProvider: InAppNotificationProvider,
    private readonly emailOutbox: NotificationEmailOutboxService,
    private readonly authorization: AuthorizationService
  ) {}

  /**
   * Emits an operational notification with deduplication, preferences evaluation,
   * and multi-provider dispatch (in-app, email).
   */
  async emit(input: CreateNotificationInput, transaction?: NotificationTransaction): Promise<NotificationItem | null> {
    if (transaction) return this.persist(input, transaction);
    return this.databaseService.client.transaction((db) => this.persist(input, db));
  }

  private async persist(input: CreateNotificationInput, db: NotificationTransaction): Promise<NotificationItem | null> {
    // 1. Deduplication check if sourceEventId provided
    if (input.sourceEventId) {
      const [existing] = await db
        .select()
        .from(notifications)
        .where(
          and(
            eq(notifications.sourceEventId, input.sourceEventId),
            eq(notifications.userId, input.userId),
            eq(notifications.type, input.type)
          )
        )
        .limit(1);

      if (existing) {
        this.logger.debug(
          `Duplicate notification suppressed: sourceEventId=${input.sourceEventId}, user=${input.userId}, type=${input.type}`
        );
        return this.mapToItem(existing);
      }
    }

    // 2. Fetch recipient user details & preferences
    const [recipient] = await db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, input.userId))
      .limit(1);

    if (!recipient) {
      this.logger.warn(`Notification emission skipped: recipient user ${input.userId} not found`);
      return null;
    }

    const preferences = await this.preferencesService.getUserPreferences(input.userId, false, db);

    // 3. Evaluate channels and category filters
    const isMandatory = input.isMandatory ?? false;
    const canDeliverInApp = isMandatory || preferences.notificationChannels.inApp !== false;
    const canDeliverEmail = preferences.notificationChannels.email !== false;

    const notificationItem: NotificationItem = {
      id: generateId(),
      userId: input.userId,
      eventId: input.eventId ?? null,
      type: input.type,
      severity: (input.severity ?? 'INFO') as NotificationSeverityValue,
      templateKey: input.templateKey,
      templateParams: input.templateParams ?? {},
      resourceId: input.resourceId ?? null,
      actionUrl: input.actionUrl ?? null,
      sourceEventId: input.sourceEventId ?? null,
      readAt: null,
      dismissedAt: null,
      createdAt: new Date().toISOString(),
    };

    if (canDeliverInApp) await this.inAppProvider.persist(notificationItem, db);
    if (canDeliverEmail) await this.emailOutbox.enqueue(notificationItem, recipient.email, db);
    return notificationItem;
  }

  async approvedEmail(payload: NotificationEmailPayload): Promise<{ address: string; locale: string } | undefined> {
    const db = this.databaseService.client;
    const [user] = await db.select({
      id: users.id, email: users.email, displayName: users.displayName, status: users.status, testExpiresAt: users.testExpiresAt,
    }).from(users)
      .leftJoin(previewTeamAccounts, eq(previewTeamAccounts.userId, users.id))
      .where(and(eq(users.id, payload.userId), eq(users.status, 'ACTIVE'), isNull(previewTeamAccounts.userId))).limit(1);
    if (!user || (user.testExpiresAt && user.testExpiresAt <= new Date()) || !this.emailOutbox.matchesMailbox(payload, user.email)) return;

    const { eventId, resourceId, templateKey, sourceEventId } = payload;
    if (eventId) {
      const [membership] = await db.select({ status: events.status }).from(eventMemberships)
        .innerJoin(events, eq(events.id, eventMemberships.eventId))
        .where(and(eq(eventMemberships.userId, user.id), eq(eventMemberships.eventId, eventId), eq(eventMemberships.status, 'ACTIVE'))).limit(1);
      if (!membership || ['CLOSED', 'ARCHIVED'].includes(membership.status)) return;
    }

    const preferences = await this.preferencesService.getUserPreferences(user.id, false);
    if (preferences.notificationChannels.email === false) return;
    if (!await this.canShowModule(eventId, templateKey, user.id, resourceId, sourceEventId)) return;

    if (templateKey === 'task.assigned') {
      if (!eventId || !resourceId) return;
      const [task] = await db.select({ id: operationalTasks.id }).from(operationalTasks)
        .where(and(eq(operationalTasks.id, resourceId), eq(operationalTasks.eventId, eventId), eq(operationalTasks.assignedUserId, user.id))).limit(1);
      if (!task || !await new ResourceAccessService(this.databaseService, this.authorization)
        .canAccessResource(user, resourceId, Permissions.TASK_READ)) return;
    } else if (resourceId && !analysisNotificationKeys.has(templateKey)) {
      // Other resource-backed notification producers currently persist in-app only.
      return;
    }

    return { address: user.email, locale: preferences.locale };
  }

  /**
   * Retrieves active notifications for user, grouped into new and earlier items.
   */
  async getNotifications(userId: string, eventId?: string): Promise<NotificationListResponse> {
    const db = this.databaseService.client;

    const conditions = [
      eq(notifications.userId, userId),
      isNull(notifications.dismissedAt),
    ];

    if (eventId) {
      conditions.push(or(eq(notifications.eventId,eventId),and(isNull(notifications.eventId),eq(notifications.templateKey,'platform.health.degraded')))!)
    }

    const rows = await db
      .select()
      .from(notifications)
      .where(and(...conditions))
      .orderBy(desc(notifications.createdAt))
      .limit(100);

    const newItems: NotificationItem[] = [];
    const earlierItems: NotificationItem[] = [];

    const canShow=this.moduleVisibility(userId);
    for(const row of rows){
      if(!await canShow(row.eventId,row.templateKey,row.resourceId,row.sourceEventId))continue;
      const item = this.mapToItem(row);
      if (!row.readAt) {
        newItems.push(item);
      } else {
        earlierItems.push(item);
      }
    }

    return {
      unreadCount: newItems.length,
      newItems,
      earlierItems,
    };
  }

  /**
   * Marks a notification as read or unread.
   * CRITICAL: Modifying notification read status MUST NEVER mutate domain entities.
   */
  async markRead(notificationId: string, userId: string, read: boolean = true): Promise<NotificationItem> {
    const db = this.databaseService.client;
    const [existing] = await db
      .select()
      .from(notifications)
      .where(eq(notifications.id, notificationId))
      .limit(1);

    if (!existing) {
      throw new NotFoundException('Notification not found');
    }

    if (existing.userId !== userId) {
      throw new ForbiddenException('Cannot modify notifications of other users');
    }

    if (!await this.canShowModule(existing.eventId, existing.templateKey, userId,existing.resourceId,existing.sourceEventId)) {
      throw new NotFoundException('Notification not found');
    }

    const [updated] = await db
      .update(notifications)
      .set({
        readAt: read ? new Date() : null,
      })
      .where(eq(notifications.id, notificationId))
      .returning();

    return this.mapToItem(updated);
  }

  /**
   * Marks all unread notifications for a user as read.
   */
  async markAllRead(userId: string, eventId?: string): Promise<{ updatedCount: number }> {
    const db = this.databaseService.client;
    const conditions = [
      eq(notifications.userId, userId),
      isNull(notifications.readAt),
      isNull(notifications.dismissedAt),
    ];

    if (eventId) {
      conditions.push(or(eq(notifications.eventId,eventId),and(isNull(notifications.eventId),eq(notifications.templateKey,'platform.health.degraded')))!)
    }

    // Only acknowledge groups that the recipient could actually see. Grouping
    // in SQL avoids transferring unread notification bodies and UUID lists.
    const readAt=new Date();
    conditions.push(lte(notifications.createdAt,readAt));
    const groups=await db.selectDistinct({eventId:notifications.eventId,templateKey:notifications.templateKey,resourceId:notifications.resourceId,sourceEventId:notifications.sourceEventId})
      .from(notifications).where(and(...conditions));
    const canShow=this.moduleVisibility(userId);
    const allowed=new Map<string|null,Set<string>>();
    const labGroups:NonNullable<ReturnType<typeof and>>[]=[];
    for(const group of groups){
      if(!await canShow(group.eventId,group.templateKey,group.resourceId,group.sourceEventId))continue;
      if(['court.request.created','court.request.responded','evidence.custody.receipt','evidence.custody.resolved'].includes(group.templateKey)&&group.eventId&&group.resourceId&&group.sourceEventId){
        labGroups.push(and(eq(notifications.eventId,group.eventId),eq(notifications.templateKey,group.templateKey),eq(notifications.resourceId,group.resourceId),eq(notifications.sourceEventId,group.sourceEventId))!);continue;
      }
      if((analysisNotificationKeys.has(group.templateKey)||group.templateKey==='medical.handoff')&&group.resourceId&&group.eventId){
        labGroups.push(and(eq(notifications.eventId,group.eventId),eq(notifications.templateKey,group.templateKey),eq(notifications.resourceId,group.resourceId))!);continue;
      }
      const keys=allowed.get(group.eventId)??new Set<string>();
      keys.add(group.templateKey);allowed.set(group.eventId,keys);
    }
    if(!allowed.size&&!labGroups.length)return {updatedCount:0};
    const visible=or(...[...allowed].map(([id,keys])=>and(
      id===null?isNull(notifications.eventId):eq(notifications.eventId,id),
      inArray(notifications.templateKey,[...keys]),
    )),...labGroups);
    const res=await db.update(notifications).set({readAt})
      .where(and(...conditions,visible)).returning({id:notifications.id});

    return { updatedCount: res.length };
  }

  /**
   * Dismisses a notification from the user's notification center.
   */
  async dismiss(notificationId: string, userId: string): Promise<void> {
    const db = this.databaseService.client;
    const [existing] = await db
      .select()
      .from(notifications)
      .where(eq(notifications.id, notificationId))
      .limit(1);

    if (!existing) {
      throw new NotFoundException('Notification not found');
    }

    if (existing.userId !== userId) {
      throw new ForbiddenException('Cannot dismiss notifications of other users');
    }

    if(!await this.canShowModule(existing.eventId,existing.templateKey,userId,existing.resourceId,existing.sourceEventId)){
      throw new NotFoundException('Notification not found');
    }
    await db
      .update(notifications)
      .set({
        dismissedAt: new Date(),
      })
      .where(eq(notifications.id, notificationId));
  }

  /** One request-local lookup per event, and at most one admin check.
   * Never retain authorization across calls; restrictions can change at any time. */
  private moduleVisibility(userId:string){
    const db=this.databaseService.client;
    const impacts=new Map<string,Promise<ReadonlyMap<ServiceModule,RestrictedServiceMode>>>();
    let admin:Promise<boolean>|undefined;
    const isAdmin=()=>admin??=(async()=>{
      const [user]=await db.select({id:users.id,email:users.email,displayName:users.displayName,status:users.status})
        .from(users).where(eq(users.id,userId)).limit(1);
      return Boolean(user&&await this.authorization.authorize({user,permission:Permissions.PLATFORM_MANAGE}));
    })();
    const access=new ResourceAccessService(this.databaseService,this.authorization);
    const labVisibility=new Map<string,Promise<boolean>>();
    return async(eventId:string|null|undefined,templateKey:string,resourceId?:string|null,sourceEventId?:string|null):Promise<boolean>=>{
      if(analysisNotificationKeys.has(templateKey)){
        if(!eventId||!resourceId)return false;
        const key=templateKey+':'+eventId+':'+resourceId;let visible=labVisibility.get(key);
        if(!visible){visible=(async()=>{
          const laboratory = templateKey.startsWith('lab.');
          const assignment = templateKey.endsWith('.assigned');
          const [record] = laboratory
            ? await db.select({
                requestedByUserId: labAnalyses.requestedByUserId,
                requestedFromUnitId: labAnalyses.requestedFromUnitId,
                assignedToUserId: labAnalyses.assignedToUserId,
                assignedUnitId: labAnalyses.assignedUnitId,
                status: labAnalyses.status,
              })
              .from(labAnalyses).innerJoin(resources, eq(resources.id, labAnalyses.id))
              .where(and(eq(labAnalyses.id, resourceId), eq(resources.eventId, eventId), eq(resources.resourceType, 'lab_analysis'))).limit(1)
            : await db.select({
                requestedByUserId: forensicAnalyses.requestedByUserId,
                requestedFromUnitId: forensicAnalyses.requestedFromUnitId,
                assignedToUserId: forensicAnalyses.assignedToUserId,
                assignedUnitId: forensicAnalyses.assignedUnitId,
                status: forensicAnalyses.status,
              })
              .from(forensicAnalyses).innerJoin(resources, eq(resources.id, forensicAnalyses.id))
              .where(and(eq(forensicAnalyses.id, resourceId), eq(forensicAnalyses.eventId, eventId),
                eq(resources.eventId, eventId), eq(resources.resourceType, 'forensic_analysis'))).limit(1);
          if (!record) return false;
          const [user] = await db.select({
            id: users.id, email: users.email, displayName: users.displayName, status: users.status, testExpiresAt: users.testExpiresAt,
          }).from(users).where(eq(users.id, userId)).limit(1);
          if (!user || (user.testExpiresAt && user.testExpiresAt <= new Date())) return false;
          const inUnit = async (unitId: string | null) => {
            if (!unitId) return false;
            const [m] = await db.select({ id: organizationalUnits.id })
              .from(eventMemberships)
              .innerJoin(membershipUnitAssignments, eq(membershipUnitAssignments.membershipId, eventMemberships.id))
              .innerJoin(organizationalUnits, eq(organizationalUnits.id, membershipUnitAssignments.unitId))
              .where(and(
                eq(eventMemberships.eventId, eventId), eq(eventMemberships.userId, userId),
                eq(eventMemberships.status, 'ACTIVE'), eq(organizationalUnits.id, unitId),
                eq(organizationalUnits.eventId, eventId), isNull(organizationalUnits.archivedAt),
              )).limit(1);
            return Boolean(m);
          };
          if (assignment) {
            if (record.assignedToUserId === userId) {
              return access.canAccessResource(user, resourceId, laboratory ? Permissions.LAB_READ : Permissions.FORENSICS_READ);
            }
            if (record.status === 'COMPLETED' && await inUnit(record.assignedUnitId)) {
              return access.canAccessResource(user, resourceId, laboratory ? Permissions.LAB_APPROVE : Permissions.FORENSICS_APPROVE);
            }
            if (!record.assignedToUserId && await inUnit(record.assignedUnitId)) {
              return access.canAccessResource(user, resourceId, laboratory ? Permissions.LAB_WORK : Permissions.FORENSICS_WORK);
            }
            return false;
          }
          const isRequesterOrTeam = record.requestedByUserId === userId
            || (['APPROVED', 'REJECTED'].includes(record.status) && await inUnit(record.requestedFromUnitId));
          if (!isRequesterOrTeam) return false;
          return access.canAccessResource(user, resourceId, laboratory ? Permissions.LAB_READ : Permissions.FORENSICS_READ);
        })();labVisibility.set(key,visible);}
        return visible;
      }
      if(templateKey==='court.request.created'||templateKey==='court.request.responded'){
        const requestId=sourceEventId?.split(':')[0];
        if(!eventId||!resourceId||!requestId||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId))return false;
        const key=templateKey+':'+eventId+':'+resourceId+':'+requestId;
        let visible=labVisibility.get(key);
        if(!visible){visible=(async()=>{
          const [user]=await db.select({id:users.id,email:users.email,displayName:users.displayName,status:users.status,testExpiresAt:users.testExpiresAt}).from(users).where(eq(users.id,userId)).limit(1);
          if(!user||user.status!=='ACTIVE'||(user.testExpiresAt&&user.testExpiresAt<=new Date()))return false;
          const [request]=await db.select({author:courtRequests.requestedByUserId,unitId:courtRequests.requestedFromUnitId,caseUnitId:resources.owningUnitId}).from(courtRequests)
            .innerJoin(courtCases,eq(courtCases.id,courtRequests.courtCaseId)).innerJoin(resources,eq(resources.id,courtCases.id))
            .where(and(eq(courtRequests.id,requestId),eq(courtRequests.eventId,eventId),eq(courtRequests.courtCaseId,resourceId),eq(courtCases.eventId,eventId),eq(resources.eventId,eventId),eq(resources.resourceType,'court_case'))).limit(1);
          if(!request||!await this.authorization.authorize({user,permission:Permissions.COURT_REQUEST_READ,context:{eventId}}))return false;
          if(templateKey==='court.request.responded'){
            if(!await access.canAccessResource(user,resourceId,Permissions.COURT_READ))return false;
            if(request.author===userId)return true;
            if(request.caseUnitId&&request.caseUnitId!==request.unitId){
              const [m]=await db.select({id:organizationalUnits.id}).from(eventMemberships)
                .innerJoin(membershipUnitAssignments,eq(membershipUnitAssignments.membershipId,eventMemberships.id))
                .innerJoin(organizationalUnits,eq(organizationalUnits.id,membershipUnitAssignments.unitId))
                .where(and(eq(eventMemberships.eventId,eventId),eq(eventMemberships.userId,userId),eq(eventMemberships.status,'ACTIVE'),eq(organizationalUnits.id,request.caseUnitId),eq(organizationalUnits.eventId,eventId),isNull(organizationalUnits.archivedAt))).limit(1);
              return Boolean(m);
            }
            return false;
          }
          return canRespondToUnit(this.authorization,user,eventId,request.unitId);
        })();labVisibility.set(key,visible);}
        return visible;
      }
      if(templateKey==='evidence.custody.receipt'||templateKey==='evidence.custody.resolved'){
        if(!eventId||!resourceId||!sourceEventId||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sourceEventId))return false;
        const key=templateKey+':'+eventId+':'+resourceId+':'+sourceEventId;
        let visible=labVisibility.get(key);
        if(!visible){visible=(async()=>{
          const [member]=await db.select({id:users.id,email:users.email,displayName:users.displayName,status:users.status,testExpiresAt:users.testExpiresAt})
            .from(eventMemberships).innerJoin(users,eq(users.id,eventMemberships.userId))
            .leftJoin(previewTeamAccounts,eq(previewTeamAccounts.userId,users.id))
            .where(and(eq(eventMemberships.eventId,eventId),eq(eventMemberships.status,'ACTIVE'),eq(users.id,userId),eq(users.status,'ACTIVE'),isNull(previewTeamAccounts.userId))).limit(1);
          if(!member||(member.testExpiresAt&&member.testExpiresAt<=new Date()))return false;
          const [dispatch]=await db.select({type:evidenceCustodyDispatches.toHolderType,target:evidenceCustodyDispatches.toHolderId,sender:evidenceCustodyDispatches.dispatchedByUserId,status:evidenceCustodyDispatches.status,eventStatus:events.status})
            .from(evidenceCustodyDispatches).innerJoin(evidence,eq(evidence.id,evidenceCustodyDispatches.evidenceId))
            .innerJoin(resources,eq(resources.id,evidence.id)).innerJoin(events,eq(events.id,resources.eventId))
            .where(and(eq(evidenceCustodyDispatches.id,sourceEventId),eq(evidenceCustodyDispatches.evidenceId,resourceId),
              eq(resources.eventId,eventId),eq(resources.resourceType,'evidence'))).limit(1);
          if(!dispatch||!await access.canAccessResource(member,resourceId,Permissions.EVIDENCE_READ))return false;
          if(templateKey==='evidence.custody.resolved')return dispatch.sender===userId&&['ACCEPTED','CANCELLED'].includes(dispatch.status);
          if(dispatch.status!=='PENDING'||['CLOSED','ARCHIVED'].includes(dispatch.eventStatus)||dispatch.sender===userId)return false;
          if(dispatch.type==='USER')return dispatch.target===userId;
          if(dispatch.type!=='UNIT')return false;
          const [unit]=await db.select({id:organizationalUnits.id}).from(eventMemberships)
            .innerJoin(membershipUnitAssignments,eq(membershipUnitAssignments.membershipId,eventMemberships.id))
            .innerJoin(organizationalUnits,eq(organizationalUnits.id,membershipUnitAssignments.unitId))
            .where(and(eq(eventMemberships.eventId,eventId),eq(eventMemberships.userId,userId),eq(eventMemberships.status,'ACTIVE'),
              eq(organizationalUnits.id,dispatch.target),eq(organizationalUnits.eventId,eventId),isNull(organizationalUnits.archivedAt))).limit(1);
          return !!unit;
        })();labVisibility.set(key,visible);}
        return visible;
      }
      if(templateKey==='medical.handoff'){
        if(!eventId||!resourceId)return false;
        const key=templateKey+':'+eventId+':'+resourceId;
        let visible=labVisibility.get(key);
        if(!visible){visible=(async()=>{
          const [user]=await db.select({id:users.id,email:users.email,displayName:users.displayName,status:users.status,testExpiresAt:users.testExpiresAt}).from(users).where(eq(users.id,userId)).limit(1);
          if(!user||user.status!=='ACTIVE'||(user.testExpiresAt&&user.testExpiresAt<=new Date()))return false;
          const [row]=await db.select({id:medicalEncounters.id}).from(medicalEncounters)
            .innerJoin(resources,eq(resources.id,medicalEncounters.id))
            .innerJoin(organizationalUnits,eq(organizationalUnits.id,medicalEncounters.assignedUnitId))
            .innerJoin(membershipUnitAssignments,eq(membershipUnitAssignments.unitId,organizationalUnits.id))
            .innerJoin(eventMemberships,eq(eventMemberships.id,membershipUnitAssignments.membershipId))
            .where(and(eq(medicalEncounters.id,resourceId),eq(medicalEncounters.eventId,eventId),eq(resources.eventId,eventId),
              eq(resources.resourceType,'medical_encounter'),eq(organizationalUnits.eventId,eventId),isNull(organizationalUnits.archivedAt),
              eq(eventMemberships.eventId,eventId),eq(eventMemberships.userId,userId),eq(eventMemberships.status,'ACTIVE'))).limit(1);
          return Boolean(row&&await access.canAccessResource(user,resourceId,Permissions.MEDICAL_READ)&&await access.canAccessResource(user,resourceId,Permissions.MEDICAL_INTERVENE));
        })();labVisibility.set(key,visible);}
        return visible;
      }
      if(templateKey==='platform.health.degraded')return isAdmin();
      const module=serviceModuleForAction(templateKey);
      if(!eventId||!module)return true;
      let pending=impacts.get(eventId);
      if(!pending){pending=readModuleImpacts(db,eventId,userId);impacts.set(eventId,pending);}
      return (await pending).get(module)!=='UNAVAILABLE'||await isAdmin();
    };
  }

  private canShowModule(eventId:string|null|undefined,templateKey:string,userId:string,resourceId?:string|null,sourceEventId?:string|null):Promise<boolean>{
    return this.moduleVisibility(userId)(eventId,templateKey,resourceId,sourceEventId);
  }

  private mapToItem(row: typeof notifications.$inferSelect): NotificationItem {
    return {
      id: row.id,
      userId: row.userId,
      eventId: row.eventId,
      type: row.type,
      severity: row.severity as NotificationSeverityValue,
      templateKey: row.templateKey,
      templateParams: (row.templateParams as Record<string, any>) ?? {},
      resourceId: row.resourceId,
      actionUrl: row.actionUrl,
      sourceEventId: row.sourceEventId,
      readAt: row.readAt ? row.readAt.toISOString() : null,
      dismissedAt: row.dismissedAt ? row.dismissedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
