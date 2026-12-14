import type { MembershipResponse, RoleResponse } from '@cyris/contracts';
import { roleDisplayName } from './role-catalog';

export type RosterStatus = 'ACTIVE' | 'INACTIVE' | 'ACCOUNT_UNAVAILABLE';
export type RosterStatusFilter = 'ALL' | RosterStatus;
type RosterMember = Pick<MembershipResponse, 'user' | 'status' | 'units' | 'roles'>;

/** Distinguish same-name accounts using only identity already available in the authorized roster. */
export function rosterIdentityLabel(user: RosterMember['user'], fallback: string): string {
  const name = user?.displayName?.trim();
  const email = user?.email?.trim();
  if (name && email && name.toLowerCase() !== email.toLowerCase()) return `${name} (${email})`;
  return name || email || fallback;
}

export function rosterStatus(member: RosterMember): RosterStatus {
  if (member.user?.status !== 'ACTIVE') return 'ACCOUNT_UNAVAILABLE';
  return member.status === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE';
}

function normalize(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ł/g, 'l').trim();
}

type RoleLabel = (role: RosterMember['roles'][number]) => string;

/** Use stable role IDs from the already-authorized catalog, never infer from a name alone. */
export function rosterRoleLabels(
  locale: string,
  eventId: string | undefined,
  catalog: readonly Pick<RoleResponse, 'id' | 'eventId' | 'slug'>[],
): RoleLabel {
  const slugs = new Map(catalog.filter(role => eventId && role.eventId === eventId).map(role => [role.id, role.slug]));
  return role => {
    const slug = slugs.get(role.id);
    return slug ? roleDisplayName(locale, slug, role.name) : role.name;
  };
}

export function filterRoster<T extends RosterMember>(members: readonly T[], query: string, status: RosterStatusFilter, team: string, labelRole: RoleLabel = role => role.name, roleName = ''): T[] {
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  return members.filter(member => {
    if (status !== 'ALL' && rosterStatus(member) !== status) return false;
    if (team === 'NONE' ? member.units.length !== 0 : team !== 'ALL' && !member.units.some(unit => unit.id === team)) return false;
    if (roleName && !member.roles.some(role => labelRole(role) === roleName)) return false;
    if (!terms.length) return true;
    const text = normalize([member.user?.displayName, member.user?.email, ...member.units.map(unit => unit.name), ...member.roles.flatMap(role => [role.name, labelRole(role)])].join(' '));
    return terms.every(term => text.includes(term));
  });
}

export function rosterCounts(members: readonly RosterMember[]) {
  const result = { active: 0, inactive: 0, unavailable: 0, withoutTeam: 0 };
  for (const member of members) {
    const status = rosterStatus(member);
    if (status === 'ACTIVE') result.active++;
    else if (status === 'INACTIVE') result.inactive++;
    else result.unavailable++;
    if (!member.units.length) result.withoutTeam++;
  }
  return result;
}
