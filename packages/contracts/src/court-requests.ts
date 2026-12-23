import { z } from 'zod';

/** Formal simulation-only legal disclosure and expert-report requests. */
export const CourtRequestKindSchema = z.enum([
  'EVIDENCE', 'DOCUMENT', 'FORENSIC_REPORT', 'LAB_REPORT',
  'MEDICAL_REPORT', 'EXPERT_OPINION', 'OTHER',
]);
export const CourtRequestStatusSchema = z.enum(['OPEN', 'IN_PROGRESS', 'FULFILLED', 'DECLINED', 'CANCELLED']);
export const CreateCourtRequestSchema = z.object({
  kind: CourtRequestKindSchema,
  subject: z.string().trim().min(4).max(255),
  details: z.string().trim().min(10).max(5000),
  requestedFromUnitId: z.string().uuid().optional(),
  dueAt: z.string().datetime().optional(),
});
export const ReplyCourtRequestSchema = z.object({
  expectedRevision: z.number().int().positive(),
  status: z.enum(['IN_PROGRESS', 'FULFILLED', 'DECLINED']),
  response: z.string().trim().min(5).max(8000),
  linkedResourceId: z.string().uuid().optional(),
});
export const CourtRequestUpdateSchema = z.object({
  id: z.string().uuid(), requestId: z.string().uuid(),
  revision: z.number().int().min(2),
  status: z.enum(['IN_PROGRESS','FULFILLED','DECLINED']),
  response: z.string(),
  linkedResourceId: z.string().uuid().nullable(),
  linkedRevisionId: z.string().uuid().nullable().optional(),
  actorUserId: z.string().uuid().nullable(),
  createdAt: z.string(),
});
export type CourtRequestUpdate = z.infer<typeof CourtRequestUpdateSchema>;

export const CourtRequestItemSchema = z.object({
  id: z.string().uuid(), eventId: z.string().uuid(), courtCaseId: z.string().uuid(),
  kind: CourtRequestKindSchema, subject: z.string(), details: z.string(),
  requestedFromUnitId: z.string().uuid().nullable(),
  requestedByUserId: z.string().uuid(), status: CourtRequestStatusSchema,
  revision: z.number().int().positive(), dueAt: z.string().nullable(),
  response: z.string().nullable(), linkedResourceId: z.string().uuid().nullable(),
  linkedRevisionId: z.string().uuid().nullable().optional(),
  respondedByUserId: z.string().uuid().nullable(), respondedAt: z.string().nullable(),
  createdAt: z.string(), updatedAt: z.string(),
  history: z.array(CourtRequestUpdateSchema).default([]),
  // Event inbox projection only; not a grant to read the judicial case.
  canOpenCase: z.boolean().optional(),
  canRespond: z.boolean().optional(),
});
export type CreateCourtRequest = z.infer<typeof CreateCourtRequestSchema>;
export type ReplyCourtRequest = z.infer<typeof ReplyCourtRequestSchema>;
export type CourtRequestItem = z.infer<typeof CourtRequestItemSchema>;

export const LinkableCourtResourceSchema = z.object({
  id: z.string().uuid(),
  type: z.enum(['evidence', 'document', 'lab_analysis', 'forensic_analysis', 'medical_encounter']),
  identifier: z.string(),
  title: z.string(),
  approvedAt: z.string().nullable().optional(),
  revisionId: z.string().uuid().nullable().optional(),
  revisionNumber: z.number().int().positive().nullable().optional(),
  href: z.string(),
});
export type LinkableCourtResource = z.infer<typeof LinkableCourtResourceSchema>;
