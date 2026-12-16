import {
  Injectable,
  Controller,
  UseGuards,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  Res,
  Optional,
  ParseUUIDPipe,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import {
  auditEvents,
  documents,
  events,
  licences,
  locations,
  organisations,
  persons,
  resourceRelationships,
  resources,
  scenarioClocks,
  users,
  vehicles,
  devices,
  weapons,
  type ActivityVisibilityValue,
} from '@cyris/db';
import {
  CreateLicenceRequestSchema,
  UpdateLicenceRequestSchema,
  LicenceStatusSchema,
  licenceDatesOrdered,
  type CreateLicenceRequest,
  type UpdateLicenceRequest,
  type LicenceResponse,
  type RegistryListQueryInput,
  type RegistryPage,
} from '@cyris/contracts';
import { generateId, Permissions } from '@cyris/shared';
import { DatabaseService } from '../database/database.service.js';
import { AuthorizationService } from '../authorization/authorization.service.js';
import { ResourceService } from '../resources/resource.service.js';
import { ResourceAccessService } from '../resources/resource-access.service.js';
import { IdentifierAllocatorService } from '../resources/identifier-allocator.service.js';
import { ActivityService } from '../resources/activity.service.js';
import { AuditService } from '../audit/audit.service.js';
import { SearchIndexerService } from '../search/search-indexer.service.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../auth/session.service.js';
import {
  escapeRegistryLikePattern,
  paginateAuthorizedRegistryCandidates,
  parseRegistryListQuery,
  setRegistryPaginationHeaders,
} from './registry-pagination.js';
import {
  LICENCE_AUTHORITY_EDGE_TYPES,
  LICENCE_LINKABLE_RESOURCE_TYPES,
  assessWeaponOwnershipVsAuthority,
  canTransitionLicenceStatus,
  evaluateLicenceAuthority,
  licenceTransitionAuditAction,
  licenceTransitionRequiresReason,
  parseCreateLicenceLink,
  parseLicenceListExtraFilters,
  parseReassignLicencePrincipals,
  parseRenewLicence,
  parseTransitionLicenceStatus,
  requiredReadPermissionForResourceType,
  resolveExerciseClockSnapshot,
  type CreateLicenceLinkRequest,
  type ExerciseClockSnapshot,
  type LicenceAuthorityEvaluation,
  type LicenceStatus,
  type ReassignLicencePrincipalsRequest,
  type RenewLicenceRequest,
  type TransitionLicenceStatusRequest,
  type WeaponAuthorityAssessment,
} from './licence-policy.js';

export interface LicencePrincipalRef {
  id: string;
  resourceType: string;
  identifier: string | null;
  label: string;
  relationshipId: string;
}

export interface LicenceLinkedObjectItem {
  relationshipId: string;
  relationshipType: string;
  direction: 'OUTGOING' | 'INCOMING';
  createdAt: string;
  note: string | null;
  confersAuthority: boolean;
  resource: {
    id: string;
    resourceType: string;
    identifier: string | null;
    label: string;
    subtitle: string | null;
  };
}

export interface HolderOwnedWeaponAuthorityItem {
  weaponId: string;
  identifier: string | null;
  label: string;
  category: string;
  serialNumber: string | null;
  ownershipRelationshipId: string;
  explicitlyCoveredByThisLicence: boolean;
  licenceConfersAuthority: boolean;
  authorityAssessment: WeaponAuthorityAssessment;
}

export interface LicenceHistoryPrincipalSummary {
  id: string;
  resourceType: string;
  identifier: string | null;
  label: string;
}

export interface LicenceHistoryEntry {
  id: string;
  occurredAt: string;
  action: string;
  actorDisplayName: string | null;
  reason: string | null;
  previousStatus: string | null;
  nextStatus: string | null;
  changedFields: string[];
  asOfDate: string | null;
  relationshipType: string | null;
  holderChange: {
    from: LicenceHistoryPrincipalSummary | null;
    to: LicenceHistoryPrincipalSummary | null;
  } | null;
  issuerChange: {
    from: LicenceHistoryPrincipalSummary | null;
    to: LicenceHistoryPrincipalSummary | null;
  } | null;
  linkedTarget: LicenceHistoryPrincipalSummary | null;
}

export interface LicenceDossierResponse {
  licence: LicenceResponse;
  scenarioClock: ExerciseClockSnapshot;
  authority: LicenceAuthorityEvaluation;
  holder: LicencePrincipalRef | null;
  issuer: LicencePrincipalRef | null;
  linkedObjects: LicenceLinkedObjectItem[];
  holderOwnedWeapons: HolderOwnedWeaponAuthorityItem[];
  history: LicenceHistoryEntry[];
  permissions: {
    canEdit: boolean;
    canManageLinks: boolean;
    canViewTimeline: boolean;
  };
}

interface ResolvedDisplayMeta {
  id: string;
  resourceType: string;
  identifier: string | null;
  label: string;
  subtitle: string | null;
}

function asActivityVisibility(visibility: string): ActivityVisibilityValue {
  if (
    visibility === 'EVENT' ||
    visibility === 'UNIT' ||
    visibility === 'RESTRICTED' ||
    visibility === 'SCENARIO'
  ) {
    return visibility;
  }
  return 'RESTRICTED';
}

function readStringField(record: Record<string, unknown> | null | undefined, key: string): string | null {
  const value = record?.[key];
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function readStringArrayField(record: Record<string, unknown> | null | undefined, key: string): string[] {
  const value = record?.[key];
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const LICENCE_DOSSIER_AUDIT_ACTIONS = [
  'registry.licence.created',
  'registry.licence.updated',
  'registry.licence.suspended',
  'registry.licence.revoked',
  'registry.licence.reinstated',
  'registry.licence.archived',
  'registry.licence.reassigned',
  'registry.licence.linked',
  'registry.licence.object_unlinked',
  'registry.licence.renewed',
] as const;

const REASSIGN_PRINCIPAL_META_KEYS = [
  'previousHolderId',
  'newHolderId',
  'previousIssuerId',
  'newIssuerId',
] as const;

@Injectable()
export class LicencesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly authorization: AuthorizationService,
    private readonly access: ResourceAccessService,
    private readonly registry: ResourceService,
    private readonly identifiers: IdentifierAllocatorService,
    private readonly audit: AuditService,
    private readonly search: SearchIndexerService,
    @Optional() private readonly activity?: ActivityService
  ) {}

  private get db() {
    return this.database.client;
  }

  private async exerciseClock(
    eventId: string,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    txClient?: any
  ): Promise<ExerciseClockSnapshot | null> {
    const db = txClient || this.db;
    const [row] = await db
      .select({ timezone: events.defaultTimezone, clock: scenarioClocks })
      .from(events)
      .leftJoin(scenarioClocks, eq(scenarioClocks.eventId, events.id))
      .where(eq(events.id, eventId))
      .limit(1);
    if (!row) return null;
    return resolveExerciseClockSnapshot(row.timezone, row.clock);
  }

  private response(
    item: typeof licences.$inferSelect,
    resource: { eventId: string; visibility: string },
    asOfDate: string | null = null
  ): LicenceResponse {
    const evaluation = evaluateLicenceAuthority(item.status, item.validFrom, item.validUntil, asOfDate);
    return {
      ...item,
      eventId: resource.eventId,
      visibility: resource.visibility,
      asOfDate,
      effectiveStatus: evaluation.effectiveStatus,
      expiringSoon: evaluation.expiringSoon,
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
    };
  }

  private async filterAuthorizedTargetsByType(
    user: AuthenticatedUser,
    eventId: string,
    candidates: ReadonlyArray<{ id: string; resourceType: string }>
  ): Promise<Set<string>> {
    const permitted = new Set<string>();
    if (candidates.length === 0) return permitted;

    const grouped = new Map<ReturnType<typeof requiredReadPermissionForResourceType>, string[]>();
    for (const candidate of candidates) {
      const perm = requiredReadPermissionForResourceType(candidate.resourceType);
      const list = grouped.get(perm) ?? [];
      list.push(candidate.id);
      grouped.set(perm, list);
    }

    await Promise.all(
      Array.from(grouped.entries()).map(async ([permission, ids]) => {
        const accessible = await this.access.filterAccessibleResourceIds(
          user,
          eventId,
          Array.from(new Set(ids)),
          permission
        );
        for (const id of accessible) permitted.add(id);
      })
    );

    return permitted;
  }

  private async resolveAuthorizedDisplayMeta(
    eventId: string,
    authorizedCandidates: ReadonlyArray<{ id: string; resourceType: string }>
  ): Promise<Map<string, ResolvedDisplayMeta>> {
    const result = new Map<string, ResolvedDisplayMeta>();
    if (authorizedCandidates.length === 0) return result;

    const byType = new Map<string, string[]>();
    for (const item of authorizedCandidates) {
      const list = byType.get(item.resourceType) ?? [];
      list.push(item.id);
      byType.set(item.resourceType, list);
    }

    const queries: Promise<void>[] = [];

    const personIds = byType.get('person');
    if (personIds?.length) {
      queries.push(
        this.db
          .select({
            id: persons.id,
            identifier: persons.identifier,
            label: persons.displayName,
            status: persons.status,
          })
          .from(persons)
          .innerJoin(resources, eq(persons.id, resources.id))
          .where(and(eq(resources.eventId, eventId), inArray(persons.id, personIds)))
          .then((rows) => {
            for (const row of rows) {
              result.set(row.id, {
                id: row.id,
                resourceType: 'person',
                identifier: row.identifier,
                label: row.label,
                subtitle: row.status,
              });
            }
          })
      );
    }

    const orgIds = byType.get('organisation');
    if (orgIds?.length) {
      queries.push(
        this.db
          .select({
            id: organisations.id,
            identifier: organisations.identifier,
            label: organisations.name,
            registrationNumber: organisations.registrationNumber,
          })
          .from(organisations)
          .innerJoin(resources, eq(organisations.id, resources.id))
          .where(and(eq(resources.eventId, eventId), inArray(organisations.id, orgIds)))
          .then((rows) => {
            for (const row of rows) {
              result.set(row.id, {
                id: row.id,
                resourceType: 'organisation',
                identifier: row.identifier,
                label: row.label,
                subtitle: row.registrationNumber ?? null,
              });
            }
          })
      );
    }

    const weaponIds = byType.get('weapon');
    if (weaponIds?.length) {
      queries.push(
        this.db
          .select({
            id: weapons.id,
            identifier: weapons.identifier,
            category: weapons.category,
            manufacturer: weapons.manufacturer,
            model: weapons.model,
            serialNumber: weapons.serialNumber,
            calibre: weapons.calibre,
          })
          .from(weapons)
          .innerJoin(resources, eq(weapons.id, resources.id))
          .where(and(eq(resources.eventId, eventId), inArray(weapons.id, weaponIds)))
          .then((rows) => {
            for (const row of rows) {
              const label =
                [row.manufacturer, row.model].filter(Boolean).join(' ') || row.category;
              const subtitle = [row.category, row.calibre, row.serialNumber ? `S/N ${row.serialNumber}` : null]
                .filter(Boolean)
                .join(' · ');
              result.set(row.id, {
                id: row.id,
                resourceType: 'weapon',
                identifier: row.identifier,
                label,
                subtitle: subtitle || null,
              });
            }
          })
      );
    }

    const docIds = byType.get('document');
    if (docIds?.length) {
      queries.push(
        this.db
          .select({
            id: documents.id,
            identifier: documents.documentNumber,
            label: documents.title,
            documentType: documents.documentType,
          })
          .from(documents)
          .innerJoin(resources, eq(documents.id, resources.id))
          .where(and(eq(resources.eventId, eventId), inArray(documents.id, docIds)))
          .then((rows) => {
            for (const row of rows) {
              result.set(row.id, {
                id: row.id,
                resourceType: 'document',
                identifier: row.identifier,
                label: row.label,
                subtitle: row.documentType ?? null,
              });
            }
          })
      );
    }

    const vehicleIds = byType.get('vehicle');
    if (vehicleIds?.length) {
      queries.push(
        this.db
          .select({
            id: vehicles.id,
            identifier: vehicles.identifier,
            label: vehicles.label,
            plate: vehicles.registrationPlate,
          })
          .from(vehicles)
          .innerJoin(resources, eq(vehicles.id, resources.id))
          .where(and(eq(resources.eventId, eventId), inArray(vehicles.id, vehicleIds)))
          .then((rows) => {
            for (const row of rows) {
              result.set(row.id, {
                id: row.id,
                resourceType: 'vehicle',
                identifier: row.identifier,
                label: row.label,
                subtitle: row.plate ?? null,
              });
            }
          })
      );
    }

    const deviceIds = byType.get('device');
    if (deviceIds?.length) {
      queries.push(
        this.db
          .select({
            id: devices.id,
            identifier: devices.identifier,
            label: devices.label,
            deviceType: devices.deviceType,
            serialNumber: devices.serialNumber,
          })
          .from(devices)
          .innerJoin(resources, eq(devices.id, resources.id))
          .where(and(eq(resources.eventId, eventId), inArray(devices.id, deviceIds)))
          .then((rows) => {
            for (const row of rows) {
              result.set(row.id, {
                id: row.id,
                resourceType: 'device',
                identifier: row.identifier,
                label: row.label,
                subtitle: [row.deviceType, row.serialNumber].filter(Boolean).join(' · ') || null,
              });
            }
          })
      );
    }

    const locationIds = byType.get('location');
    if (locationIds?.length) {
      queries.push(
        this.db
          .select({
            id: locations.id,
            identifier: locations.identifier,
            label: locations.name,
            city: locations.city,
          })
          .from(locations)
          .innerJoin(resources, eq(locations.id, resources.id))
          .where(and(eq(resources.eventId, eventId), inArray(locations.id, locationIds)))
          .then((rows) => {
            for (const row of rows) {
              result.set(row.id, {
                id: row.id,
                resourceType: 'location',
                identifier: row.identifier,
                label: row.label,
                subtitle: row.city ?? null,
              });
            }
          })
      );
    }

    await Promise.all(queries);

    return result;
  }

  async list(
    eventId: string,
    user: AuthenticatedUser,
    rawQuery?: RegistryListQueryInput & { category?: string; status?: string }
  ): Promise<RegistryPage<LicenceResponse>> {
    const query = parseRegistryListQuery(rawQuery);
    const extra = parseLicenceListExtraFilters(rawQuery);
    if (!extra.success) {
      throw new BadRequestException(extra.message);
    }

    const filters = [eq(resources.eventId, eventId)];
    if (query.provenance) {
      filters.push(eq(licences.provenance, query.provenance));
    }
    if (extra.data.category) {
      filters.push(eq(licences.category, extra.data.category));
    }
    if (extra.data.status) {
      filters.push(eq(licences.status, extra.data.status));
    }
    if (query.q) {
      const pattern = escapeRegistryLikePattern(query.q);
      filters.push(
        or(
          sql`${licences.id}::text ILIKE ${pattern}`,
          ilike(licences.identifier, pattern),
          ilike(licences.title, pattern),
          ilike(licences.category, pattern),
          ilike(licences.licenceNumber, pattern),
          ilike(licences.status, pattern)
        )!
      );
    }

    return paginateAuthorizedRegistryCandidates({
      eventId,
      user,
      query,
      authorization: this.authorization,
      resourceAccessService: this.access,
      fetchOrderedCandidates: () =>
        this.db
          .select({
            id: licences.id,
            visibility: resources.visibility,
            ownerUserId: resources.ownerUserId,
          })
          .from(licences)
          .innerJoin(resources, eq(licences.id, resources.id))
          .where(and(...filters))
          .orderBy(desc(licences.createdAt), desc(licences.id)),
      fetchPageItems: async (pageIds) => {
        const [rows, clock] = await Promise.all([
          this.db
            .select({ item: licences, resource: resources })
            .from(licences)
            .innerJoin(resources, eq(licences.id, resources.id))
            .where(and(eq(resources.eventId, eventId), inArray(licences.id, pageIds))),
          this.exerciseClock(eventId),
        ]);
        const asOfDate = clock?.asOfDate ?? null;
        const byId = new Map(
          rows.map((row) => [row.item.id, this.response(row.item, row.resource, asOfDate)])
        );
        const ordered: LicenceResponse[] = [];
        for (const id of pageIds) {
          const item = byId.get(id);
          if (item) ordered.push(item);
        }
        return ordered;
      },
    });
  }

  async get(eventId: string, id: string, user: AuthenticatedUser): Promise<LicenceResponse> {
    const [row] = await this.db
      .select({ item: licences, resource: resources })
      .from(licences)
      .innerJoin(resources, eq(licences.id, resources.id))
      .where(and(eq(resources.eventId, eventId), eq(licences.id, id)))
      .limit(1);
    if (!row) throw new NotFoundException('Licence not found in this exercise');
    await this.access.assertCanAccessResource(user, id, Permissions.REGISTRY_READ);
    const clock = await this.exerciseClock(eventId);
    return this.response(row.item, row.resource, clock?.asOfDate ?? null);
  }

  async getDossier(
    eventId: string,
    id: string,
    user: AuthenticatedUser
  ): Promise<LicenceDossierResponse> {
    const [row] = await this.db
      .select({ item: licences, resource: resources })
      .from(licences)
      .innerJoin(resources, eq(licences.id, resources.id))
      .where(and(eq(resources.eventId, eventId), eq(licences.id, id)))
      .limit(1);
    if (!row) throw new NotFoundException('Licence not found in this exercise');
    await this.access.assertCanAccessResource(user, id, Permissions.REGISTRY_READ);

    const [clock, canEdit, canManageLinks, canViewTimeline] = await Promise.all([
      this.exerciseClock(eventId),
      this.access.canAccessResource(user, id, Permissions.REGISTRY_UPDATE),
      this.access.canAccessResource(user, id, Permissions.REGISTRY_RELATIONSHIP_MANAGE),
      this.access.canAccessResource(user, id, Permissions.TIMELINE_READ),
    ]);

    const scenarioClock: ExerciseClockSnapshot = clock ?? {
      asOfDate: null,
      asOfTimestamp: new Date().toISOString(),
      timezone: 'UTC',
      mode: 'REAL_TIME',
      paused: false,
      speedMultiplier: 1,
    };

    const authority = evaluateLicenceAuthority(
      row.item.status,
      row.item.validFrom,
      row.item.validUntil,
      scenarioClock.asOfDate
    );
    const licence = this.response(row.item, row.resource, scenarioClock.asOfDate);

    // Load active relationships touching this licence where BOTH endpoints belong to this eventId.
    const rawRelationships = await this.db
      .select()
      .from(resourceRelationships)
      .where(
        and(
          eq(resourceRelationships.eventId, eventId),
          isNull(resourceRelationships.removedAt),
          or(
            eq(resourceRelationships.sourceResourceId, id),
            eq(resourceRelationships.targetResourceId, id)
          )
        )
      )
      .orderBy(desc(resourceRelationships.createdAt), desc(resourceRelationships.id));

    const otherIds = Array.from(
      new Set(
        rawRelationships
          .map((rel) => (rel.sourceResourceId === id ? rel.targetResourceId : rel.sourceResourceId))
          .filter((otherId) => otherId !== id)
      )
    );

    const otherResourceRows = otherIds.length
      ? await this.db
          .select({ id: resources.id, eventId: resources.eventId, resourceType: resources.resourceType })
          .from(resources)
          .where(and(eq(resources.eventId, eventId), inArray(resources.id, otherIds)))
      : [];

    const otherResourceById = new Map(otherResourceRows.map((r) => [r.id, r]));
    const authorizedOtherIds = await this.filterAuthorizedTargetsByType(
      user,
      eventId,
      otherResourceRows
    );

    const authorizedOtherCandidates = otherResourceRows.filter((r) => authorizedOtherIds.has(r.id));
    const displayMetaById = await this.resolveAuthorizedDisplayMeta(
      eventId,
      authorizedOtherCandidates
    );

    let holder: LicencePrincipalRef | null = null;
    let issuer: LicencePrincipalRef | null = null;
    const linkedObjects: LicenceLinkedObjectItem[] = [];
    const linkedAuthorizationWeaponIds = new Set<string>();

    for (const rel of rawRelationships) {
      const isOutgoing = rel.sourceResourceId === id;
      const otherId = isOutgoing ? rel.targetResourceId : rel.sourceResourceId;
      const otherResource = otherResourceById.get(otherId);
      if (!otherResource || !authorizedOtherIds.has(otherId)) {
        // Strictly omit unauthorized, RESTRICTED, SCENARIO, or foreign-event linked records.
        continue;
      }
      const meta = displayMetaById.get(otherId);
      if (!meta) continue;

      if (
        !isOutgoing &&
        rel.relationshipType === 'HOLDS_LICENCE' &&
        (otherResource.resourceType === 'person' || otherResource.resourceType === 'organisation')
      ) {
        if (!holder) {
          holder = {
            id: meta.id,
            resourceType: meta.resourceType,
            identifier: meta.identifier,
            label: meta.label,
            relationshipId: rel.id,
          };
        }
        continue;
      }

      if (
        !isOutgoing &&
        rel.relationshipType === 'ISSUED_LICENCE' &&
        otherResource.resourceType === 'organisation'
      ) {
        if (!issuer) {
          issuer = {
            id: meta.id,
            resourceType: meta.resourceType,
            identifier: meta.identifier,
            label: meta.label,
            relationshipId: rel.id,
          };
        }
        continue;
      }

      if (
        otherResource.resourceType === 'weapon' &&
        LICENCE_AUTHORITY_EDGE_TYPES.has(rel.relationshipType)
      ) {
        linkedAuthorizationWeaponIds.add(otherId);
      }

      const relMeta =
        rel.metadata && typeof rel.metadata === 'object'
          ? (rel.metadata as Record<string, unknown>)
          : null;

      linkedObjects.push({
        relationshipId: rel.id,
        relationshipType: rel.relationshipType,
        direction: isOutgoing ? 'OUTGOING' : 'INCOMING',
        createdAt: rel.createdAt.toISOString(),
        note: readStringField(relMeta, 'note'),
        confersAuthority:
          LICENCE_AUTHORITY_EDGE_TYPES.has(rel.relationshipType) && authority.hasActiveLegalAuthority,
        resource: {
          id: meta.id,
          resourceType: meta.resourceType,
          identifier: meta.identifier,
          label: meta.label,
          subtitle: meta.subtitle,
        },
      });
    }

    // Separate Weapon Ownership (OWNS) check for the authorized holder, strictly authorized per weapon.
    const holderOwnedWeapons: HolderOwnedWeaponAuthorityItem[] = [];
    if (holder) {
      const ownsRows = await this.db
        .select({
          relationshipId: resourceRelationships.id,
          weaponId: weapons.id,
          identifier: weapons.identifier,
          category: weapons.category,
          manufacturer: weapons.manufacturer,
          model: weapons.model,
          serialNumber: weapons.serialNumber,
        })
        .from(resourceRelationships)
        .innerJoin(resources, eq(resourceRelationships.targetResourceId, resources.id))
        .innerJoin(weapons, eq(weapons.id, resources.id))
        .where(
          and(
            eq(resourceRelationships.eventId, eventId),
            eq(resourceRelationships.sourceResourceId, holder.id),
            eq(resourceRelationships.relationshipType, 'OWNS'),
            isNull(resourceRelationships.removedAt),
            eq(resources.eventId, eventId),
            eq(resources.resourceType, 'weapon')
          )
        )
        .orderBy(desc(resourceRelationships.createdAt), desc(weapons.id));

      if (ownsRows.length > 0) {
        const accessibleWeapons = await this.access.filterAccessibleResourceIds(
          user,
          eventId,
          ownsRows.map((w) => w.weaponId),
          Permissions.REGISTRY_READ
        );

        for (const owned of ownsRows) {
          if (!accessibleWeapons.has(owned.weaponId)) continue;
          const assessment = assessWeaponOwnershipVsAuthority({
            weaponId: owned.weaponId,
            licenceEffectiveStatus: authority.effectiveStatus,
            linkedAuthorizationWeaponIds,
          });
          const label =
            [owned.manufacturer, owned.model].filter(Boolean).join(' ') || owned.category;
          holderOwnedWeapons.push({
            weaponId: owned.weaponId,
            identifier: owned.identifier,
            label,
            category: owned.category,
            serialNumber: owned.serialNumber,
            ownershipRelationshipId: owned.relationshipId,
            ...assessment,
          });
        }
      }
    }

    // Immutable chronological change history from audit_events scoped strictly to this licence & event.
    const rawAuditRows = await this.db
      .select({
        id: auditEvents.id,
        occurredAt: auditEvents.occurredAt,
        action: auditEvents.action,
        metadata: auditEvents.metadata,
        changes: auditEvents.changes,
        actorDisplayName: users.displayName,
      })
      .from(auditEvents)
      .leftJoin(users, eq(auditEvents.actorUserId, users.id))
      .where(
        and(
          eq(auditEvents.eventId, eventId),
          eq(auditEvents.category, 'registry'),
          eq(auditEvents.resourceType, 'licence'),
          eq(auditEvents.resourceId, id),
          inArray(auditEvents.action, [...LICENCE_DOSSIER_AUDIT_ACTIONS])
        )
      )
      .orderBy(asc(auditEvents.occurredAt), asc(auditEvents.id))
      .limit(200);

    // Collect any referenced principal/target UUIDs from history metadata to authorize & resolve safely.
    const historyRefIds = new Set<string>();
    for (const auditRow of rawAuditRows) {
      const meta =
        auditRow.metadata && typeof auditRow.metadata === 'object'
          ? (auditRow.metadata as Record<string, unknown>)
          : null;
      for (const key of [
        'previousHolderId',
        'newHolderId',
        'previousIssuerId',
        'newIssuerId',
        'targetResourceId',
      ]) {
        const val = readStringField(meta, key);
        if (val && UUID_PATTERN.test(val)) {
          historyRefIds.add(val);
        }
      }
    }

    const historyRefMetaById = new Map<string, LicenceHistoryPrincipalSummary>();
    if (historyRefIds.size > 0) {
      const refResources = await this.db
        .select({ id: resources.id, resourceType: resources.resourceType })
        .from(resources)
        .where(
          and(eq(resources.eventId, eventId), inArray(resources.id, Array.from(historyRefIds)))
        );
      const authorizedHistoryRefIds = await this.filterAuthorizedTargetsByType(
        user,
        eventId,
        refResources
      );
      const resolvedRefs = await this.resolveAuthorizedDisplayMeta(
        eventId,
        refResources.filter((r) => authorizedHistoryRefIds.has(r.id))
      );
      for (const [refId, meta] of resolvedRefs.entries()) {
        historyRefMetaById.set(refId, {
          id: meta.id,
          resourceType: meta.resourceType,
          identifier: meta.identifier,
          label: meta.label,
        });
      }
    }

    const resolveHistoryRef = (
      meta: Record<string, unknown> | null,
      key: string
    ): LicenceHistoryPrincipalSummary | null => {
      const refId = readStringField(meta, key);
      if (!refId) return null;
      return historyRefMetaById.get(refId) ?? null;
    };

    const history: LicenceHistoryEntry[] = [];
    for (const auditRow of rawAuditRows) {
      const meta =
        auditRow.metadata && typeof auditRow.metadata === 'object'
          ? (auditRow.metadata as Record<string, unknown>)
          : null;
      const changesObj =
        auditRow.changes && typeof auditRow.changes === 'object'
          ? (auditRow.changes as Record<string, unknown>)
          : null;

      // Fail-closed: if a licence link event targets a record the caller cannot read,
      // omit the history row completely so neither its existence nor link note leaks.
      const linkedTargetId = readStringField(meta, 'targetResourceId');
      const resolvedLinkedTarget = resolveHistoryRef(meta, 'targetResourceId');
      if (
        (auditRow.action === 'registry.licence.linked' ||
          auditRow.action === 'registry.licence.object_unlinked') &&
        linkedTargetId &&
        !resolvedLinkedTarget
      ) {
        continue;
      }

      // Fail-closed: if a reassignment event references ANY principal the caller cannot read,
      // omit the entire history row so neither existence nor justification reason leaks it.
      if (auditRow.action === 'registry.licence.reassigned') {
        const hasUnauthorizedPrincipal = REASSIGN_PRINCIPAL_META_KEYS.some((key) => {
          const principalId = readStringField(meta, key);
          return Boolean(principalId && !resolveHistoryRef(meta, key));
        });
        if (hasUnauthorizedPrincipal) {
          continue;
        }
      }

      const statusChange =
        changesObj?.status && typeof changesObj.status === 'object'
          ? (changesObj.status as Record<string, unknown>)
          : null;

      const previousStatus =
        readStringField(meta, 'previousStatus') ?? readStringField(statusChange, 'from');
      const nextStatus =
        readStringField(meta, 'nextStatus') ??
        readStringField(statusChange, 'to') ??
        (auditRow.action === 'registry.licence.created' ? readStringField(meta, 'status') : null);

      const changedFields = Array.from(
        new Set([
          ...readStringArrayField(meta, 'fields'),
          ...(changesObj ? Object.keys(changesObj) : []),
        ])
      );

      const hasHolderChange = Boolean(
        readStringField(meta, 'previousHolderId') || readStringField(meta, 'newHolderId')
      );
      const hasIssuerChange = Boolean(
        readStringField(meta, 'previousIssuerId') || readStringField(meta, 'newIssuerId')
      );

      history.push({
        id: auditRow.id,
        occurredAt: auditRow.occurredAt.toISOString(),
        action: auditRow.action,
        actorDisplayName: auditRow.actorDisplayName ?? null,
        reason: readStringField(meta, 'reason') ?? readStringField(meta, 'note'),
        previousStatus,
        nextStatus,
        changedFields,
        asOfDate: readStringField(meta, 'asOfDate'),
        relationshipType: readStringField(meta, 'relationshipType'),
        holderChange: hasHolderChange
          ? {
              from: resolveHistoryRef(meta, 'previousHolderId'),
              to: resolveHistoryRef(meta, 'newHolderId'),
            }
          : null,
        issuerChange: hasIssuerChange
          ? {
              from: resolveHistoryRef(meta, 'previousIssuerId'),
              to: resolveHistoryRef(meta, 'newIssuerId'),
            }
          : null,
        linkedTarget: resolvedLinkedTarget,
      });
    }

    return {
      licence,
      scenarioClock,
      authority,
      holder,
      issuer,
      linkedObjects,
      holderOwnedWeapons,
      history,
      permissions: {
        canEdit,
        canManageLinks,
        canViewTimeline,
      },
    };
  }

  async create(
    eventId: string,
    data: CreateLicenceRequest,
    user: AuthenticatedUser
  ): Promise<LicenceResponse> {
    if (data.holderId === data.issuerId) {
      throw new BadRequestException('Holder and issuer must be different');
    }
    if (!licenceDatesOrdered(data.validFrom, data.validUntil)) {
      throw new BadRequestException('End date precedes start date');
    }

    const context = { eventId, resourceOwnerId: user.id };
    await this.authorization.assertAuthorized({
      user,
      permission: Permissions.REGISTRY_CREATE,
      context,
    });
    await this.authorization.assertAuthorized({
      user,
      permission: Permissions.REGISTRY_RELATIONSHIP_MANAGE,
      context,
    });
    if (data.visibility === 'SCENARIO') {
      const canScenario =
        (await this.authorization.authorize({
          user,
          permission: Permissions.SCENARIO_READ,
          context,
        })) ||
        (await this.authorization.authorize({
          user,
          permission: Permissions.SCENARIO_SECRET_READ,
          context,
        }));
      if (!canScenario) {
        throw new ForbiddenException('Scenario access required');
      }
    }
    if ((await this.access.getModuleImpacts(eventId, user)).get('registry') === 'UNAVAILABLE') {
      throw new ForbiddenException('Registry is unavailable');
    }

    const id = generateId();
    const createdItem = await this.db.transaction(async (tx) => {
      for (const [targetId, types] of [
        [data.holderId, ['person', 'organisation']],
        [data.issuerId, ['organisation']],
      ] as const) {
        const target = await this.registry.getResource(targetId, tx);
        if (
          !target ||
          target.eventId !== eventId ||
          !(types as readonly string[]).includes(target.resourceType)
        ) {
          throw new BadRequestException(
            'Holder or issuer is not a valid registry entity in this exercise'
          );
        }
        await this.access.assertCanAccessResource(user, targetId, Permissions.REGISTRY_READ, tx);
        await this.access.assertCanAccessResource(
          user,
          targetId,
          Permissions.REGISTRY_RELATIONSHIP_MANAGE,
          tx
        );
      }

      const identifier = await this.identifiers.allocate(eventId, 'licence', 'LIC', tx, 6);
      await this.registry.registerResource(eventId, 'licence', {
        id,
        visibility: data.visibility,
        ownerUserId: user.id,
        txClient: tx,
      });

      const [created] = await tx
        .insert(licences)
        .values({
          id,
          identifier,
          title: data.title,
          category: data.category,
          licenceNumber: data.licenceNumber,
          validFrom: data.validFrom,
          validUntil: data.validUntil,
          status: data.status,
          description: data.description,
        })
        .returning();

      const clock = await this.exerciseClock(eventId, tx);
      await this.audit.record({
        action: 'registry.licence.created',
        category: 'registry',
        eventId,
        resourceType: 'licence',
        resourceId: id,
        actorUserId: user.id,
        metadata: {
          category: data.category,
          status: data.status,
          validFrom: data.validFrom,
          validUntil: data.validUntil ?? null,
          asOfDate: clock?.asOfDate ?? null,
        },
        txClient: tx,
      });

      if (this.activity) {
        await this.activity.recordActivity(
          {
            eventId,
            resourceId: id,
            activityType: 'registry.licence.created',
            actorUserId: user.id,
            title: `Licence ${identifier} registered (${data.category})`,
            metadata: {
              category: data.category,
              status: data.status,
              validFrom: data.validFrom,
              validUntil: data.validUntil ?? null,
            },
            visibility: asActivityVisibility(data.visibility),
          },
          tx
        );
      }

      for (const [sourceResourceId, relationshipType] of [
        [data.holderId, 'HOLDS_LICENCE'],
        [data.issuerId, 'ISSUED_LICENCE'],
      ] as const) {
        await this.registry.createRelationship({
          eventId,
          sourceResourceId,
          targetResourceId: id,
          relationshipType,
          createdByUserId: user.id,
          txClient: tx,
        });
      }

      await this.search.emitSearchUpsert('licence', id, tx);
      if (!created) throw new BadRequestException('Licence was not created');
      return created;
    });

    const clock = await this.exerciseClock(eventId);
    return this.response(createdItem, { eventId, visibility: data.visibility }, clock?.asOfDate ?? null);
  }

  async update(
    eventId: string,
    id: string,
    data: UpdateLicenceRequest,
    user: AuthenticatedUser
  ): Promise<LicenceResponse> {
    const existing = await this.get(eventId, id, user);
    await this.access.assertCanAccessResource(user, id, Permissions.REGISTRY_UPDATE);

    await this.db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(licences)
        .where(eq(licences.id, id))
        .for('update')
        .limit(1);
      if (!current) throw new NotFoundException('Licence not found');

      const currentStatusParsed = LicenceStatusSchema.safeParse(current.status);
      if (currentStatusParsed.success && currentStatusParsed.data === 'ARCHIVED') {
        throw new BadRequestException('Archived licences cannot be modified');
      }

      if (
        !licenceDatesOrdered(
          data.validFrom ?? current.validFrom,
          data.validUntil === undefined ? current.validUntil : data.validUntil
        )
      ) {
        throw new BadRequestException('End date precedes start date');
      }

      let statusChanged = false;
      let auditAction = 'registry.licence.updated';
      const nextStatus = data.status;

      if (nextStatus !== undefined && nextStatus !== current.status) {
        if (
          !currentStatusParsed.success ||
          !canTransitionLicenceStatus(currentStatusParsed.data, nextStatus)
        ) {
          throw new BadRequestException(
            `Invalid licence status transition from ${current.status} to ${nextStatus}`
          );
        }
        statusChanged = true;
        auditAction = licenceTransitionAuditAction(currentStatusParsed.data, nextStatus);
      }

      const changes: Record<string, { from: unknown; to: unknown }> = {};
      for (const [key, nextVal] of Object.entries(data)) {
        const prevVal = (current as Record<string, unknown>)[key];
        if (prevVal !== nextVal) {
          changes[key] = { from: prevVal ?? null, to: nextVal ?? null };
        }
      }

      const [updated] = await tx
        .update(licences)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(licences.id, id))
        .returning();
      if (!updated) throw new NotFoundException('Licence not found');

      const clock = await this.exerciseClock(eventId, tx);
      await this.audit.record({
        action: auditAction,
        category: 'registry',
        eventId,
        resourceType: 'licence',
        resourceId: id,
        actorUserId: user.id,
        changes: Object.keys(changes).length > 0 ? changes : null,
        metadata: {
          fields: Object.keys(data),
          ...(statusChanged
            ? { previousStatus: current.status, nextStatus: updated.status }
            : {}),
          asOfDate: clock?.asOfDate ?? null,
        },
        txClient: tx,
      });

      if (this.activity) {
        await this.activity.recordActivity(
          {
            eventId,
            resourceId: id,
            activityType: auditAction,
            actorUserId: user.id,
            title: statusChanged
              ? `Licence ${updated.identifier} status changed: ${current.status} → ${updated.status}`
              : `Licence ${updated.identifier} updated`,
            metadata: {
              fields: Object.keys(data),
              ...(statusChanged
                ? { previousStatus: current.status, nextStatus: updated.status }
                : {}),
            },
            visibility: asActivityVisibility(existing.visibility),
          },
          tx
        );
      }

      await this.search.emitSearchUpsert('licence', id, tx);
    });

    return this.get(eventId, id, user);
  }

  async transitionStatus(
    eventId: string,
    id: string,
    input: TransitionLicenceStatusRequest,
    user: AuthenticatedUser
  ): Promise<LicenceDossierResponse> {
    const existing = await this.get(eventId, id, user);
    await this.access.assertCanAccessResource(user, id, Permissions.REGISTRY_UPDATE);

    await this.db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(licences)
        .where(eq(licences.id, id))
        .for('update')
        .limit(1);
      if (!current) throw new NotFoundException('Licence not found');

      const currentStatusParsed = LicenceStatusSchema.safeParse(current.status);
      if (!currentStatusParsed.success) {
        throw new BadRequestException(`Unsupported licence status: ${current.status}`);
      }
      const fromStatus: LicenceStatus = currentStatusParsed.data;
      const toStatus: LicenceStatus = input.status;

      if (fromStatus === toStatus) {
        throw new BadRequestException(`Licence is already in status ${toStatus}`);
      }
      if (!canTransitionLicenceStatus(fromStatus, toStatus)) {
        throw new BadRequestException(
          `Invalid licence status transition from ${fromStatus} to ${toStatus}`
        );
      }

      const trimmedReason = input.reason?.trim() || null;
      if (licenceTransitionRequiresReason(fromStatus, toStatus) && (!trimmedReason || trimmedReason.length < 3)) {
        throw new BadRequestException(
          'A justification reason of at least 3 characters is required for this status transition'
        );
      }

      const [updated] = await tx
        .update(licences)
        .set({ status: toStatus, updatedAt: new Date() })
        .where(eq(licences.id, id))
        .returning();
      if (!updated) throw new NotFoundException('Licence not found');

      const clock = await this.exerciseClock(eventId, tx);
      const action = licenceTransitionAuditAction(fromStatus, toStatus);

      await this.audit.record({
        action,
        category: 'registry',
        eventId,
        resourceType: 'licence',
        resourceId: id,
        actorUserId: user.id,
        changes: { status: { from: fromStatus, to: toStatus } },
        metadata: {
          previousStatus: fromStatus,
          nextStatus: toStatus,
          reason: trimmedReason,
          asOfDate: clock?.asOfDate ?? null,
        },
        txClient: tx,
      });

      if (this.activity) {
        await this.activity.recordActivity(
          {
            eventId,
            resourceId: id,
            activityType: action,
            actorUserId: user.id,
            title: `Licence ${updated.identifier} status changed: ${fromStatus} → ${toStatus}`,
            reason: trimmedReason,
            metadata: {
              previousStatus: fromStatus,
              nextStatus: toStatus,
              asOfDate: clock?.asOfDate ?? null,
            },
            visibility: asActivityVisibility(existing.visibility),
          },
          tx
        );
      }

      await this.search.emitSearchUpsert('licence', id, tx);
    });

    return this.getDossier(eventId, id, user);
  }

  async reassignPrincipals(
    eventId: string,
    id: string,
    input: ReassignLicencePrincipalsRequest,
    user: AuthenticatedUser
  ): Promise<LicenceDossierResponse> {
    const existing = await this.get(eventId, id, user);
    await this.access.assertCanAccessResource(user, id, Permissions.REGISTRY_UPDATE);
    await this.access.assertCanAccessResource(user, id, Permissions.REGISTRY_RELATIONSHIP_MANAGE);

    await this.db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(licences)
        .where(eq(licences.id, id))
        .for('update')
        .limit(1);
      if (!current) throw new NotFoundException('Licence not found');

      if (current.status === 'REVOKED' || current.status === 'ARCHIVED') {
        throw new BadRequestException(
          'Cannot reassign holder or issuing authority on a revoked or archived licence'
        );
      }

      // 1. Validate & authorize caller-supplied target principals BEFORE any comparison
      // against existing principals (prevents hidden UUID existence oracles).
      const inputValidations: Array<readonly [string, readonly string[]]> = [];
      if (input.holderId) {
        inputValidations.push([input.holderId, ['person', 'organisation']]);
      }
      if (input.issuerId) {
        inputValidations.push([input.issuerId, ['organisation']]);
      }
      for (const [targetId, allowedTypes] of inputValidations) {
        const target = await this.registry.getResource(targetId, tx);
        if (!target || target.eventId !== eventId || !allowedTypes.includes(target.resourceType)) {
          throw new BadRequestException(
            'New holder or issuing authority is not a valid registry entity in this exercise'
          );
        }
        await this.access.assertCanAccessResource(user, targetId, Permissions.REGISTRY_READ, tx);
        await this.access.assertCanAccessResource(
          user,
          targetId,
          Permissions.REGISTRY_RELATIONSHIP_MANAGE,
          tx
        );
      }

      const activePrincipalEdges = await tx
        .select()
        .from(resourceRelationships)
        .where(
          and(
            eq(resourceRelationships.eventId, eventId),
            eq(resourceRelationships.targetResourceId, id),
            inArray(resourceRelationships.relationshipType, ['HOLDS_LICENCE', 'ISSUED_LICENCE']),
            isNull(resourceRelationships.removedAt)
          )
        )
        .orderBy(desc(resourceRelationships.createdAt));

      const holderEdges = activePrincipalEdges.filter((e) => e.relationshipType === 'HOLDS_LICENCE');
      const issuerEdges = activePrincipalEdges.filter((e) => e.relationshipType === 'ISSUED_LICENCE');

      // 2. Authorize existing principals BEFORE comparing or removing their active edges
      // (matches ResourcesController.removeRelationship authorization parity).
      if (input.holderId) {
        for (const edge of holderEdges) {
          await this.access.assertCanAccessResource(
            user,
            edge.sourceResourceId,
            Permissions.REGISTRY_READ,
            tx
          );
          await this.access.assertCanAccessResource(
            user,
            edge.sourceResourceId,
            Permissions.REGISTRY_RELATIONSHIP_MANAGE,
            tx
          );
        }
      }
      if (input.issuerId) {
        for (const edge of issuerEdges) {
          await this.access.assertCanAccessResource(
            user,
            edge.sourceResourceId,
            Permissions.REGISTRY_READ,
            tx
          );
          await this.access.assertCanAccessResource(
            user,
            edge.sourceResourceId,
            Permissions.REGISTRY_RELATIONSHIP_MANAGE,
            tx
          );
        }
      }

      const previousHolderId = holderEdges[0]?.sourceResourceId ?? null;
      const previousIssuerId = issuerEdges[0]?.sourceResourceId ?? null;

      const nextHolderId = input.holderId ?? previousHolderId;
      const nextIssuerId = input.issuerId ?? previousIssuerId;

      if (!nextHolderId || !nextIssuerId) {
        throw new BadRequestException('Both holder and issuing authority must be defined');
      }
      if (nextHolderId === nextIssuerId) {
        throw new BadRequestException('Holder and issuer must be different');
      }

      const holderChanged = Boolean(input.holderId && input.holderId !== previousHolderId);
      const issuerChanged = Boolean(input.issuerId && input.issuerId !== previousIssuerId);
      if (!holderChanged && !issuerChanged) {
        throw new BadRequestException('Selected holder and issuer are already assigned to this licence');
      }

      const now = new Date();
      if (holderChanged && input.holderId) {
        if (holderEdges.length > 0) {
          await tx
            .update(resourceRelationships)
            .set({ removedAt: now })
            .where(inArray(resourceRelationships.id, holderEdges.map((e) => e.id)));
        }
        await this.registry.createRelationship({
          eventId,
          sourceResourceId: input.holderId,
          targetResourceId: id,
          relationshipType: 'HOLDS_LICENCE',
          createdByUserId: user.id,
          metadata: { reason: input.reason },
          txClient: tx,
        });
      }

      if (issuerChanged && input.issuerId) {
        if (issuerEdges.length > 0) {
          await tx
            .update(resourceRelationships)
            .set({ removedAt: now })
            .where(inArray(resourceRelationships.id, issuerEdges.map((e) => e.id)));
        }
        await this.registry.createRelationship({
          eventId,
          sourceResourceId: input.issuerId,
          targetResourceId: id,
          relationshipType: 'ISSUED_LICENCE',
          createdByUserId: user.id,
          metadata: { reason: input.reason },
          txClient: tx,
        });
      }

      await tx.update(licences).set({ updatedAt: now }).where(eq(licences.id, id));

      const clock = await this.exerciseClock(eventId, tx);
      const changes: Record<string, { from: string | null; to: string | null }> = {};
      if (holderChanged) changes.holderId = { from: previousHolderId, to: nextHolderId };
      if (issuerChanged) changes.issuerId = { from: previousIssuerId, to: nextIssuerId };

      await this.audit.record({
        action: 'registry.licence.reassigned',
        category: 'registry',
        eventId,
        resourceType: 'licence',
        resourceId: id,
        actorUserId: user.id,
        changes,
        metadata: {
          reason: input.reason,
          ...(holderChanged ? { previousHolderId, newHolderId: nextHolderId } : {}),
          ...(issuerChanged ? { previousIssuerId, newIssuerId: nextIssuerId } : {}),
          asOfDate: clock?.asOfDate ?? null,
        },
        txClient: tx,
      });

      if (this.activity) {
        await this.activity.recordActivity(
          {
            eventId,
            resourceId: id,
            activityType: 'registry.licence.reassigned',
            actorUserId: user.id,
            title: `Licence ${current.identifier} principals reassigned`,
            reason: input.reason,
            metadata: {
              holderChanged,
              issuerChanged,
              asOfDate: clock?.asOfDate ?? null,
            },
            visibility: asActivityVisibility(existing.visibility),
          },
          tx
        );
      }

      await this.search.emitSearchUpsert('licence', id, tx);
    });

    return this.getDossier(eventId, id, user);
  }

  async addLinkedObject(
    eventId: string,
    id: string,
    input: CreateLicenceLinkRequest,
    user: AuthenticatedUser
  ): Promise<LicenceDossierResponse> {
    if (input.targetResourceId === id) {
      throw new BadRequestException('A licence cannot be linked to itself');
    }

    const existing = await this.get(eventId, id, user);
    await this.access.assertCanAccessResource(user, id, Permissions.REGISTRY_RELATIONSHIP_MANAGE);

    await this.db.transaction(async (tx) => {
      const [current] = await tx
        .select({ status: licences.status })
        .from(licences)
        .where(eq(licences.id, id))
        .for('update')
        .limit(1);
      if (!current) throw new NotFoundException('Licence not found');
      if (current.status === 'ARCHIVED') {
        throw new BadRequestException('Cannot link objects to an archived licence');
      }

      const target = await this.registry.getResource(input.targetResourceId, tx);
      if (
        !target ||
        target.eventId !== eventId ||
        !LICENCE_LINKABLE_RESOURCE_TYPES.has(target.resourceType)
      ) {
        throw new BadRequestException(
          'Linked object must be an existing supported record in this exercise'
        );
      }

      const targetReadPerm = requiredReadPermissionForResourceType(target.resourceType);
      await this.access.assertCanAccessResource(user, input.targetResourceId, targetReadPerm, tx);
      await this.access.assertCanAccessResource(
        user,
        input.targetResourceId,
        Permissions.REGISTRY_RELATIONSHIP_MANAGE,
        tx
      );

      await this.registry.createRelationship({
        eventId,
        sourceResourceId: id,
        targetResourceId: input.targetResourceId,
        relationshipType: input.relationshipType,
        createdByUserId: user.id,
        metadata: input.note ? { note: input.note } : undefined,
        txClient: tx,
      });

      const clock = await this.exerciseClock(eventId, tx);
      await this.audit.record({
        action: 'registry.licence.linked',
        category: 'registry',
        eventId,
        resourceType: 'licence',
        resourceId: id,
        actorUserId: user.id,
        metadata: {
          targetResourceId: input.targetResourceId,
          targetResourceType: target.resourceType,
          relationshipType: input.relationshipType,
          note: input.note ?? null,
          asOfDate: clock?.asOfDate ?? null,
        },
        txClient: tx,
      });

      if (this.activity) {
        await this.activity.recordActivity(
          {
            eventId,
            resourceId: id,
            activityType: 'registry.licence.linked',
            actorUserId: user.id,
            title: `Licence ${existing.identifier} linked (${input.relationshipType})`,
            metadata: {
              relationshipType: input.relationshipType,
              targetResourceType: target.resourceType,
            },
            visibility: asActivityVisibility(existing.visibility),
          },
          tx
        );
      }
    });

    return this.getDossier(eventId, id, user);
  }

  async renew(
    eventId: string,
    id: string,
    input: RenewLicenceRequest,
    user: AuthenticatedUser
  ): Promise<LicenceDossierResponse> {
    const existing = await this.get(eventId, id, user);
    await this.access.assertCanAccessResource(user, id, Permissions.REGISTRY_UPDATE);

    await this.db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(licences)
        .where(eq(licences.id, id))
        .for('update')
        .limit(1);
      if (!current) throw new NotFoundException('Licence not found');

      if (current.status === 'REVOKED' || current.status === 'ARCHIVED') {
        throw new BadRequestException('Cannot renew or extend a revoked or archived licence');
      }
      if (!licenceDatesOrdered(current.validFrom, input.validUntil)) {
        throw new BadRequestException('End date precedes start date');
      }

      const [updated] = await tx
        .update(licences)
        .set({ validUntil: input.validUntil, updatedAt: new Date() })
        .where(eq(licences.id, id))
        .returning();
      if (!updated) throw new NotFoundException('Licence not found');

      const clock = await this.exerciseClock(eventId, tx);
      const trimmedReason = input.reason?.trim() || null;

      await this.audit.record({
        action: 'registry.licence.renewed',
        category: 'registry',
        eventId,
        resourceType: 'licence',
        resourceId: id,
        actorUserId: user.id,
        changes: { validUntil: { from: current.validUntil ?? null, to: input.validUntil } },
        metadata: {
          fields: ['validUntil'],
          previousValidUntil: current.validUntil ?? null,
          nextValidUntil: input.validUntil,
          reason: trimmedReason,
          asOfDate: clock?.asOfDate ?? null,
        },
        txClient: tx,
      });

      if (this.activity) {
        await this.activity.recordActivity(
          {
            eventId,
            resourceId: id,
            activityType: 'registry.licence.renewed',
            actorUserId: user.id,
            title: `Licence ${updated.identifier} extended to ${input.validUntil}`,
            reason: trimmedReason,
            metadata: {
              previousValidUntil: current.validUntil ?? null,
              nextValidUntil: input.validUntil,
              asOfDate: clock?.asOfDate ?? null,
            },
            visibility: asActivityVisibility(existing.visibility),
          },
          tx
        );
      }

      await this.search.emitSearchUpsert('licence', id, tx);
    });

    return this.getDossier(eventId, id, user);
  }

  async unlinkObject(
    eventId: string,
    id: string,
    relationshipId: string,
    user: AuthenticatedUser
  ): Promise<LicenceDossierResponse> {
    const existing = await this.get(eventId, id, user);
    await this.access.assertCanAccessResource(user, id, Permissions.REGISTRY_RELATIONSHIP_MANAGE);

    await this.db.transaction(async (tx) => {
      const [current] = await tx
        .select({ status: licences.status })
        .from(licences)
        .where(eq(licences.id, id))
        .for('update')
        .limit(1);
      if (!current) throw new NotFoundException('Licence not found');
      if (current.status === 'ARCHIVED') {
        throw new BadRequestException('Cannot unlink objects from an archived licence');
      }

      const [edge] = await tx
        .select()
        .from(resourceRelationships)
        .where(
          and(
            eq(resourceRelationships.id, relationshipId),
            eq(resourceRelationships.eventId, eventId),
            isNull(resourceRelationships.removedAt),
            or(
              eq(resourceRelationships.sourceResourceId, id),
              eq(resourceRelationships.targetResourceId, id)
            )
          )
        )
        .for('update')
        .limit(1);

      if (!edge) {
        throw new NotFoundException('Linked object relationship not found');
      }
      if (edge.relationshipType === 'HOLDS_LICENCE' || edge.relationshipType === 'ISSUED_LICENCE') {
        throw new BadRequestException('Principal assignments must be changed through reassign');
      }

      const targetResourceId =
        edge.sourceResourceId === id ? edge.targetResourceId : edge.sourceResourceId;
      const target = await this.registry.getResource(targetResourceId, tx);
      if (!target || target.eventId !== eventId) {
        throw new NotFoundException('Linked target record not found');
      }

      const targetReadPerm = requiredReadPermissionForResourceType(target.resourceType);
      await this.access.assertCanAccessResource(user, targetResourceId, targetReadPerm, tx);
      await this.access.assertCanAccessResource(
        user,
        targetResourceId,
        Permissions.REGISTRY_RELATIONSHIP_MANAGE,
        tx
      );

      await tx
        .update(resourceRelationships)
        .set({ removedAt: new Date() })
        .where(eq(resourceRelationships.id, edge.id));

      const clock = await this.exerciseClock(eventId, tx);
      await this.audit.record({
        action: 'registry.licence.object_unlinked',
        category: 'registry',
        eventId,
        resourceType: 'licence',
        resourceId: id,
        actorUserId: user.id,
        metadata: {
          relationshipId: edge.id,
          targetResourceId,
          targetResourceType: target.resourceType,
          relationshipType: edge.relationshipType,
          asOfDate: clock?.asOfDate ?? null,
        },
        txClient: tx,
      });

      if (this.activity) {
        await this.activity.recordActivity(
          {
            eventId,
            resourceId: id,
            activityType: 'registry.licence.object_unlinked',
            actorUserId: user.id,
            title: `Licence ${existing.identifier} unlinked (${edge.relationshipType})`,
            metadata: {
              relationshipType: edge.relationshipType,
              targetResourceType: target.resourceType,
            },
            visibility: asActivityVisibility(existing.visibility),
          },
          tx
        );
      }
    });

    return this.getDossier(eventId, id, user);
  }
}

@Controller('events/:eventId/registry/licences')
@UseGuards(AuthGuard)
export class LicencesController {
  constructor(private readonly service: LicencesService) {}

  @Get()
  async list(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Query() query: unknown,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) reply?: FastifyReply
  ) {
    const baseQuery = parseRegistryListQuery(query);
    const extra = parseLicenceListExtraFilters(query);
    if (!extra.success) {
      throw new BadRequestException(extra.message);
    }
    const page = await this.service.list(eventId, user, { ...baseQuery, ...extra.data });
    setRegistryPaginationHeaders(reply, page);
    return page;
  }

  @Get(':id')
  get(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser
  ) {
    return this.service.get(eventId, id, user);
  }

  @Get(':id/dossier')
  dossier(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser
  ) {
    return this.service.getDossier(eventId, id, user);
  }

  @Post()
  create(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const parsed = CreateLicenceRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.errors[0]?.message ?? 'Invalid licence');
    }
    return this.service.create(eventId, parsed.data, user);
  }

  @Patch(':id')
  update(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const parsed = UpdateLicenceRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.errors[0]?.message ?? 'Invalid licence update');
    }
    return this.service.update(eventId, id, parsed.data, user);
  }

  @Post(':id/transition')
  transitionStatus(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const parsed = parseTransitionLicenceStatus(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.message);
    }
    return this.service.transitionStatus(eventId, id, parsed.data, user);
  }

  @Post(':id/reassign')
  reassignPrincipals(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const parsed = parseReassignLicencePrincipals(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.message);
    }
    return this.service.reassignPrincipals(eventId, id, parsed.data, user);
  }

  @Post(':id/links')
  addLinkedObject(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const parsed = parseCreateLicenceLink(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.message);
    }
    return this.service.addLinkedObject(eventId, id, parsed.data, user);
  }

  @Post(':id/renew')
  renew(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const parsed = parseRenewLicence(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.message);
    }
    return this.service.renew(eventId, id, parsed.data, user);
  }

  @Delete(':id/links/:relationshipId')
  unlinkObject(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('relationshipId', ParseUUIDPipe) relationshipId: string,
    @CurrentUser() user: AuthenticatedUser
  ) {
    return this.service.unlinkObject(eventId, id, relationshipId, user);
  }
}
