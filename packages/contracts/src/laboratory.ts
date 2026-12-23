import { z } from 'zod';
import { TeamChecklistSnapshotSchema, TeamChecklistSubmissionSchema } from './checklists.js';
import { ResourceVisibilitySchema } from './resources.js';
import {
  AnalysisReceiptStateSchema,
  AnalysisReportRevisionSummarySchema,
  AnalysisSourceCaseLinkSchema,
} from './analysis-reports.js';

export const LabAnalysisStatusSchema = z.enum([
  'REQUESTED',
  'ACCEPTED',
  'IN_PROGRESS',
  'COMPLETED',
  'APPROVED',
  'REJECTED',
  'CANCELLED',
]);
export type LabAnalysisStatus = z.infer<typeof LabAnalysisStatusSchema>;

export const CreateLabAnalysisRequestSchema = z.object({
  analysisType: z.string().trim().min(1).max(64),
  evidenceIds: z.array(z.string().uuid()).min(1).max(30).refine(ids=>new Set(ids).size===ids.length,'Duplicate evidence references'),
  // Legacy clients used requestedFromUnitId as the destination when assignedUnitId was omitted.
  requestedFromUnitId: z.string().uuid().optional(),
  assignedUnitId: z.string().uuid().optional(),
  purpose: z.string().max(10000).optional(),
  method: z.string().max(10000).optional(),
  visibility: ResourceVisibilitySchema.default('EVENT'),
  causationId: z.string().uuid().optional(),
});

export type CreateLabAnalysisRequest = z.infer<typeof CreateLabAnalysisRequestSchema>;

export const UpdateLabAnalysisRequestSchema = z.object({
  status: LabAnalysisStatusSchema.optional(),
  assignedToUserId: z.string().uuid().optional(),
  assignedUnitId: z.string().uuid().optional(),
  method: z.string().optional(),
  findings: z.string().optional(),
  conclusion: z.string().optional(),
  notes: z.string().trim().max(2000).optional(),
  causationId: z.string().uuid().optional(),
});

export type UpdateLabAnalysisRequest = z.infer<typeof UpdateLabAnalysisRequestSchema>;

export const LabAnalysisResponseSchema = z.object({
  id: z.string().uuid(),
  eventId: z.string().uuid(),
  analysisNumber: z.string(),
  status: z.string(),
  requestedByUserId: z.string().uuid(),
  requestedFromUnitId: z.string().uuid().nullable().optional(),
  assignedToUserId: z.string().uuid().nullable().optional(),
  assignedUnitId: z.string().uuid().nullable().optional(),
  requestedAt: z.string(),
  acceptedAt: z.string().nullable().optional(),
  startedAt: z.string().nullable().optional(),
  completedAt: z.string().nullable().optional(),
  approvedAt: z.string().nullable().optional(),
  analysisType: z.string(),
  purpose: z.string().nullable().optional(),
  method: z.string().nullable().optional(),
  findings: z.string().nullable().optional(),
  conclusion: z.string().nullable().optional(),
  visibility: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  evidenceIds: z.array(z.string().uuid()).optional(),
  reportAvailable:z.boolean().optional(),
  requesterName:z.string().nullable().optional(),
  requestingUnitName:z.string().nullable().optional(),
  unitName:z.string().nullable().optional(),
  analystName:z.string().nullable().optional(),
});

export type LabAnalysisResponse = z.infer<typeof LabAnalysisResponseSchema>;

/** Exercise documentation prompts, not a professional laboratory SOP.
 * Keep historical v1 wording unchanged; instructor-managed versions follow separately. */
export const labIntakeChecklistV1=[
  {id:'identity',cs:'Označení vzorku odpovídá žádance',en:'Sample label matches the request',de:'Probenkennzeichnung entspricht dem Auftrag',pl:'Oznaczenie próbki odpowiada zleceniu'},
  {id:'condition',cs:'Stav vzorku a obalu je zaznamenán',en:'Sample and packaging condition recorded',de:'Zustand der Probe und Verpackung dokumentiert',pl:'Stan próbki i opakowania zapisany'},
  {id:'discrepancies',cs:'Nesrovnalosti nebo jejich nepřítomnost zaznamenány',en:'Discrepancies or their absence recorded',de:'Abweichungen oder deren Fehlen dokumentiert',pl:'Niezgodności lub ich brak zapisane'},
  {id:'scope',cs:'Rozsah žádanky a odpovědnost za převzetí ověřeny',en:'Request scope and receipt responsibility verified',de:'Auftragsumfang und Übernahmeverantwortung geprüft',pl:'Zakres zlecenia i odpowiedzialność za odbiór sprawdzone'},
] as const;
export const LabIntakeAnswerSchema=z.object({
  id:z.string().min(1).max(64),state:z.enum(['DONE','NOT_DONE','NOT_APPLICABLE']),note:z.string().trim().max(1000).optional(),
}).strict();
export type LabIntakeAnswer=z.infer<typeof LabIntakeAnswerSchema>;
export const LabIntakeChecklistSubmissionSchema=z.object({
  version:z.literal('lab-intake-v1'),
  answers:z.array(LabIntakeAnswerSchema).length(labIntakeChecklistV1.length),
}).strict().superRefine((value,ctx)=>{
  const ids=new Set(value.answers.map(a=>a.id));
  if(ids.size!==labIntakeChecklistV1.length||labIntakeChecklistV1.some(item=>!ids.has(item.id)))
    ctx.addIssue({code:z.ZodIssueCode.custom,path:['answers'],message:'Checklist must contain each expected item exactly once'});
  value.answers.forEach((answer,i)=>{
    if(answer.state!=='DONE'&&!answer.note?.trim())ctx.addIssue({code:z.ZodIssueCode.custom,path:['answers',i,'note'],message:'Explain each exception'});
  });
});
export type LabIntakeChecklistSubmission=z.infer<typeof LabIntakeChecklistSubmissionSchema>;
export const LabIntakeChecklistSnapshotSchema=z.object({
  version:z.literal('lab-intake-v1'),recordedAt:z.string().datetime({offset:true}),recordedBy:z.string().uuid(),
  answers:z.array(LabIntakeAnswerSchema.extend({cs:z.string(),en:z.string(),de:z.string(),pl:z.string()})).length(labIntakeChecklistV1.length),
}).strict();
export type LabIntakeChecklistSnapshot=z.infer<typeof LabIntakeChecklistSnapshotSchema>;
export function createLabIntakeChecklistSnapshot(submission:LabIntakeChecklistSubmission,actor:string,recordedAt:string):LabIntakeChecklistSnapshot {
  const validated=LabIntakeChecklistSubmissionSchema.parse(submission);
  const byId=new Map(validated.answers.map(answer=>[answer.id,answer]));
  return LabIntakeChecklistSnapshotSchema.parse({
    version:validated.version,recordedAt,recordedBy:actor,
    answers:labIntakeChecklistV1.map(item=>({...item,...byId.get(item.id)!})),
  });
}
export const ConfirmLabSampleReceiptSchema=z.object({
  evidenceId:z.string().uuid(),transferId:z.string().uuid(),
  condition:z.string().trim().min(1).max(2000),
  // Optional for existing integrations; the new workspace requests all required answers.
  checklist:z.union([LabIntakeChecklistSubmissionSchema,TeamChecklistSubmissionSchema]).optional(),
}).strict();
export type ConfirmLabSampleReceipt=z.infer<typeof ConfirmLabSampleReceiptSchema>;
export const LabSampleReceiptSchema=z.object({
  transferId:z.string().uuid(),receivedAt:z.string(),condition:z.string(),
  checklist:z.union([LabIntakeChecklistSnapshotSchema,TeamChecklistSnapshotSchema]).optional(),
});
export const LabAnalysisDetailSchema = LabAnalysisResponseSchema.extend({
  analystName: z.string().nullable(),
  unitName: z.string().nullable(),
  rejectionReason:z.string().nullable().optional(),
  evidenceItems: z.array(z.object({
    id: z.string().uuid(), title: z.string(), evidenceNumber: z.string(), status: z.string(), canOpen:z.boolean().optional(),
    pendingReceiptTransferId:z.string().uuid().optional(),receipt:LabSampleReceiptSchema.optional(),
  })),
  actions: z.object({
    accept: z.boolean(), work: z.boolean(), complete: z.boolean(), approve: z.boolean(),
    acknowledgeReceipt: z.boolean().optional(),
    revokeApproval: z.boolean().optional(),
  }),
  receiptState: AnalysisReceiptStateSchema.optional(),
  currentRevision: AnalysisReportRevisionSummarySchema.nullable().optional(),
  selectedRevision: AnalysisReportRevisionSummarySchema.nullable().optional(),
  revisions: z.array(AnalysisReportRevisionSummarySchema).optional(),
  canAcknowledgeReceipt: z.boolean().optional(),
  canRevokeApproval: z.boolean().optional(),
  requesterUnavailable: z.boolean().optional(),
  sourceCases: z.array(AnalysisSourceCaseLinkSchema).optional(),
});
export type LabAnalysisDetail = z.infer<typeof LabAnalysisDetailSchema>;

export const ReassignLabAnalysisRequestSchema = z.object({
  assignedToUserId: z.string().uuid().nullable().optional(),
  assignedUnitId: z.string().uuid().nullable().optional(),
  reason: z.string().trim().min(3, 'A reassignment reason is required'),
});
export type ReassignLabAnalysisRequest = z.infer<typeof ReassignLabAnalysisRequestSchema>;

export const CorrectLabAnalysisRequestSchema = z.object({
  status: LabAnalysisStatusSchema.optional(),
  assignedToUserId: z.string().uuid().nullable().optional(),
  assignedUnitId: z.string().uuid().nullable().optional(),
  reason: z.string().trim().min(3, 'A correction reason is required'),
});
export type CorrectLabAnalysisRequest = z.infer<typeof CorrectLabAnalysisRequestSchema>;
