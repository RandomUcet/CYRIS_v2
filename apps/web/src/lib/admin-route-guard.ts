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

/**
 * Fail-closed client-side route guard matching server workspace & endpoint permissions
 * for `/admin/**` routes. Server-side RBAC remains authoritative.
 */
export function canAccessAdminRoute(pathname: string, ctx: AdminRouteAccessContext): boolean {
  if (ctx.viewAs) return false;
  if (ctx.isPlatformAdmin) return true;

  const normalized = pathname.replace(/\/+$/, '') || '/';

  // Platform-administrator-only sections
  if (
    normalized === '/admin/health' ||
    normalized.startsWith('/admin/health/') ||
    normalized === '/admin/settings' ||
    normalized.startsWith('/admin/settings/') ||
    /^\/admin\/events\/[^/]+\/(data|report)(\/|$)/.test(normalized)
  ) {
    return false;
  }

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

  // Fail closed for any unrecognized admin route.
  return false;
}
