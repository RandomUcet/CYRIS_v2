export interface AdminRouteAccessContext {
  isPlatformAdmin: boolean;
  viewAs: unknown | null;
  hasPermission: (permission: string, eventId?: string) => boolean;
}

const DELEGATED_ADMIN_OVERVIEW_PERMISSIONS = [
  'event.create',
  'unit.manage',
  'membership.manage',
  'role.manage',
  'audit.read',
] as const;

const DELEGATED_ADMIN_EVENTS_PERMISSIONS = [
  ...DELEGATED_ADMIN_OVERVIEW_PERMISSIONS,
  'scenario.manage',
] as const;

function normalizeAdminPath(pathname: string): string {
  return pathname.replace(/\/+$/, '') || '/';
}

/**
 * Returns true when an `/admin/**` route strictly requires platform administrator
 * privileges (no delegated exercise permission can unlock it).
 */
export function isPlatformAdminOnlyRoute(pathname: string): boolean {
  const normalized = normalizeAdminPath(pathname);
  if (
    normalized === '/admin/health' ||
    normalized.startsWith('/admin/health/') ||
    normalized === '/admin/settings' ||
    normalized.startsWith('/admin/settings/') ||
    /^\/admin\/events\/[^/]+\/(data|report)(\/|$)/.test(normalized)
  ) {
    return true;
  }

  // Known delegated routes can be accessed by non-platform-admin exercise managers/auditors.
  if (
    normalized === '/admin' ||
    normalized === '/admin/events' ||
    normalized === '/admin/units' ||
    normalized.startsWith('/admin/units/') ||
    normalized === '/admin/users' ||
    normalized.startsWith('/admin/users/') ||
    normalized === '/admin/roles' ||
    normalized.startsWith('/admin/roles/') ||
    normalized === '/admin/audit' ||
    normalized.startsWith('/admin/audit/')
  ) {
    return false;
  }

  // Fail closed: any unrecognized `/admin/*` route requires platform admin.
  return true;
}

/**
 * Returns localized denial copy matching the denied admin route's privilege tier.
 */
export function getAdminDenialCopy(
  pathname: string,
  options: { viewAs: unknown | null; locale: string }
): { title: string; detail: string } {
  const cs = options.locale === 'cs';
  if (isPlatformAdminOnlyRoute(pathname)) {
    return {
      title: cs ? 'Je vyžadován přístup správce platformy.' : 'Platform administrator access required.',
      detail: options.viewAs
        ? cs
          ? 'Ukončete náhled účastníka v horní liště pro návrat do administrace.'
          : 'Exit participant preview in the top banner to return to administration.'
        : cs
          ? 'Tuto sekci mohou otevřít pouze správci platformy.'
          : 'Only platform administrators can access this administration section.',
    };
  }

  if (options.viewAs) {
    return {
      title: cs
        ? 'Administrace není v režimu náhledu dostupná'
        : 'Administration is unavailable in participant preview',
      detail: cs
        ? 'Ukončete náhled účastníka v horní liště pro návrat do administrace.'
        : 'Exit participant preview in the top banner to return to administration.',
    };
  }

  return {
    title: cs ? 'Přístup do administrace není povolen' : 'Administration access required',
    detail: cs
      ? 'Váš účet nemá potřebná oprávnění pro tuto část administrace.'
      : 'Your account does not hold the required permissions for this administration section.',
  };
}

/**
 * Fail-closed client-side route guard matching server workspace & endpoint permissions
 * for `/admin/**` routes. Server-side RBAC remains authoritative.
 */
export function canAccessAdminRoute(pathname: string, ctx: AdminRouteAccessContext): boolean {
  if (ctx.viewAs) return false;
  if (ctx.isPlatformAdmin) return true;

  if (isPlatformAdminOnlyRoute(pathname)) {
    return false;
  }

  const normalized = normalizeAdminPath(pathname);

  if (normalized === '/admin') {
    return DELEGATED_ADMIN_OVERVIEW_PERMISSIONS.some((permission) => ctx.hasPermission(permission));
  }

  if (normalized === '/admin/events') {
    return DELEGATED_ADMIN_EVENTS_PERMISSIONS.some((permission) => ctx.hasPermission(permission));
  }

  if (normalized === '/admin/units' || normalized.startsWith('/admin/units/')) {
    return ctx.hasPermission('unit.manage');
  }

  if (normalized === '/admin/users' || normalized.startsWith('/admin/users/')) {
    return ctx.hasPermission('membership.manage') || ctx.hasPermission('role.manage');
  }

  if (normalized === '/admin/roles' || normalized.startsWith('/admin/roles/')) {
    return ctx.hasPermission('role.manage') || ctx.hasPermission('role.read');
  }

  if (normalized === '/admin/audit' || normalized.startsWith('/admin/audit/')) {
    return ctx.hasPermission('audit.read');
  }

  return false;
}
