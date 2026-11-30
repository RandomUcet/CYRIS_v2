import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import {
  RegistryListQuerySchema,
  type RegistryListQuery,
  type RegistryPage,
} from '@cyris/contracts';
import { ResourceVisibility } from '@cyris/db';
import { Permissions } from '@cyris/shared';
import type { AuthenticatedUser } from '../auth/session.service.js';
import type { AuthorizationService } from '../authorization/authorization.service.js';
import type { ResourceAccessService } from '../resources/resource-access.service.js';

export interface RegistryCandidateMeta {
  id: string;
  visibility: string;
  ownerUserId: string | null;
}

export function parseRegistryListQuery(raw?: unknown): RegistryListQuery {
  const parsed = RegistryListQuerySchema.safeParse(raw ?? {});
  if (!parsed.success) {
    throw new BadRequestException(
      parsed.error.errors[0]?.message ?? 'Invalid pagination or filter parameters'
    );
  }
  return parsed.data;
}

export function escapeRegistryLikePattern(query: string): string {
  return '%' + query.replace(/[\\%_]/g, (ch) => '\\' + ch) + '%';
}

export function setRegistryPaginationHeaders(
  reply: FastifyReply | undefined,
  page: RegistryPage<unknown>
): void {
  if (!reply) return;
  reply.header('X-Total-Count', String(page.total));
  reply.header('X-Page-Limit', String(page.limit));
  reply.header('X-Page-Offset', String(page.offset));
  reply.header('X-Has-More', page.hasMore ? 'true' : 'false');
}

/**
 * Enforces event-scoped registry list authorization before any domain rows are read.
 * Returns 'EVENT' for platform admins or principals with EVENT-level registry.read,
 * 'SCOPED' for principals with UNIT/OWN/ASSIGNED registry.read in this exercise,
 * or throws ForbiddenException for unauthorized and foreign-event principals.
 */
export async function resolveRegistryListAccess(
  authorization: AuthorizationService,
  eventId: string,
  user: AuthenticatedUser
): Promise<'EVENT' | 'SCOPED'> {
  const direct = await authorization.authorize({
    user,
    permission: Permissions.REGISTRY_READ,
    context: { eventId },
  });
  if (direct) return 'EVENT';

  const scoped = await authorization.hasEventCapability({
    user,
    permission: Permissions.REGISTRY_READ,
    eventId,
    resourceScopes: ['OWN', 'ASSIGNED'],
  });
  if (scoped) return 'SCOPED';

  throw new ForbiddenException(
    `Forbidden: Missing permission '${Permissions.REGISTRY_READ}' for this exercise.`
  );
}

/**
 * Paginates an already-deterministically-ordered candidate list using canonical ACL checks.
 * - Fails fast with 403 for unauthorized and foreign-event users before scanning domain rows.
 * - Counts ONLY authorized records in `total` (zero leak of RESTRICTED/SCENARIO/foreign rows).
 * - Fetches full entity rows ONLY for the requested page slice `[offset, offset + limit)`.
 */
export async function paginateAuthorizedRegistryCandidates<TItem>(params: {
  eventId: string;
  user: AuthenticatedUser;
  query: RegistryListQuery;
  authorization: AuthorizationService;
  resourceAccessService: ResourceAccessService;
  fetchOrderedCandidates: () => Promise<RegistryCandidateMeta[]>;
  fetchPageItems: (pageIds: string[]) => Promise<TItem[]>;
}): Promise<RegistryPage<TItem>> {
  const {
    eventId,
    user,
    query,
    authorization,
    resourceAccessService,
    fetchOrderedCandidates,
    fetchPageItems,
  } = params;

  const accessMode = await resolveRegistryListAccess(authorization, eventId, user);
  const candidates = await fetchOrderedCandidates();

  if (candidates.length === 0) {
    return {
      items: [],
      total: 0,
      limit: query.limit,
      offset: query.offset,
      hasMore: false,
      nextOffset: null,
    };
  }

  let authorizedIds: string[];

  if (accessMode === 'EVENT') {
    const eventVisibilityCandidates: RegistryCandidateMeta[] = [];
    const nonEventIds: string[] = [];

    for (const candidate of candidates) {
      if (candidate.visibility === ResourceVisibility.EVENT) {
        eventVisibilityCandidates.push(candidate);
      } else {
        nonEventIds.push(candidate.id);
      }
    }

    // For EVENT-scoped readers (and Platform Admins), every visibility='EVENT' registry
    // record in the exercise has identical ACL inputs (no explicit grant or ownership/unit
    // check applies to EVENT visibility). Probing one non-owned EVENT candidate through
    // filterAccessibleResourceIds verifies membership and module availability (e.g. active
    // disruptions) while checking every RESTRICTED/SCENARIO/UNIT record individually.
    const probeEventCandidate =
      eventVisibilityCandidates.length > 1
        ? eventVisibilityCandidates.find((c) => c.ownerUserId !== user.id)
        : undefined;

    if (probeEventCandidate) {
      const checkIds = [probeEventCandidate.id, ...nonEventIds];
      const accessibleSet = await resourceAccessService.filterAccessibleResourceIds(
        user,
        eventId,
        checkIds,
        Permissions.REGISTRY_READ
      );
      const eventRowsAccessible = accessibleSet.has(probeEventCandidate.id);
      authorizedIds = [];
      for (const candidate of candidates) {
        if (candidate.visibility === ResourceVisibility.EVENT) {
          if (eventRowsAccessible) authorizedIds.push(candidate.id);
        } else if (accessibleSet.has(candidate.id)) {
          authorizedIds.push(candidate.id);
        }
      }
    } else {
      const accessibleSet = await resourceAccessService.filterAccessibleResourceIds(
        user,
        eventId,
        candidates.map((c) => c.id),
        Permissions.REGISTRY_READ
      );
      authorizedIds = candidates
        .filter((c) => accessibleSet.has(c.id))
        .map((c) => c.id);
    }
  } else {
    const accessibleSet = await resourceAccessService.filterAccessibleResourceIds(
      user,
      eventId,
      candidates.map((c) => c.id),
      Permissions.REGISTRY_READ
    );
    authorizedIds = candidates
      .filter((c) => accessibleSet.has(c.id))
      .map((c) => c.id);
  }

  const total = authorizedIds.length;
  const pageIds = authorizedIds.slice(query.offset, query.offset + query.limit);

  const items = pageIds.length > 0 ? await fetchPageItems(pageIds) : [];
  const hasMore = query.offset + items.length < total;
  const nextOffset = hasMore ? query.offset + items.length : null;

  return {
    items,
    total,
    limit: query.limit,
    offset: query.offset,
    hasMore,
    nextOffset,
  };
}
