import { z } from 'zod';

export const AnalysisReportTypeSchema = z.enum(['lab_analysis', 'forensic_analysis']);
export type AnalysisReportType = z.infer<typeof AnalysisReportTypeSchema>;

export const AnalysisRevisionStatusSchema = z.enum(['ACTIVE', 'SUPERSEDED', 'REVOKED']);
export type AnalysisRevisionStatus = z.infer<typeof AnalysisRevisionStatusSchema>;

export const AnalysisReceiptStateSchema = z.enum([
  'NOT_APPROVED',
  'AWAITING_RECEIPT',
  'ACKNOWLEDGED',
  'LEGACY_UNTRACKED',
]);
export type AnalysisReceiptState = z.infer<typeof AnalysisReceiptStateSchema>;

export const AnalysisReceiptSummarySchema = z.object({
  id: z.string().uuid(),
  revisionId: z.string().uuid(),
  acknowledgedByUserId: z.string().uuid(),
  acknowledgedByName: z.string().nullable().optional(),
  acknowledgedAt: z.string(),
  note: z.string().nullable().optional(),
});
export type AnalysisReceiptSummary = z.infer<typeof AnalysisReceiptSummarySchema>;

export const AnalysisSourceCaseLinkSchema = z.object({
  id: z.string().uuid(),
  caseNumber: z.string(),
  title: z.string(),
  evidenceId: z.string().uuid().optional(),
  evidenceNumber: z.string().optional(),
});
export type AnalysisSourceCaseLink = z.infer<typeof AnalysisSourceCaseLinkSchema>;

export const AnalysisReportRevisionSummarySchema = z.object({
  id: z.string().uuid(),
  revisionNumber: z.number().int().positive(),
  status: AnalysisRevisionStatusSchema,
  approvedAt: z.string(),
  approvedByUserId: z.string().uuid().nullable().optional(),
  approvedByName: z.string().nullable().optional(),
  revokedAt: z.string().nullable().optional(),
  revokedByName: z.string().nullable().optional(),
  revocationReason: z.string().nullable().optional(),
  legacyUntracked: z.boolean().default(false),
  receipt: AnalysisReceiptSummarySchema.nullable().optional(),
  /** Snapshot content is omitted when a REVOKED revision is read by a non-specialist. */
  snapshot: z.record(z.unknown()).nullable().optional(),
  snapshotRedacted: z.boolean().optional(),
});
export type AnalysisReportRevisionSummary = z.infer<typeof AnalysisReportRevisionSummarySchema>;

export const AcknowledgeAnalysisReceiptSchema = z.object({
  expectedRevisionId: z.string().uuid(),
  note: z.string().trim().max(1000).optional(),
}).strict();
export type AcknowledgeAnalysisReceiptRequest = z.infer<typeof AcknowledgeAnalysisReceiptSchema>;

export const AcknowledgeAnalysisReceiptResponseSchema = z.object({
  receipt: AnalysisReceiptSummarySchema,
  revisionId: z.string().uuid(),
  revisionNumber: z.number().int().positive(),
  alreadyAcknowledged: z.boolean(),
});
export type AcknowledgeAnalysisReceiptResponse = z.infer<typeof AcknowledgeAnalysisReceiptResponseSchema>;

export const RevokeAnalysisApprovalSchema = z.object({
  reason: z.string().trim().min(3).max(2000),
}).strict();
export type RevokeAnalysisApprovalRequest = z.infer<typeof RevokeAnalysisApprovalSchema>;
