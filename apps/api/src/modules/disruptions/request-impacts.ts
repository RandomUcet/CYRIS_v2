import type { CyrisDatabase } from '@cyris/db';
import type { AuthenticatedUser } from '../auth/session.service.js';
import { readModuleImpacts } from './read-module-impacts.js';

type Impacts = ReturnType<typeof readModuleImpacts>;

export interface AvailabilityRequestScope {
  actorUserId?: string;
  targetUserId?: string;
  eventId?: string;
}

interface AvailabilityRequestState {
  userId: string;
  principalKey: string;
  byEvent: Map<string, Impacts>;
}

// The authentication guard creates a fresh principal for each HTTP request.
// Domain services called outside HTTP always read current state.
const requests = new WeakMap<AuthenticatedUser, AvailabilityRequestState>();

function buildPrincipalKey(user: AuthenticatedUser, scope?: AvailabilityRequestScope): string {
  return `${user.id}|${scope?.actorUserId ?? ''}|${scope?.targetUserId ?? ''}|${scope?.eventId ?? ''}`;
}

export function beginAvailabilityRequest(
  user: AuthenticatedUser,
  scope?: AvailabilityRequestScope
): void {
  const principalKey = buildPrincipalKey(user, scope);
  const existing = requests.get(user);
  if (existing && existing.userId === user.id && existing.principalKey === principalKey) {
    return;
  }
  requests.set(user, {
    userId: user.id,
    principalKey,
    byEvent: new Map(),
  });
}

export function requestModuleImpacts(
  db: Pick<CyrisDatabase, 'select'>,
  eventId: string,
  user: AuthenticatedUser
): Impacts {
  const state = requests.get(user);
  if (!state || state.userId !== user.id) {
    return readModuleImpacts(db, eventId, user.id);
  }
  const cacheKey = `${state.principalKey}:${eventId}`;
  const existing = state.byEvent.get(cacheKey);
  if (existing) {
    return existing;
  }
  const pending = readModuleImpacts(db, eventId, user.id).catch((err) => {
    if (state.byEvent.get(cacheKey) === pending) {
      state.byEvent.delete(cacheKey);
    }
    throw err;
  });
  state.byEvent.set(cacheKey, pending);
  return pending;
}
