import { z } from 'zod';

export const LoginRequestSchema = z.object({
  identifier: z.string().min(1, 'Identifier (email or username) is required'),
  password: z.string().min(1, 'Password is required'),
});

export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const UserProfileSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  displayName: z.string(),
  status: z.enum(['ACTIVE', 'DISABLED']),
  lastLoginAt: z.string().nullable().optional(),
  createdAt: z.string(),
});

export type UserProfile = z.infer<typeof UserProfileSchema>;

export const MembershipSummarySchema = z.object({
  id: z.string().uuid(),
  eventId: z.string().uuid(),
  eventSlug: z.string(),
  eventName: z.string(),
  status: z.string(),
  roles: z.array(z.string()),
  permissions: z.array(z.string()),
  unitIds: z.array(z.string().uuid()),
});

export type MembershipSummary = z.infer<typeof MembershipSummarySchema>;

export const StartViewAsRequestSchema = z.object({
  reason: z.string().trim().min(3).max(500),
  eventId: z.string().uuid(),
  targetUserId: z.string().uuid(),
});
export type StartViewAsRequest = z.infer<typeof StartViewAsRequestSchema>;

export const ViewAsContextSchema = z.object({
  id: z.string().uuid(),
  eventId: z.string().uuid(),
  actorUserId: z.string().uuid(),
  targetUserId: z.string().uuid(),
  targetDisplayName: z.string(),
  startedAt: z.string(),
  expiresAt: z.string(),
  readOnly: z.literal(true),
});
export type ViewAsContext = z.infer<typeof ViewAsContextSchema>;

export const CurrentUserResponseSchema = z.object({
  user: UserProfileSchema,
  platformRoles: z.array(z.string()),
  platformPermissions: z.array(z.string()),
  memberships: z.array(MembershipSummarySchema),
  viewAs: ViewAsContextSchema.optional(),
});

export type CurrentUserResponse = z.infer<typeof CurrentUserResponseSchema>;

export const CreateLocalTestAccountSchema=z.object({displayName:z.string().trim().min(3).max(100),roleId:z.string().uuid(),unitId:z.string().uuid(),validHours:z.number().int().min(1).max(168)}).strict();
export type CreateLocalTestAccount=z.infer<typeof CreateLocalTestAccountSchema>;
export type LocalTestAccount={id:string;email:string;displayName:string;expiresAt:string;status:'ACTIVE'|'DISABLED'|'EXPIRED'};
export type LocalTestAccountCreated=LocalTestAccount&{password:string};

export const AdminAccountValidityModeSchema = z.enum(['PERMANENT', 'TEMPORARY']);
export type AdminAccountValidityMode = z.infer<typeof AdminAccountValidityModeSchema>;

export const AdminAccountStatusFilterSchema = z.enum(['ALL', 'ACTIVE', 'DISABLED', 'EXPIRED']);
export type AdminAccountStatusFilter = z.infer<typeof AdminAccountStatusFilterSchema>;

export const AdminAccountSourceFilterSchema = z.enum(['ALL', 'LOCAL', 'LDAP', 'OIDC']);
export type AdminAccountSourceFilter = z.infer<typeof AdminAccountSourceFilterSchema>;

export const AdminAccountValidityFilterSchema = z.enum(['ALL', 'PERMANENT', 'TEMPORARY']);
export type AdminAccountValidityFilter = z.infer<typeof AdminAccountValidityFilterSchema>;

export const AdminAccountListQuerySchema = z
  .object({
    q: z.string().trim().max(120).optional().default(''),
    status: AdminAccountStatusFilterSchema.optional().default('ALL'),
    source: AdminAccountSourceFilterSchema.optional().default('ALL'),
    validity: AdminAccountValidityFilterSchema.optional().default('ALL'),
    page: z.coerce.number().int().min(1).optional().default(1),
    pageSize: z.coerce.number().int().min(1).max(100).optional().default(25),
  })
  .strict();
export type AdminAccountListQuery = z.infer<typeof AdminAccountListQuerySchema>;

export const CreateAdminLocalAccountSchema = z
  .object({
    email: z.string().trim().email().max(255),
    displayName: z.string().trim().min(3).max(100),
    validityMode: AdminAccountValidityModeSchema.default('TEMPORARY'),
    validHours: z.number().int().min(1).max(8760).optional(),
    eventId: z.string().uuid().optional(),
    roleId: z.string().uuid().optional(),
    unitId: z.string().uuid().optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.validityMode === 'TEMPORARY' && val.validHours == null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['validHours'],
        message: 'validHours is required for temporary accounts',
      });
    }
    if (val.validityMode === 'PERMANENT' && val.validHours != null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['validHours'],
        message: 'validHours must not be provided for permanent accounts',
      });
    }
    const assignmentFields = [val.eventId, val.roleId, val.unitId];
    const provided = assignmentFields.filter((v) => v != null).length;
    if (provided !== 0 && provided !== 3) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['eventId'],
        message: 'eventId, roleId, and unitId must all be supplied together',
      });
    }
  });
export type CreateAdminLocalAccount = z.infer<typeof CreateAdminLocalAccountSchema>;

export const UpdateAdminAccountSchema = z
  .object({
    displayName: z.string().trim().min(3).max(100).optional(),
    status: z.enum(['ACTIVE', 'DISABLED']).optional(),
    validityMode: AdminAccountValidityModeSchema.optional(),
    validHours: z.number().int().min(1).max(8760).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (
      val.displayName === undefined &&
      val.status === undefined &&
      val.validityMode === undefined &&
      val.validHours === undefined
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'At least one field must be supplied',
      });
    }
    if (val.validityMode === 'TEMPORARY' && val.validHours == null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['validHours'],
        message: 'validHours is required for temporary validity',
      });
    }
    if (val.validityMode !== 'TEMPORARY' && val.validHours != null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['validHours'],
        message: 'validHours is allowed only when setting temporary validity',
      });
    }
  });
export type UpdateAdminAccount = z.infer<typeof UpdateAdminAccountSchema>;

export const AssignAdminAccountMembershipSchema = z
  .object({
    eventId: z.string().uuid(),
    roleId: z.string().uuid(),
    unitId: z.string().uuid(),
  })
  .strict();
export type AssignAdminAccountMembership = z.infer<typeof AssignAdminAccountMembershipSchema>;

export interface AdminAccountSummary {
  id: string;
  email: string;
  displayName: string;
  status: 'ACTIVE' | 'DISABLED';
  effectiveStatus: 'ACTIVE' | 'DISABLED' | 'EXPIRED';
  validity: AdminAccountValidityMode;
  expiresAt: string | null;
  sources: Array<'LOCAL' | 'LDAP' | 'OIDC'>;
  isPlatformAdmin: boolean;
  membershipCount: number;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface AdminAccountMembershipUnit {
  id: string;
  name: string;
}

export interface AdminAccountMembershipRole {
  id: string;
  name: string;
  slug: string;
  unitId: string | null;
  unitName: string | null;
}

export interface AdminAccountMembershipDetail {
  membershipId: string;
  eventId: string;
  eventName: string;
  eventStatus: string;
  status: string;
  joinedAt: string;
  units: AdminAccountMembershipUnit[];
  roles: AdminAccountMembershipRole[];
}

export interface AdminAccountDetail extends AdminAccountSummary {
  memberships: AdminAccountMembershipDetail[];
}

export interface AdminAccountListResponse {
  items: AdminAccountSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AdminAccountCredentialResponse {
  account: AdminAccountSummary;
  password: string;
}
