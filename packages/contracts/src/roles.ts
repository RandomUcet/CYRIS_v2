import { z } from 'zod';

export const RolePermissionEntrySchema = z.object({
  permissionKey: z.string().min(1),
  scope: z.enum(['PLATFORM', 'EVENT', 'UNIT', 'OWN', 'ASSIGNED']),
});

export type RolePermissionEntry = z.infer<typeof RolePermissionEntrySchema>;

export const CreateRoleRequestSchema = z.object({
  name: z.string().min(1).max(255),
  slug: z.string().min(2).max(128).regex(/^[a-z0-9-]+$/, 'Slug must be alphanumeric lowercase with hyphens'),
  description: z.string().optional(),
  permissions: z.array(RolePermissionEntrySchema).optional().default([]),
});

export type CreateRoleRequest = z.infer<typeof CreateRoleRequestSchema>;

export const UpdateRoleRequestSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  description: z.string().nullable().optional(),
  permissions: z.array(RolePermissionEntrySchema).optional(),
  expectedUpdatedAt: z.string().datetime().optional(),
});

export type UpdateRoleRequest = z.infer<typeof UpdateRoleRequestSchema>;

export const RoleResponseSchema = z.object({
  id: z.string().uuid(),
  eventId: z.string().uuid().nullable().optional(),
  name: z.string(),
  slug: z.string(),
  description: z.string().nullable().optional(),
  permissions: z.array(RolePermissionEntrySchema),
  createdAt: z.string(),
  updatedAt: z.string().optional(),
  assignmentCount: z.number().int().min(0).optional(),
});

export type RoleResponse = z.infer<typeof RoleResponseSchema>;

export const AssignRoleRequestSchema = z.object({
  roleId: z.string().uuid(),
  userId: z.string().uuid().optional(),
  membershipId: z.string().uuid().optional(),
  unitId: z.string().uuid().optional(),
}).refine((value) => Boolean(value.userId) !== Boolean(value.membershipId), {
  message: 'Exactly one userId or membershipId is required',
});

export type AssignRoleRequest = z.infer<typeof AssignRoleRequestSchema>;

export const ProvisionNewRoleSchema = z.object({
  tempKey: z.string().min(1).max(64),
  name: z.string().min(1).max(255),
  slug: z.string().min(2).max(128).regex(/^[a-z0-9-]+$/, 'Slug must be alphanumeric lowercase with hyphens'),
  description: z.string().max(500).optional(),
  permissions: z.array(RolePermissionEntrySchema).default([]),
});

export const ProvisionMemberEntrySchema = z.object({
  userId: z.string().uuid(),
  createMembership: z.boolean().optional().default(false),
  roleId: z.string().uuid().optional(),
  newRoleTempKey: z.string().min(1).max(64).optional(),
  roleBinding: z.enum(['UNIT', 'EVENT']).optional().default('UNIT'),
}).refine(
  (entry) => !(entry.roleId && entry.newRoleTempKey),
  { message: 'Choose either an existing role or a new role per member' }
);

export const ProvisionTeamRequestSchema = z.object({
  name: z.string().min(1).max(255),
  slug: z.string().min(2).max(128).regex(/^[a-z0-9-]+$/, 'Slug must be alphanumeric lowercase with hyphens'),
  kind: z.string().min(1).max(64).optional().default('TEAM'),
  description: z.string().max(1000).optional(),
  parentUnitId: z.string().uuid().nullable().optional(),
  capabilityKeys: z.array(z.string().min(1).max(64)).default([]),
  newRoles: z.array(ProvisionNewRoleSchema).max(20).default([]),
  members: z.array(ProvisionMemberEntrySchema).max(200).default([]),
});

export type ProvisionTeamRequest = z.infer<typeof ProvisionTeamRequestSchema>;

export const ProvisionTeamResponseSchema = z.object({
  unitId: z.string().uuid(),
  unitName: z.string(),
  unitSlug: z.string(),
  createdUnit: z.boolean(),
  createdRoleIds: z.array(z.string().uuid()),
  assignedMemberCount: z.number().int().min(0),
  assignedRoleCount: z.number().int().min(0),
  idempotentReplay: z.boolean().optional(),
});

export type ProvisionTeamResponse = z.infer<typeof ProvisionTeamResponseSchema>;

export const AccessCheckRequestSchema = z.object({
  userId: z.string().uuid(),
  permissionKey: z.string().min(1).max(128),
  unitId: z.string().uuid().optional(),
  resourceType: z.enum(['TASK', 'CASE', 'INCIDENT', 'EVIDENCE', 'FORENSIC_ANALYSIS', 'LAB_ANALYSIS', 'MEDICAL_ENCOUNTER', 'COURT_CASE']).optional(),
  resourceId: z.string().uuid().optional(),
});

export type AccessCheckRequest = z.infer<typeof AccessCheckRequestSchema>;

export const AccessGrantSourceSchema = z.object({
  kind: z.enum(['PLATFORM_ADMIN', 'PLATFORM_ROLE', 'EVENT_ROLE']),
  roleId: z.string().uuid().optional(),
  roleName: z.string(),
  roleSlug: z.string(),
  scope: z.enum(['PLATFORM', 'EVENT', 'UNIT', 'OWN', 'ASSIGNED']),
  unitId: z.string().uuid().nullable().optional(),
  unitName: z.string().nullable().optional(),
  unitActive: z.boolean().optional(),
  effective: z.boolean(),
});

export type AccessGrantSource = z.infer<typeof AccessGrantSourceSchema>;

export const AccessCheckResponseSchema = z.object({
  decision: z.enum(['ALLOWED', 'DENIED', 'NEEDS_RECORD']),
  reasonCode: z.enum([
    'ALLOWED_PLATFORM_ADMIN',
    'ALLOWED_PLATFORM_PERMISSION',
    'ALLOWED_EVENT_GRANT',
    'ALLOWED_UNIT_GRANT',
    'ALLOWED_RESOURCE_OWNER',
    'ALLOWED_RESOURCE_ASSIGNEE',
    'DENIED_USER_INACTIVE',
    'DENIED_NO_MEMBERSHIP',
    'DENIED_NO_MATCHING_GRANT',
    'DENIED_UNIT_ARCHIVED_OR_UNASSIGNED',
    'DENIED_SCOPE_MISMATCH',
    'DENIED_RECORD_UNAVAILABLE',
    'NEEDS_RECORD_FOR_CONTEXTUAL_SCOPE',
  ]),
  membershipStatus: z.string().nullable(),
  userStatus: z.string().nullable(),
  sources: z.array(AccessGrantSourceSchema),
});

export type AccessCheckResponse = z.infer<typeof AccessCheckResponseSchema>;

export const EffectiveUserAccessResponseSchema = z.object({
  userId: z.string().uuid(),
  displayName: z.string(),
  email: z.string(),
  userStatus: z.string(),
  testExpiresAt: z.string().nullable().optional(),
  authProviders: z.array(z.string()),
  isPlatformAdmin: z.boolean(),
  membership: z.object({
    id: z.string().uuid(),
    status: z.string(),
  }).nullable(),
  units: z.array(z.object({
    id: z.string().uuid(),
    name: z.string(),
    slug: z.string(),
    active: z.boolean(),
    capabilities: z.array(z.string()),
  })),
  assignments: z.array(z.object({
    assignmentId: z.string().uuid(),
    roleId: z.string().uuid(),
    roleName: z.string(),
    roleSlug: z.string(),
    unitId: z.string().uuid().nullable(),
    unitName: z.string().nullable(),
    unitActive: z.boolean(),
    permissions: z.array(RolePermissionEntrySchema),
  })),
  effectivePermissions: z.array(z.object({
    permissionKey: z.string(),
    scopes: z.array(z.enum(['PLATFORM', 'EVENT', 'UNIT', 'OWN', 'ASSIGNED'])),
    sourceRoleNames: z.array(z.string()),
  })),
  warnings: z.array(z.object({
    code: z.enum(['VISIBLE_AGENDA_WITHOUT_PERMISSION', 'PERMISSION_WITHOUT_VISIBLE_AGENDA', 'ARCHIVED_UNIT_GRANT']),
    agendaKey: z.string().optional(),
    permissionKey: z.string().optional(),
    unitName: z.string().optional(),
  })),
});

export type EffectiveUserAccessResponse = z.infer<typeof EffectiveUserAccessResponseSchema>;
