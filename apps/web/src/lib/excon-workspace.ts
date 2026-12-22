import type {ExconDashboardResponse, ReadinessResponse} from '@cyris/contracts';

const coreDependencies = ['postgres', 'redis', 'typesense', 'storage'] as const;

export type ExconInfrastructureStatus = 'operational' | 'degraded' | 'unavailable';

export function exconInfrastructureStatus(readiness: { ok: boolean; data?: ReadinessResponse }): ExconInfrastructureStatus {
  const { data } = readiness;
  const coreStatuses = coreDependencies.map(dependency => data?.dependencies?.[dependency]?.status);
  if ((data?.status !== 'ok' && data?.status !== 'down') ||
      !coreStatuses.every(status => status === 'up' || status === 'down')) return 'unavailable';

  if (data.status === 'down' || coreStatuses.includes('down')) return 'degraded';
  return readiness.ok ? 'operational' : 'unavailable';
}

type Snapshot=Pick<ExconDashboardResponse,'holds'|'broadcasts'|'participation'|'injects'>;
export function exconAttention(snapshot:Snapshot){
 return [
 {key:'holds',count:snapshot.holds.active,cs:'Provozní blokace cvičení',en:'Exercise operational holds',route:null},
 {key:'failed',count:snapshot.broadcasts.failed,cs:'Neúspěšné plánované zprávy',en:'Failed scheduled broadcasts',route:'/broadcast/failures'},
 {key:'urgent',count:snapshot.participation.urgentUnread,cs:'Nepřečtená urgentní doručení',en:'Unread urgent deliveries',route:'/broadcast'},
 {key:'ready',count:snapshot.injects.ready,cs:'Vstupy připravené k vydání',en:'Injects ready for release',route:'/scenario/control'},
 {key:'blocked',count:snapshot.injects.blocked,cs:'Vstupy čekající na podmínky',en:'Injects awaiting conditions',route:'/scenario/control'},
 ].filter(item=>item.count>0);
}
export function snapshotFreshness(asOf:string|undefined,now:number,automatic:boolean,failed:boolean):'fresh'|'stale'|'paused'{
 const timestamp=Date.parse(asOf??'');
 if(failed||!Number.isFinite(timestamp)||now-timestamp>60000||timestamp-now>60000)return 'stale';
 return automatic?'fresh':'paused';
}

export const EXCON_QUICK_RELEASE_TIMEOUT_MS = 15000;

export type ExconQuickReleaseBlockReason =
  | 'view_as'
  | 'permission'
  | 'no_snapshot'
  | 'wrong_event'
  | 'event_closed'
  | 'service_unavailable'
  | 'service_read_only'
  | 'operational_hold'
  | 'outage'
  | 'stale'
  | 'refreshing'
  | 'releasing'
  | 'target_missing'
  | 'target_not_ready';

export type ExconUpcomingInject = ExconDashboardResponse['upcomingInjects'][number];

export interface ExconQuickReleaseGateInput {
  eventId: string;
  allowed: boolean;
  hasReleasePermission: boolean;
  viewAs: boolean;
  isPlatformAdmin: boolean;
  serviceReadOnly: boolean;
  serviceUnavailable?: boolean;
  snapshot: ExconDashboardResponse | null;
  now: number;
  autoRefresh: boolean;
  hasError: boolean;
  refreshing: boolean;
  releasing: boolean;
  targetInjectId?: string;
}

export type ExconQuickReleaseGateResult =
  | { allowed: true; target?: ExconUpcomingInject }
  | { allowed: false; reason: ExconQuickReleaseBlockReason; canRefresh: boolean; target?: ExconUpcomingInject };

/**
 * Operational holds on ALL or scenario block non-platform-admin writes server-side.
 * Platform admins retain break-glass override via OperationalHoldsService.
 */
export function isScenarioOperationalHoldActive(
  holds: ExconDashboardResponse['holds'] | undefined,
  isPlatformAdmin: boolean,
): boolean {
  if (isPlatformAdmin || !holds || holds.active <= 0) return false;
  return holds.modules.some((mod) => {
    const normalized = mod.trim().toLowerCase();
    return normalized === 'all' || normalized === 'scenario';
  });
}

export function evaluateQuickReleaseGate(input: ExconQuickReleaseGateInput): ExconQuickReleaseGateResult {
  if (input.viewAs) return { allowed: false, reason: 'view_as', canRefresh: false };
  if (!input.allowed || !input.hasReleasePermission) {
    return { allowed: false, reason: 'permission', canRefresh: false };
  }
  if (!input.snapshot) {
    return { allowed: false, reason: input.hasError ? 'outage' : 'no_snapshot', canRefresh: true };
  }
  if (input.snapshot.event.id !== input.eventId) {
    return { allowed: false, reason: 'wrong_event', canRefresh: true };
  }
  if (['CLOSED', 'ARCHIVED'].includes(input.snapshot.event.status)) {
    return { allowed: false, reason: 'event_closed', canRefresh: false };
  }
  if (input.serviceUnavailable) {
    return { allowed: false, reason: 'service_unavailable', canRefresh: true };
  }
  if (input.serviceReadOnly) {
    return { allowed: false, reason: 'service_read_only', canRefresh: true };
  }
  if (isScenarioOperationalHoldActive(input.snapshot.holds, input.isPlatformAdmin)) {
    return { allowed: false, reason: 'operational_hold', canRefresh: true };
  }
  if (input.hasError) {
    return { allowed: false, reason: 'outage', canRefresh: true };
  }
  // 'paused' means auto-refresh is off while the snapshot is still within 60s and healthy.
  if (snapshotFreshness(input.snapshot.asOf, input.now, input.autoRefresh, input.hasError) === 'stale') {
    return { allowed: false, reason: 'stale', canRefresh: true };
  }
  if (input.refreshing) {
    return { allowed: false, reason: 'refreshing', canRefresh: false };
  }
  if (input.releasing) {
    return { allowed: false, reason: 'releasing', canRefresh: false };
  }
  if (input.targetInjectId !== undefined) {
    const target = input.snapshot.upcomingInjects.find((item) => item.id === input.targetInjectId);
    if (!target) return { allowed: false, reason: 'target_missing', canRefresh: true };
    if (target.status !== 'READY') return { allowed: false, reason: 'target_not_ready', canRefresh: true, target };
    return { allowed: true, target };
  }
  return { allowed: true };
}

export function isUncertainReleaseOutcome(result: { ok: boolean; status?: number; timedOut?: boolean }): boolean {
  if (result.ok) return false;
  if (result.timedOut) return true;
  if (result.status === undefined) return true;
  return result.status === 408 || result.status === 502 || result.status === 503 || result.status === 504 || result.status >= 500;
}
