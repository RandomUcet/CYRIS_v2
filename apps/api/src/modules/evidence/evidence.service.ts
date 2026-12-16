import { Injectable, NotFoundException, BadRequestException, ForbiddenException, ConflictException, Optional } from '@nestjs/common';
import { eq, desc, and, or, isNull, gt, asc, sql, inArray } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { AuthorizationService } from '../authorization/authorization.service.js';
import { ResourceService } from '../resources/resource.service.js';
import { ResourceAccessService } from '../resources/resource-access.service.js';
import { IdentifierAllocatorService } from '../resources/identifier-allocator.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ActivityService } from '../resources/activity.service.js';
import { SearchIndexerService } from '../search/search-indexer.service.js';
import { ChecklistsService } from '../checklists/checklists.service.js';
import type { AuthenticatedUser } from '../auth/session.service.js';
import {
  evidence,
  evidenceCustodyTransfers,evidenceCustodyDispatches,auditEvents,notifications,
  resources,users,eventMemberships,membershipUnitAssignments,organizationalUnits,previewTeamAccounts,events,unitCapabilities,
  type ResourceVisibilityValue,
  type EvidenceStatusValue,
  type CustodyHolderTypeValue,
} from '@cyris/db';
import { generateId, Permissions } from '@cyris/shared';
import {createEvidenceChecklistReceipt,EvidenceChecklistReceiptSchema} from '@cyris/contracts';
import type {
  CreateEvidenceRequest,
  UpdateEvidenceRequest,
  TransferEvidenceRequest,
  EvidenceResponse,
  EvidenceChecklistReceipt,
  EvidenceCustodyTransferResponse,CustodyRecipientQuery,CustodyRecipient,
  DispatchEvidenceRequest,ResolveEvidenceDispatchRequest,EvidenceCustodyDispatchResponse,PendingEvidenceCustody,
} from '@cyris/contracts';

type CustodyTx=Parameters<Parameters<DatabaseService['client']['transaction']>[0]>[0];
type DispatchRow=typeof evidenceCustodyDispatches.$inferSelect;

@Injectable()
export class EvidenceService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly resourceService: ResourceService,
    private readonly resourceAccessService: ResourceAccessService,
    private readonly identifierAllocatorService: IdentifierAllocatorService,
    private readonly auditService: AuditService,
    private readonly activityService: ActivityService,
    private readonly searchIndexerService: SearchIndexerService,
    private readonly authorizationService: AuthorizationService,
    @Optional() private readonly checklistsService?: ChecklistsService
  ) {}

  private get db() {
    return this.databaseService.client;
  }

  async listEvidence(eventId: string, user: AuthenticatedUser): Promise<EvidenceResponse[]> {
    const rows = await this.db
      .select({ ev: evidence, resource: resources, pending: evidenceCustodyDispatches })
      .from(evidence)
      .innerJoin(resources, eq(evidence.id, resources.id))
      .leftJoin(evidenceCustodyDispatches,and(eq(evidenceCustodyDispatches.evidenceId,evidence.id),eq(evidenceCustodyDispatches.status,'PENDING')))
      .where(and(eq(resources.eventId,eventId),eq(resources.resourceType,'evidence')))
      .orderBy(desc(evidence.createdAt));

    const permitted:typeof rows=[];
    for(const row of rows){
      if(await this.resourceAccessService.canAccessResource(user,row.ev.id,Permissions.EVIDENCE_READ))permitted.push(row);
    }
    const names=await this.holderNames(eventId,permitted.map(row=>({type:row.ev.currentHolderType,id:row.ev.currentHolderId})));
    const accessible: EvidenceResponse[] = [];
    for (const r of permitted) {
      accessible.push({
          id: r.ev.id,
          eventId: r.resource.eventId,
          evidenceNumber: r.ev.evidenceNumber,
          title: r.ev.title,
          description: r.ev.description,
          evidenceType: r.ev.evidenceType,
          status: r.ev.status,
          condition: r.ev.condition,
          securedAt: r.ev.securedAt ? r.ev.securedAt.toISOString() : null,
          securedByUserId: r.ev.securedByUserId,
          owningUnitId: r.ev.owningUnitId,
          currentHolderType: r.ev.currentHolderType,
          currentHolderId: r.ev.currentHolderId,
          currentHolderName:names.get(r.ev.currentHolderType+':'+r.ev.currentHolderId)??null,
          pendingCustody:r.pending?await this.pendingForViewer(eventId,r.ev.id,r.pending,user):null,
          visibility: r.resource.visibility,
          createdAt: r.ev.createdAt.toISOString(),
          updatedAt: r.ev.updatedAt.toISOString(),
      });
    }
    return accessible;
  }

  async createEvidence(
    eventId: string,
    data: CreateEvidenceRequest,
    user: AuthenticatedUser
  ): Promise<EvidenceResponse> {
    await this.authorizationService.assertAuthorized({user,permission:Permissions.EVIDENCE_CREATE,context:{eventId,unitId:data.owningUnitId,resourceOwnerId:user.id}});
    const evidenceId = generateId();
    const nowIso = new Date().toISOString();
    let checklist: EvidenceChecklistReceipt | null = null;
    if (data.collectionChecklist) {
      if ('templateId' in data.collectionChecklist) {
        if (!this.checklistsService) {
          throw new BadRequestException('Checklist template service unavailable');
        }
        checklist = (await this.checklistsService.buildSubmissionSnapshot(
          eventId,
          'EVIDENCE_COLLECTION',
          data.collectionChecklist,
          user.id,
          nowIso,
          data.evidenceType
        )) as EvidenceChecklistReceipt;
      } else {
        checklist = createEvidenceChecklistReceipt(data.evidenceType, data.collectionChecklist, user.id, nowIso);
        if (!checklist) {
          throw new BadRequestException('Checklist must match the evidence type, with unique answers and reasons for exceptions');
        }
      }
    }

    return this.db.transaction(async (tx) => {
      const [event]=await tx.select({status:events.status}).from(events).where(eq(events.id,eventId)).for('update').limit(1);
      if(!event||['CLOSED','ARCHIVED'].includes(event.status))throw new BadRequestException('Exercise is read-only');
      if(data.owningUnitId){
        const [unit]=await tx.select({id:organizationalUnits.id}).from(organizationalUnits).where(and(eq(organizationalUnits.id,data.owningUnitId),eq(organizationalUnits.eventId,eventId),isNull(organizationalUnits.archivedAt))).limit(1);
        if(!unit)throw new BadRequestException('Owning unit is unavailable in this exercise');
      }
      await this.assertCustodyRecipient(eventId,data.currentHolderType,data.currentHolderId,tx);
      if(data.securedByUserId&&data.securedByUserId!==user.id)await this.assertCustodyRecipient(eventId,'USER',data.securedByUserId,tx);
      if(data.caseId){
        const [linked]=await tx.select({id:resources.id}).from(resources).where(and(eq(resources.id,data.caseId),eq(resources.eventId,eventId),eq(resources.resourceType,'case'))).limit(1);
        if(!linked)throw new BadRequestException('Case is unavailable in this exercise');
        await this.resourceAccessService.assertCanAccessResource(user,data.caseId,Permissions.CASE_READ,tx);
      }
      // 1. Allocate sequential identifier (e.g. E-0001)
      const evidenceNumber = await this.identifierAllocatorService.allocate(
        eventId,
        'E',
        'E',
        tx
      );

      // 2. Create base resource
      await this.resourceService.registerResource(eventId, 'evidence', {
        id: evidenceId,
        visibility: data.visibility as ResourceVisibilityValue,
        owningUnitId: data.owningUnitId,
        ownerUserId: user.id,
        txClient: tx,
      });

      // 3. Create evidence domain row with identical ID
      const [created] = await tx
        .insert(evidence)
        .values({
          id: evidenceId,
          evidenceNumber,
          title: data.title,
          description: data.description ?? null,
          evidenceType: data.evidenceType,
          status: data.status,
          condition: data.condition ?? null,
          securedAt: data.securedAt ? new Date(data.securedAt) : new Date(),
          securedByUserId: data.securedByUserId ?? user.id,
          owningUnitId: data.owningUnitId ?? null,
          currentHolderType: data.currentHolderType,
          currentHolderId: data.currentHolderId,
        })
        .returning();

      // 4. Initial chain-of-custody transfer entry
      await tx.insert(evidenceCustodyTransfers).values({
        id: generateId(),
        evidenceId,
        occurredAt: new Date(),
        transferredByUserId: user.id,
        fromHolderType: 'STORAGE',
        fromHolderId: 'SCENE_ORIGIN',
        toHolderType: data.currentHolderType,
        toHolderId: data.currentHolderId,
        reason: 'Initial evidence registration & securing',
        notes: data.condition ?? null,
      });

      if (data.caseId) {
        await this.resourceService.createRelationship({
          eventId,
          sourceResourceId: data.caseId,
          targetResourceId: evidenceId,
          relationshipType: 'CASE_EVIDENCE',
          createdByUserId: user.id,
          txClient: tx,
        });
      }

      // 5. Audit
      await this.auditService.record({
        action: 'evidence.created',
        category: 'evidence',
        eventId,
        resourceType: 'evidence',
        resourceId: evidenceId,
        actorUserId: user.id,
        metadata: { evidenceNumber, title: data.title, evidenceType: data.evidenceType, ...(checklist?{collectionChecklist:checklist}:{}) },
        txClient:tx,
      });

      // 6. Activity
      await this.activityService.recordActivity(
        {
          eventId,
          resourceId: evidenceId,
          activityType: 'evidence.registered',
          actorUserId: user.id,
          title: `Registered evidence ${evidenceNumber}: ${data.title}`,
          summary: data.description ?? undefined,
          visibility: data.visibility,
        },
        tx
      );

      // 7. Search outbox
      await this.searchIndexerService.emitSearchUpsert('evidence', evidenceId, tx);

      return {
        id: created!.id,
        eventId,
        evidenceNumber: created!.evidenceNumber,
        title: created!.title,
        description: created!.description,
        evidenceType: created!.evidenceType,
        status: created!.status,
        condition: created!.condition,
        securedAt: created!.securedAt ? created!.securedAt.toISOString() : null,
        securedByUserId: created!.securedByUserId,
        owningUnitId: created!.owningUnitId,
        currentHolderType: created!.currentHolderType,
        currentHolderId: created!.currentHolderId,
        visibility: data.visibility || 'EVENT',
        collectionChecklist:checklist,
        createdAt: created!.createdAt.toISOString(),
        updatedAt: created!.updatedAt.toISOString(),
      };
    });
  }

  async getEvidence(
    eventId: string,
    evidenceId: string,
    user: AuthenticatedUser
  ): Promise<EvidenceResponse> {
    await this.resourceAccessService.assertCanAccessResource(user, evidenceId, Permissions.EVIDENCE_READ);

    const [row] = await this.db
      .select({ ev: evidence, resource: resources, pending:evidenceCustodyDispatches })
      .from(evidence)
      .innerJoin(resources, eq(evidence.id, resources.id))
      .leftJoin(evidenceCustodyDispatches,and(eq(evidenceCustodyDispatches.evidenceId,evidence.id),eq(evidenceCustodyDispatches.status,'PENDING')))
      .where(and(eq(evidence.id,evidenceId),eq(resources.eventId,eventId),eq(resources.resourceType,'evidence')))
      .limit(1);

    if (!row || row.resource.eventId !== eventId) {
      throw new NotFoundException(`Evidence '${evidenceId}' not found`);
    }

    const custodyRows = await this.getCustodyHistory(eventId, evidenceId, user);
    const pending=row.pending;
    const pendingCustody=pending?await this.pendingForViewer(eventId,evidenceId,pending,user):null;
    const [registration]=await this.db.select({metadata:auditEvents.metadata}).from(auditEvents).where(and(eq(auditEvents.eventId,eventId),eq(auditEvents.resourceId,evidenceId),eq(auditEvents.resourceType,'evidence'),eq(auditEvents.action,'evidence.created'))).orderBy(asc(auditEvents.occurredAt),asc(auditEvents.id)).limit(1);
    const checklist=EvidenceChecklistReceiptSchema.safeParse((registration?.metadata as {collectionChecklist?:unknown}|undefined)?.collectionChecklist);
    const holderNames=await this.holderNames(eventId,[{type:row.ev.currentHolderType,id:row.ev.currentHolderId}]);

    return {
      id: row.ev.id,
      eventId: row.resource.eventId,
      evidenceNumber: row.ev.evidenceNumber,
      title: row.ev.title,
      description: row.ev.description,
      evidenceType: row.ev.evidenceType,
      status: row.ev.status,
      condition: row.ev.condition,
      securedAt: row.ev.securedAt ? row.ev.securedAt.toISOString() : null,
      securedByUserId: row.ev.securedByUserId,
      owningUnitId: row.ev.owningUnitId,
      currentHolderType: row.ev.currentHolderType,
      currentHolderId: row.ev.currentHolderId,
      currentHolderName:holderNames.get(row.ev.currentHolderType+':'+row.ev.currentHolderId)??null,
      visibility: row.resource.visibility,
      createdAt: row.ev.createdAt.toISOString(),
      updatedAt: row.ev.updatedAt.toISOString(),
      custodyHistory: custodyRows,
      pendingCustody,
      collectionChecklist:checklist.success?checklist.data:null,
    };
  }

  async updateEvidence(
    eventId: string,
    evidenceId: string,
    data: UpdateEvidenceRequest,
    user: AuthenticatedUser
  ): Promise<EvidenceResponse> {
    await this.resourceAccessService.assertCanAccessResource(user, evidenceId, Permissions.EVIDENCE_UPDATE);

    const existing = await this.getEvidence(eventId, evidenceId, user);

    const updatePayload: Record<string, unknown> = { updatedAt: new Date() };
    if (data.title !== undefined) updatePayload.title = data.title;
    if (data.description !== undefined) updatePayload.description = data.description;
    if (data.evidenceType !== undefined) updatePayload.evidenceType = data.evidenceType;
    if (data.condition !== undefined) updatePayload.condition = data.condition;
    if (data.owningUnitId !== undefined || data.currentHolderId !== undefined || data.currentHolderType !== undefined || data.securedByUserId !== undefined || data.securedAt !== undefined || data.caseId !== undefined || data.visibility !== undefined) {
      throw new BadRequestException('Evidence provenance, custody and access must be changed through their dedicated workflows');
    }
    if (data.status !== undefined) updatePayload.status = data.status;

    const updated=await this.db.transaction(async tx=>{
      const [event]=await tx.select({status:events.status}).from(events).where(eq(events.id,eventId)).for('update').limit(1);
      if(!event||['CLOSED','ARCHIVED'].includes(event.status))throw new BadRequestException('Exercise is read-only');
      const [locked]=await tx.select({updatedAt:evidence.updatedAt}).from(evidence).innerJoin(resources,eq(resources.id,evidence.id)).where(and(eq(evidence.id,evidenceId),eq(resources.eventId,eventId))).for('update').limit(1);
      if(!locked||locked.updatedAt.toISOString()!==existing.updatedAt)throw new BadRequestException('Evidence changed; reload before updating');
      await this.resourceAccessService.assertCanAccessResource(user,evidenceId,Permissions.EVIDENCE_UPDATE,tx);
      if(data.status!==undefined&&await this.getPendingDispatch(evidenceId,tx))throw new ConflictException('Resolve the pending dispatch before changing evidence status');
      const [updated] = await tx.update(evidence).set(updatePayload).where(eq(evidence.id,evidenceId)).returning();
      if(!updated)throw new NotFoundException('Evidence not found');

    await this.auditService.record({
      txClient:tx,
      action: 'evidence.updated',
      category: 'evidence',
      eventId,
      resourceType: 'evidence',
      resourceId: evidenceId,
      actorUserId: user.id,
      metadata: { evidenceNumber: updated!.evidenceNumber, title: updated!.title },
    });

    if (data.status && data.status !== existing.status) {
      await this.activityService.recordActivity({
        eventId,
        resourceId: evidenceId,
        activityType: 'evidence.status_changed',
        actorUserId: user.id,
        title: `Evidence ${updated!.evidenceNumber} status changed to ${data.status}`,
        metadata: { from: existing.status, to: data.status },
      },tx);
    }

    await this.searchIndexerService.emitSearchUpsert('evidence', evidenceId,tx);
    return updated;
    });

    return {
      ...existing,
      ...updated!,
      securedAt: updated!.securedAt ? updated!.securedAt.toISOString() : null,
      createdAt: updated!.createdAt.toISOString(),
      updatedAt: updated!.updatedAt.toISOString(),
    };
  }

  /**
   * Transactional chain-of-custody transfer.
   * 1. Validates permissions (evidence.transfer)
   * 2. Appends custody event
   * 3. Updates current holder and status on evidence
   * 4. Audits transfer
   * 5. Creates operational activity
   * 6. Requests search reindex
   * 7. Commits
   */
  async searchRecipients(eventId:string,evidenceId:string,query:CustodyRecipientQuery,user:AuthenticatedUser):Promise<CustodyRecipient[]>{
    await this.resourceAccessService.assertCanAccessResource(user,evidenceId,Permissions.EVIDENCE_TRANSFER);
    const [record]=await this.db.select({id:resources.id}).from(resources).innerJoin(evidence,eq(evidence.id,resources.id)).where(and(eq(resources.id,evidenceId),eq(resources.eventId,eventId))).limit(1);
    if(!record)throw new NotFoundException('Evidence not found');
    if(query.type==='UNIT')return this.db.select({id:organizationalUnits.id,name:organizationalUnits.name}).from(organizationalUnits).where(and(eq(organizationalUnits.eventId,eventId),isNull(organizationalUnits.archivedAt),sql`strpos(lower(${organizationalUnits.name}),lower(${query.q}))>0`)).orderBy(asc(organizationalUnits.name),asc(organizationalUnits.id)).limit(20);
    return this.db.select({id:users.id,name:users.displayName}).from(eventMemberships).innerJoin(users,eq(users.id,eventMemberships.userId)).leftJoin(previewTeamAccounts,eq(previewTeamAccounts.userId,users.id)).where(and(eq(eventMemberships.eventId,eventId),eq(eventMemberships.status,'ACTIVE'),eq(users.status,'ACTIVE'),or(isNull(users.testExpiresAt),gt(users.testExpiresAt,new Date())),isNull(previewTeamAccounts.userId),sql`strpos(lower(${users.displayName}),lower(${query.q}))>0`)).orderBy(asc(users.displayName),asc(users.id)).limit(20);
  }

  private async holderNames(eventId:string,holders:{type:string;id:string}[],db=this.db):Promise<Map<string,string>>{
    const names=new Map<string,string>();const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const ids=(type:string)=>[...new Set(holders.filter(h=>h.type===type&&uuid.test(h.id)).map(h=>h.id))];
    const userIds=ids('USER'),unitIds=ids('UNIT');
    if(userIds.length){const rows=await db.select({id:users.id,name:users.displayName}).from(eventMemberships).innerJoin(users,eq(users.id,eventMemberships.userId)).where(and(eq(eventMemberships.eventId,eventId),inArray(users.id,userIds)));for(const row of rows)names.set('USER:'+row.id,row.name);}
    if(unitIds.length){const rows=await db.select({id:organizationalUnits.id,name:organizationalUnits.name}).from(organizationalUnits).where(and(eq(organizationalUnits.eventId,eventId),inArray(organizationalUnits.id,unitIds)));for(const row of rows)names.set('UNIT:'+row.id,row.name);}
    for(const h of holders)if(h.type==='STORAGE')names.set('STORAGE:'+h.id,h.id==='SCENE_ORIGIN'?'Scene origin':h.id);
    return names;
  }

  /** Registration and transfer share the same recipient boundary. A storage
   * location remains a simulation label, never a user or unit identifier. */
  private async assertCustodyRecipient(eventId:string,type:string,id:string,tx:Parameters<Parameters<DatabaseService['client']['transaction']>[0]>[0]){
    if(type==='STORAGE'){
      if(!id.trim()||id.length>255)throw new BadRequestException('Storage location is invalid');
      return;
    }
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))throw new BadRequestException('Select an existing user or unit');
    if(type==='USER'){
      const [recipient]=await tx.select({id:users.id}).from(eventMemberships).innerJoin(users,eq(users.id,eventMemberships.userId)).where(and(eq(eventMemberships.eventId,eventId),eq(eventMemberships.status,'ACTIVE'),eq(users.id,id),eq(users.status,'ACTIVE'),or(isNull(users.testExpiresAt),gt(users.testExpiresAt,new Date())))).for('share').limit(1);
      const [preview]=await tx.select({id:previewTeamAccounts.userId}).from(previewTeamAccounts).where(eq(previewTeamAccounts.userId,id)).limit(1);
      if(!recipient||preview)throw new BadRequestException('Recipient is unavailable in this exercise');
    }else if(type==='UNIT'){
      const [recipient]=await tx.select({id:organizationalUnits.id}).from(organizationalUnits).where(and(eq(organizationalUnits.eventId,eventId),eq(organizationalUnits.id,id),isNull(organizationalUnits.archivedAt))).for('share').limit(1);
      if(!recipient)throw new BadRequestException('Recipient unit is unavailable in this exercise');
    }else throw new BadRequestException('Unknown holder type');
  }

  private pendingView(row:DispatchRow):PendingEvidenceCustody {
    return {dispatchId:row.id,dispatchedAt:row.dispatchedAt.toISOString(),
      dispatchedByUserId:row.dispatchedByUserId,toHolderType:row.toHolderType as 'USER'|'UNIT',toHolderId:row.toHolderId};
  }

  /** UI affordances are derived from current membership, not the broad
   * evidence.read grant. The mutation repeats every check under lock. */
  private async pendingForViewer(eventId:string,evidenceId:string,row:DispatchRow,user:AuthenticatedUser):Promise<PendingEvidenceCustody>{
    const [active]=await this.db.select({id:users.id}).from(eventMemberships)
      .innerJoin(users,eq(users.id,eventMemberships.userId))
      .innerJoin(events,eq(events.id,eventMemberships.eventId))
      .leftJoin(previewTeamAccounts,eq(previewTeamAccounts.userId,users.id))
      .where(and(eq(eventMemberships.eventId,eventId),eq(eventMemberships.status,'ACTIVE'),
        eq(users.id,user.id),eq(users.status,'ACTIVE'),or(isNull(users.testExpiresAt),gt(users.testExpiresAt,new Date())),
        isNull(previewTeamAccounts.userId),sql`${events.status} not in ('CLOSED','ARCHIVED')`)).limit(1);
    let addressed=row.toHolderType==='USER'&&row.toHolderId===user.id;
    if(active&&row.toHolderType==='UNIT'){
      const [unit]=await this.db.select({id:organizationalUnits.id}).from(eventMemberships)
        .innerJoin(membershipUnitAssignments,eq(membershipUnitAssignments.membershipId,eventMemberships.id))
        .innerJoin(organizationalUnits,eq(organizationalUnits.id,membershipUnitAssignments.unitId))
        .where(and(eq(eventMemberships.eventId,eventId),eq(eventMemberships.userId,user.id),eq(eventMemberships.status,'ACTIVE'),
          eq(organizationalUnits.id,row.toHolderId),eq(organizationalUnits.eventId,eventId),isNull(organizationalUnits.archivedAt))).limit(1);
      addressed=!!unit;
    }
    const names=await this.holderNames(eventId,[{type:row.toHolderType,id:row.toHolderId}]);
    const corrective=await this.authorizationService.authorize({user,permission:Permissions.SCENARIO_OVERRIDE,context:{eventId}});
    const platform=corrective&&await this.authorizationService.authorize({user,permission:Permissions.PLATFORM_MANAGE});
    const canAdminCancel=corrective&&(!!active||platform&&await this.activePlatformCorrector(eventId,user));
    return {...this.pendingView(row),canAdminCancel:!!canAdminCancel,recipientName:names.get(row.toHolderType+':'+row.toHolderId)??null,
      canAccept:!!active&&addressed&&row.dispatchedByUserId!==user.id,
      canCancel:!!active&&row.dispatchedByUserId===user.id&&await this.resourceAccessService.canAccessResource(user,evidenceId,Permissions.EVIDENCE_TRANSFER)};
  }

  private dispatchView(row:DispatchRow):EvidenceCustodyDispatchResponse {
    return {...this.pendingView(row),evidenceId:row.evidenceId,status:row.status as EvidenceCustodyDispatchResponse['status'],
      resolvedByUserId:row.resolvedByUserId,resolvedAt:row.resolvedAt?.toISOString()??null};
  }

  private async getPendingDispatch(evidenceId:string,db:CustodyTx|DatabaseService['client']=this.db){
    const [row]=await db.select().from(evidenceCustodyDispatches).where(and(
      eq(evidenceCustodyDispatches.evidenceId,evidenceId),eq(evidenceCustodyDispatches.status,'PENDING'))).limit(1);
    return row??null;
  }

  private async activePlatformCorrector(eventId:string,user:AuthenticatedUser,db:CustodyTx|DatabaseService['client']=this.db){
    const [account]=await db.select({id:users.id}).from(users)
      .leftJoin(previewTeamAccounts,eq(previewTeamAccounts.userId,users.id))
      .innerJoin(events,eq(events.id,eventId))
      .where(and(eq(users.id,user.id),eq(users.status,'ACTIVE'),or(isNull(users.testExpiresAt),gt(users.testExpiresAt,new Date())),
        isNull(previewTeamAccounts.userId),sql`${events.status} not in ('CLOSED','ARCHIVED')`)).limit(1);
    return !!account;
  }

  private async lockDispatchEvidence(eventId:string,evidenceId:string,user:AuthenticatedUser,tx:CustodyTx,corrective=false){
    // Use the same lock order as legacy evidence writes and retention.
    const [event]=await tx.select({status:events.status}).from(events).where(eq(events.id,eventId)).for('update').limit(1);
    if(!event||['CLOSED','ARCHIVED'].includes(event.status))throw new BadRequestException('Exercise is read-only');
    const [row]=await tx.select({current:evidence,visibility:resources.visibility}).from(evidence)
      .innerJoin(resources,eq(resources.id,evidence.id)).where(and(eq(evidence.id,evidenceId),
        eq(resources.eventId,eventId),eq(resources.resourceType,'evidence'))).for('update').limit(1);
    if(!row)throw new NotFoundException('Evidence not found in this exercise');
    await this.resourceAccessService.assertCanAccessResource(user,evidenceId,Permissions.EVIDENCE_READ,tx);
    if(corrective){
      await this.authorizationService.assertAuthorized({user,permission:Permissions.SCENARIO_OVERRIDE,context:{eventId}});
      const platform=await this.authorizationService.authorize({user,permission:Permissions.PLATFORM_MANAGE});
      if(platform){
        if(!await this.activePlatformCorrector(eventId,user,tx))throw new ForbiddenException('Correcting account unavailable');
      }else await this.assertCustodyRecipient(eventId,'USER',user.id,tx);
    }else await this.assertCustodyRecipient(eventId,'USER',user.id,tx);
    return row;
  }

  private async isCustodyActor(eventId:string,type:string,id:string,user:AuthenticatedUser,tx:CustodyTx){
    if(type==='USER')return id===user.id;
    if(type!=='UNIT')return false;
    const [unit]=await tx.select({id:organizationalUnits.id}).from(eventMemberships)
      .innerJoin(membershipUnitAssignments,eq(membershipUnitAssignments.membershipId,eventMemberships.id))
      .innerJoin(organizationalUnits,eq(organizationalUnits.id,membershipUnitAssignments.unitId))
      .where(and(eq(eventMemberships.eventId,eventId),eq(eventMemberships.userId,user.id),
        eq(eventMemberships.status,'ACTIVE'),eq(organizationalUnits.id,id),eq(organizationalUnits.eventId,eventId),
        isNull(organizationalUnits.archivedAt))).for('share').limit(1);
    return !!unit;
  }

  /** Recipients must be independent active exercise members. Direct personal
   * delivery also needs existing evidence access; laboratory unit delivery can
   * instead be accepted through the assigned analysis's limited manifest. */
  private async dispatchAudience(eventId:string,evidenceId:string,type:'USER'|'UNIT',id:string,sender:AuthenticatedUser,visibility:string,tx:CustodyTx){
    const base=tx.selectDistinct({id:users.id,email:users.email,displayName:users.displayName,status:users.status})
      .from(eventMemberships).innerJoin(users,eq(users.id,eventMemberships.userId))
      .leftJoin(previewTeamAccounts,eq(previewTeamAccounts.userId,users.id));
    const active=and(eq(eventMemberships.eventId,eventId),eq(eventMemberships.status,'ACTIVE'),
      eq(users.status,'ACTIVE'),or(isNull(users.testExpiresAt),gt(users.testExpiresAt,new Date())),
      isNull(previewTeamAccounts.userId),sql`${users.id} <> ${sender.id}`);
    const members=type==='USER'?await base.where(and(active,eq(users.id,id))):
      await base.innerJoin(membershipUnitAssignments,eq(membershipUnitAssignments.membershipId,eventMemberships.id))
        .innerJoin(organizationalUnits,eq(organizationalUnits.id,membershipUnitAssignments.unitId))
        .where(and(active,eq(organizationalUnits.id,id),eq(organizationalUnits.eventId,eventId),isNull(organizationalUnits.archivedAt)));
    if(!members.length)throw new BadRequestException('Recipient has no independent active member');
    const readable:string[]=[];
    for(const member of members){
      if(await this.resourceAccessService.canAccessResource(member,evidenceId,Permissions.EVIDENCE_READ,tx))readable.push(member.id);
    }
    if(readable.length)return readable;
    // Only the narrowly scoped EVENT-visible chemical-laboratory intake path
    // can work without a general evidence read grant. The sender must be able
    // to submit the corresponding analysis request and a real eligible analyst
    // must exist. No access is granted by dispatch itself.
    if(type==='UNIT'&&visibility==='EVENT'){
      const [capability]=await tx.select({id:unitCapabilities.unitId}).from(unitCapabilities)
        .where(and(eq(unitCapabilities.unitId,id),eq(unitCapabilities.capabilityKey,'chemical_analysis'))).limit(1);
      const canRequest=capability&&await this.authorizationService.authorize({user:sender,permission:Permissions.LAB_REQUEST,context:{eventId,unitId:id}});
      if(canRequest){
        const required=[Permissions.LAB_READ,Permissions.LAB_ACCEPT,Permissions.LAB_WORK,Permissions.LAB_COMPLETE] as const;
        for(const member of members){
          const allowed=await this.authorizationService.eventCapabilities({user:member,permissions:required,eventId,unitId:id,
            resourceScopes:['ASSIGNED'],requireUnitMembership:true});
          if(required.every(permission=>allowed.has(permission)))return readable;
        }
      }
    }
    throw new BadRequestException('No eligible recipient can receive this evidence; choose an authorized recipient or laboratory');
  }

  /** Dispatch reserves the item but never claims physical receipt. */
  async dispatchCustody(eventId:string,evidenceId:string,data:DispatchEvidenceRequest,user:AuthenticatedUser):Promise<EvidenceCustodyDispatchResponse>{
    return this.db.transaction(async tx=>{
      const {current,visibility}=await this.lockDispatchEvidence(eventId,evidenceId,user,tx);
      await this.resourceAccessService.assertCanAccessResource(user,evidenceId,Permissions.EVIDENCE_TRANSFER,tx);
      const [replay]=await tx.select().from(evidenceCustodyDispatches).where(and(
        eq(evidenceCustodyDispatches.id,data.dispatchId),eq(evidenceCustodyDispatches.evidenceId,evidenceId))).limit(1);
      const notes=data.notes||null;
      if(replay){
        if(replay.dispatchedByUserId!==user.id||replay.toHolderType!==data.toHolderType||
          replay.toHolderId!==data.toHolderId||replay.reason!==data.reason||replay.notes!==notes)
          throw new ConflictException('Dispatch identifier already used with different details');
        return this.dispatchView(replay);
      }
      if(await this.getPendingDispatch(evidenceId,tx))throw new ConflictException('Resolve the pending dispatch first');
      if(['DISPOSED','RELEASED'].includes(current.status))throw new ConflictException('Evidence is no longer in active custody');
      if(current.currentHolderType!=='STORAGE'&&!await this.isCustodyActor(eventId,current.currentHolderType,current.currentHolderId,user,tx))
        throw new ForbiddenException('Only the current custodian can dispatch this evidence');
      if(current.currentHolderType===data.toHolderType&&current.currentHolderId===data.toHolderId||
        data.toHolderType==='USER'&&data.toHolderId===user.id)
        throw new BadRequestException('Choose a different recipient');
      await this.assertCustodyRecipient(eventId,data.toHolderType,data.toHolderId,tx);
      const audience=await this.dispatchAudience(eventId,evidenceId,data.toHolderType,data.toHolderId,user,visibility,tx);
      const now=new Date();
      const [row]=await tx.insert(evidenceCustodyDispatches).values({
        id:data.dispatchId,evidenceId,dispatchedByUserId:user.id,dispatchedAt:now,
        fromHolderType:current.currentHolderType,fromHolderId:current.currentHolderId,
        toHolderType:data.toHolderType,toHolderId:data.toHolderId,reason:data.reason,notes,
      }).onConflictDoNothing().returning();
      if(!row)throw new ConflictException('Dispatch identifier or pending item already exists');
      await tx.update(evidence).set({updatedAt:now}).where(eq(evidence.id,evidenceId));
      // Mandatory in-app attention only for existing authorized readers.
      // No source metadata, no email and no access grant; visibility is rechecked on read.
      if(audience.length)await tx.insert(notifications).values(audience.map(userId=>({
        userId,eventId,resourceId:evidenceId,type:'EVIDENCE_RECEIPT_REQUIRED',severity:'ACTION',
        templateKey:'evidence.custody.receipt',templateParams:{},
        sourceEventId:row.id,actionUrl:`/events/${eventId}/evidence/${evidenceId}`,
      }))).onConflictDoNothing();
      await this.auditService.record({action:'evidence.custody.dispatched',category:'evidence',eventId,
        resourceType:'evidence',resourceId:evidenceId,actorUserId:user.id,txClient:tx,
        metadata:{dispatchId:row.id,fromHolderType:row.fromHolderType,fromHolderId:row.fromHolderId,
          toHolderType:row.toHolderType,toHolderId:row.toHolderId,reason:row.reason}});
      await this.activityService.recordActivity({eventId,resourceId:evidenceId,actorUserId:user.id,
        activityType:'evidence.custody.dispatched',title:'Evidence dispatched; awaiting receipt',visibility:visibility as ResourceVisibilityValue,
        metadata:{dispatchId:row.id}},tx);
      return this.dispatchView(row);
    });
  }

  /** Only the addressed active custodian, independently of the sender, can
   * accept. Cancellation is a sender action and never changes the holder. */
  async resolveCustodyDispatch(eventId:string,evidenceId:string,dispatchId:string,data:ResolveEvidenceDispatchRequest,user:AuthenticatedUser):Promise<EvidenceCustodyDispatchResponse>{
    return this.db.transaction(async tx=>{
      const corrective=data.action==='ADMIN_CANCEL';
      const correctionReason=corrective?data.reason.trim():null;
      if(corrective&&(!correctionReason||correctionReason.length<3||correctionReason.length>2000))throw new BadRequestException('Correction reason is required');
      const {current,visibility}=await this.lockDispatchEvidence(eventId,evidenceId,user,tx,corrective);
      const [row]=await tx.select().from(evidenceCustodyDispatches).where(and(
        eq(evidenceCustodyDispatches.id,dispatchId),eq(evidenceCustodyDispatches.evidenceId,evidenceId))).for('update').limit(1);
      if(!row)throw new NotFoundException('Custody dispatch not found');
      const accepting=data.action==='ACCEPT';
      const desired=accepting?'ACCEPTED':'CANCELLED';
      if(accepting){
        if(row.dispatchedByUserId===user.id||!await this.isCustodyActor(eventId,row.toHolderType,row.toHolderId,user,tx))
          throw new ForbiddenException('Only an independent addressed recipient can accept');
      }else if(!corrective){
        await this.resourceAccessService.assertCanAccessResource(user,evidenceId,Permissions.EVIDENCE_TRANSFER,tx);
        if(row.dispatchedByUserId!==user.id)throw new ForbiddenException('Only the dispatcher can cancel');
      }
      if(row.status!=='PENDING'){
        if(row.status===desired&&row.resolvedByUserId===user.id)return this.dispatchView(row);
        throw new ConflictException('Dispatch already resolved');
      }
      if(current.currentHolderType!==row.fromHolderType||current.currentHolderId!==row.fromHolderId)
        throw new ConflictException('Custody changed; resolve the inconsistency before continuing');
      if(accepting&&['DISPOSED','RELEASED'].includes(current.status))throw new ConflictException('Evidence is no longer in active custody');
      const now=new Date();
      if(accepting){
        await tx.insert(evidenceCustodyTransfers).values({id:row.id,evidenceId,occurredAt:now,
          transferredByUserId:user.id,fromHolderType:row.fromHolderType,fromHolderId:row.fromHolderId,
          toHolderType:row.toHolderType,toHolderId:row.toHolderId,reason:row.reason,notes:row.notes});
        await tx.update(evidence).set({currentHolderType:row.toHolderType,currentHolderId:row.toHolderId,
          updatedAt:now}).where(eq(evidence.id,evidenceId));
        await this.searchIndexerService.emitSearchUpsert('evidence',evidenceId,tx);
      }else await tx.update(evidence).set({updatedAt:now}).where(eq(evidence.id,evidenceId));
      const [resolved]=await tx.update(evidenceCustodyDispatches).set({status:desired,resolvedByUserId:user.id,resolvedAt:now})
        .where(and(eq(evidenceCustodyDispatches.id,row.id),eq(evidenceCustodyDispatches.status,'PENDING'))).returning();
      if(!resolved)throw new ConflictException('Dispatch changed; reload');
      const action=accepting?'evidence.custody.accepted':corrective?'evidence.custody.admin_cancelled':'evidence.custody.cancelled';
      await tx.insert(notifications).values({
        userId:row.dispatchedByUserId,eventId,resourceId:evidenceId,type:'EVIDENCE_DISPATCH_RESOLVED',severity:'INFO',
        templateKey:'evidence.custody.resolved',templateParams:{status:desired},sourceEventId:row.id,
        actionUrl:`/events/${eventId}/evidence/${evidenceId}`,
      }).onConflictDoNothing();
      await this.auditService.record({action,category:'evidence',eventId,resourceType:'evidence',resourceId:evidenceId,
        actorUserId:user.id,txClient:tx,metadata:{dispatchId:row.id,dispatchedByUserId:row.dispatchedByUserId,
          ...(corrective?{correctionReason}:{}),
          fromHolderType:row.fromHolderType,fromHolderId:row.fromHolderId,toHolderType:row.toHolderType,toHolderId:row.toHolderId}});
      await this.activityService.recordActivity({eventId,resourceId:evidenceId,actorUserId:user.id,activityType:action,
        title:accepting?'Evidence receipt confirmed':corrective?'Evidence dispatch cancelled by organizer':'Evidence dispatch cancelled',visibility:visibility as ResourceVisibilityValue,metadata:{dispatchId:row.id}},tx);
      return this.dispatchView(resolved);
    });
  }

  async transferCustody(
    eventId: string,
    evidenceId: string,
    data: TransferEvidenceRequest,
    user: AuthenticatedUser
  ): Promise<EvidenceResponse> {
    await this.resourceAccessService.assertCanAccessResource(user, evidenceId, Permissions.EVIDENCE_TRANSFER);

    return this.db.transaction(async (tx) => {
      const [event]=await tx.select({status:events.status}).from(events).where(eq(events.id,eventId)).for('update').limit(1);
      if(!event||['CLOSED','ARCHIVED'].includes(event.status))throw new BadRequestException('Exercise is read-only');
      const [record] = await tx.select({current:evidence,visibility:resources.visibility}).from(evidence).innerJoin(resources,eq(resources.id,evidence.id)).where(and(eq(evidence.id,evidenceId),eq(resources.eventId,eventId))).for('update').limit(1);
      const current=record?.current;
      if (!current) {
        throw new NotFoundException(`Evidence '${evidenceId}' not found`);
      }

      await this.resourceAccessService.assertCanAccessResource(user,evidenceId,Permissions.EVIDENCE_TRANSFER,tx);
      if(await this.getPendingDispatch(evidenceId,tx))throw new ConflictException('Resolve the pending dispatch before transferring custody');
      const occurredAt = new Date();
      if(!data.reason?.trim())throw new BadRequestException('Transfer reason is required');
      if(current.currentHolderType===data.toHolderType&&current.currentHolderId===data.toHolderId)throw new BadRequestException('Evidence already has this holder');
      await this.assertCustodyRecipient(eventId,data.toHolderType,data.toHolderId,tx);
      const names=await this.holderNames(eventId,[{type:data.toHolderType,id:data.toHolderId}],tx as unknown as typeof this.db);
      const holderName=names.get(data.toHolderType+':'+data.toHolderId)??null;
      const fromHolderType = current.currentHolderType;
      const fromHolderId = current.currentHolderId;

      // 1. Append custody event
      await tx.insert(evidenceCustodyTransfers).values({
        id: generateId(),
        evidenceId,
        occurredAt,
        transferredByUserId: user.id,
        fromHolderType,
        fromHolderId,
        toHolderType: data.toHolderType,
        toHolderId: data.toHolderId,
        reason: data.reason ?? null,
        notes: data.notes ?? null,
      });

      // 2. Update current custody state on evidence
      const newStatus = data.newStatus ?? (data.toHolderType === 'STORAGE' ? 'STORED' : current.status);
      const [updated] = await tx
        .update(evidence)
        .set({
          currentHolderType: data.toHolderType as CustodyHolderTypeValue,
          currentHolderId: data.toHolderId,
          status: newStatus as EvidenceStatusValue,
          updatedAt: occurredAt,
        })
        .where(eq(evidence.id, evidenceId))
        .returning();

      // 3. Audit
      await this.auditService.record({
        txClient:tx,
        action: 'evidence.transferred',
        category: 'evidence',
        eventId,
        resourceType: 'evidence',
        resourceId: evidenceId,
        actorUserId: user.id,
        metadata: {
          fromHolderType,
          fromHolderId,
          toHolderType: data.toHolderType,
          toHolderId: data.toHolderId,
          reason: data.reason,
        },
      });

      // 4. Activity
      await this.activityService.recordActivity(
        {
          eventId,
          resourceId: evidenceId,
          activityType: 'evidence.transferred',
          actorUserId: user.id,
          title: `Evidence ${current.evidenceNumber} transferred to ${holderName??data.toHolderType}`,
          summary: data.reason ?? undefined,
          reason: data.reason ?? undefined,
          causationId: data.causationId ?? undefined,
          metadata: {
            fromHolderType,
            fromHolderId,
            toHolderType: data.toHolderType,
            toHolderId: data.toHolderId,
          },
        },
        tx
      );

      // 5. Search outbox
      await this.searchIndexerService.emitSearchUpsert('evidence', evidenceId, tx);

      const custodyHistory = await this.getCustodyHistory(eventId, evidenceId, user, tx);

      return {
        id: updated!.id,
        eventId,
        evidenceNumber: updated!.evidenceNumber,
        title: updated!.title,
        description: updated!.description,
        evidenceType: updated!.evidenceType,
        status: updated!.status,
        condition: updated!.condition,
        securedAt: updated!.securedAt ? updated!.securedAt.toISOString() : null,
        securedByUserId: updated!.securedByUserId,
        owningUnitId: updated!.owningUnitId,
        currentHolderType: updated!.currentHolderType,
        currentHolderId: updated!.currentHolderId,
        currentHolderName:holderName,
        visibility: record!.visibility,
        createdAt: updated!.createdAt.toISOString(),
        updatedAt: updated!.updatedAt.toISOString(),
        custodyHistory,
      };
    });
  }

  async getCustodyHistory(
    eventId: string,
    evidenceId: string,
    user: AuthenticatedUser,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    txClient?: any
  ): Promise<EvidenceCustodyTransferResponse[]> {
    await this.resourceAccessService.assertCanAccessResource(user, evidenceId, Permissions.EVIDENCE_READ, txClient);

    const db = txClient || this.db;
    const [record]=await db.select({id:resources.id}).from(resources).where(and(eq(resources.id,evidenceId),eq(resources.eventId,eventId))).limit(1);
    if(!record)throw new NotFoundException('Evidence not found');
    const rows = await db
      .select()
      .from(evidenceCustodyTransfers)
      .where(eq(evidenceCustodyTransfers.evidenceId, evidenceId))
      .orderBy(desc(evidenceCustodyTransfers.occurredAt));

    const names=await this.holderNames(eventId,rows.flatMap((r:typeof evidenceCustodyTransfers.$inferSelect)=>[{type:r.fromHolderType,id:r.fromHolderId},{type:r.toHolderType,id:r.toHolderId}]),db);
    return rows.map((r: typeof evidenceCustodyTransfers.$inferSelect) => ({
      id: r.id,
      evidenceId: r.evidenceId,
      occurredAt: r.occurredAt.toISOString(),
      transferredByUserId: r.transferredByUserId,
      fromHolderType: r.fromHolderType,
      fromHolderId: r.fromHolderId,
      fromHolderName:names.get(r.fromHolderType+':'+r.fromHolderId)??null,
      toHolderName:names.get(r.toHolderType+':'+r.toHolderId)??null,
      toHolderType: r.toHolderType,
      toHolderId: r.toHolderId,
      reason: r.reason,
      notes: r.notes,
    }));
  }
}
