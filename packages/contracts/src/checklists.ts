import { z } from 'zod';

export const ChecklistKindSchema = z.enum(['EVIDENCE_COLLECTION', 'LAB_INTAKE', 'FORENSIC_INTAKE']);
export type ChecklistKind = z.infer<typeof ChecklistKindSchema>;

export const ChecklistEvidenceScopeSchema = z.enum(['ALL', 'PHYSICAL', 'DIGITAL']);
export type ChecklistEvidenceScope = z.infer<typeof ChecklistEvidenceScopeSchema>;

export const ChecklistAnswerStateSchema = z.enum(['DONE', 'NOT_DONE', 'NOT_APPLICABLE']);
export type ChecklistAnswerState = z.infer<typeof ChecklistAnswerStateSchema>;

export const ChecklistItemDefinitionSchema = z
  .object({
    id: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[a-z0-9][a-z0-9_-]*$/i, 'Item ID must be alphanumeric with hyphens or underscores'),
    cs: z.string().trim().min(1).max(240),
    en: z.string().trim().min(1).max(240),
    de: z.string().trim().max(240).optional(),
    pl: z.string().trim().max(240).optional(),
  })
  .strict();
export type ChecklistItemDefinition = z.infer<typeof ChecklistItemDefinitionSchema>;

export const ChecklistAnswerSubmissionSchema = z
  .object({
    id: z.string().min(1).max(64),
    state: ChecklistAnswerStateSchema,
    note: z.string().trim().max(1000).optional(),
  })
  .strict();
export type ChecklistAnswerSubmission = z.infer<typeof ChecklistAnswerSubmissionSchema>;

export const TeamChecklistSubmissionSchema = z
  .object({
    version: z.string().trim().min(1).max(64),
    templateId: z.string().uuid(),
    answers: z.array(ChecklistAnswerSubmissionSchema).min(1).max(25),
  })
  .strict();
export type TeamChecklistSubmission = z.infer<typeof TeamChecklistSubmissionSchema>;

export const TeamChecklistSnapshotAnswerSchema = ChecklistAnswerSubmissionSchema.extend({
  cs: z.string(),
  en: z.string(),
  de: z.string().optional(),
  pl: z.string().optional(),
}).strict();

export const TeamChecklistSnapshotSchema = z
  .object({
    version: z.string().min(1).max(64),
    templateId: z.string().uuid(),
    templateTitle: z.string().min(1).max(160),
    recordedAt: z.string(),
    recordedBy: z.string().uuid(),
    evidenceType: z.string().optional(),
    answers: z.array(TeamChecklistSnapshotAnswerSchema).min(1).max(25),
  })
  .strict();
export type TeamChecklistSnapshot = z.infer<typeof TeamChecklistSnapshotSchema>;

export const PublishTeamChecklistTemplateSchema = z
  .object({
    unitId: z.string().uuid().nullable().optional(),
    checklistKind: ChecklistKindSchema,
    evidenceScope: ChecklistEvidenceScopeSchema.default('ALL'),
    title: z.string().trim().min(2).max(160),
    items: z.array(ChecklistItemDefinitionSchema).min(1).max(25),
  })
  .strict()
  .refine(
    (data) => new Set(data.items.map((item) => item.id)).size === data.items.length,
    { message: 'Checklist item IDs must be unique within a template' }
  );
export type PublishTeamChecklistTemplate = z.infer<typeof PublishTeamChecklistTemplateSchema>;

export const ActiveChecklistQuerySchema = z
  .object({
    kind: ChecklistKindSchema,
    evidenceType: z.string().trim().max(64).optional(),
    unitId: z.string().uuid().optional(),
  })
  .strict();
export type ActiveChecklistQuery = z.infer<typeof ActiveChecklistQuerySchema>;

export const ChecklistExecutionsQuerySchema = z
  .object({
    kind: ChecklistKindSchema.optional(),
    templateId: z.string().uuid().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();
export type ChecklistExecutionsQuery = z.infer<typeof ChecklistExecutionsQuerySchema>;

export interface TeamChecklistExecutionException {
  id: string;
  cs: string;
  en: string;
  de?: string;
  pl?: string;
  state: ChecklistAnswerState;
  note?: string;
}

export interface TeamChecklistExecutionRecord {
  auditEventId: string;
  checklistKind: ChecklistKind;
  recordedAt: string;
  actorUserId: string | null;
  actorName: string | null;
  templateId: string | null;
  templateTitle: string | null;
  versionCode: string;
  resourceId: string | null;
  resourceNumber: string | null;
  resourceTitle: string | null;
  analysisId: string | null;
  analysisNumber: string | null;
  doneCount: number;
  notDoneCount: number;
  notApplicableCount: number;
  totalCount: number;
  exceptions: TeamChecklistExecutionException[];
}

export interface TeamChecklistTemplateResponse {
  id: string;
  eventId: string;
  unitId: string | null;
  unitName: string | null;
  checklistKind: ChecklistKind;
  evidenceScope: ChecklistEvidenceScope;
  version: number;
  versionCode: string;
  title: string;
  items: ChecklistItemDefinition[];
  isActive: boolean;
  executionCount?: number;
  createdByUserId: string | null;
  createdByName: string | null;
  createdAt: string;
}

export interface ResolvedTeamChecklist {
  source: 'TEMPLATE' | 'BUILTIN';
  templateId: string | null;
  unitId: string | null;
  unitName: string | null;
  checklistKind: ChecklistKind;
  evidenceScope: ChecklistEvidenceScope;
  version: number;
  versionCode: string;
  title: string;
  items: ChecklistItemDefinition[];
}

export interface BuildTeamChecklistSnapshotInput {
  template: {
    id: string;
    versionCode: string;
    title: string;
    items: readonly ChecklistItemDefinition[];
  };
  submission: TeamChecklistSubmission;
  recordedBy: string;
  recordedAt: string;
  evidenceType?: string;
}

/**
 * Validates a submission against a specific published template version and produces
 * an immutable snapshot whose localized labels come strictly from the template.
 */
export function buildTeamChecklistSnapshot(
  input: BuildTeamChecklistSnapshotInput
): TeamChecklistSnapshot | null {
  const { template, submission, recordedBy, recordedAt, evidenceType } = input;
  if (submission.templateId !== template.id || submission.version !== template.versionCode) {
    return null;
  }

  const byId = new Map(submission.answers.map((answer) => [answer.id, answer]));
  if (byId.size !== template.items.length || submission.answers.length !== template.items.length) {
    return null;
  }

  const snapshotAnswers: Array<z.infer<typeof TeamChecklistSnapshotAnswerSchema>> = [];
  for (const item of template.items) {
    const answer = byId.get(item.id);
    if (!answer) {
      return null;
    }
    const note = answer.note?.trim() ?? '';
    if (answer.state !== 'DONE' && !note) {
      return null;
    }
    snapshotAnswers.push({
      id: item.id,
      cs: item.cs,
      en: item.en,
      ...(item.de?.trim() ? { de: item.de.trim() } : {}),
      ...(item.pl?.trim() ? { pl: item.pl.trim() } : {}),
      state: answer.state,
      ...(note ? { note } : {}),
    });
  }

  return {
    version: template.versionCode,
    templateId: template.id,
    templateTitle: template.title,
    recordedAt,
    recordedBy,
    ...(evidenceType ? { evidenceType } : {}),
    answers: snapshotAnswers,
  };
}

export const forensicIntakeChecklistV1: readonly ChecklistItemDefinition[] = [
  {
    id: 'write-blocker',
    cs: 'Zajištěn blokátor zápisu / read-only akvizice média',
    en: 'Write-blocker or read-only acquisition path verified',
    de: 'Schreibschutz bzw. schreibgeschützte Sicherung geprüft',
    pl: 'Zweryfikowano bloker zapisu / odczyt tylko do odczytu',
  },
  {
    id: 'seal-and-label',
    cs: 'Kontrola neporušenosti pečetě, označení nosiče a řetězce držení',
    en: 'Verified tamper seal, media label, and chain of custody',
    de: 'Siegel, Datenträgerkennzeichnung und Beweismittelkette geprüft',
    pl: 'Sprawdzono plombę, oznaczenie nośnika i łańcuch dowodowy',
  },
  {
    id: 'hash-baseline',
    cs: 'Výpočet a zaznamenání výchozího kryptografického hashe (SHA-256)',
    en: 'Baseline cryptographic hash (SHA-256) computed and recorded',
    de: 'Ausgangs-Hashwert (SHA-256) berechnet und dokumentiert',
    pl: 'Obliczono i zapisano bazowy skrót kryptograficzny (SHA-256)',
  },
  {
    id: 'sandbox-isolation',
    cs: 'Připraveno izolované forenzní pracovní prostředí bez síťového úniku',
    en: 'Isolated forensic workstation without network leakage prepared',
    de: 'Isolierte forensische Arbeitsumgebung ohne Netzwerkabfluss bereitgestellt',
    pl: 'Przygotowano izolowane środowisko kryminalistyczne bez wycieku sieciowego',
  },
];

export const BuiltinForensicIntakeChecklistSubmissionSchema = z
  .object({
    version: z.literal('forensic-intake-v1'),
    answers: z.array(ChecklistAnswerSubmissionSchema).length(forensicIntakeChecklistV1.length),
  })
  .strict();
export type BuiltinForensicIntakeChecklistSubmission = z.infer<
  typeof BuiltinForensicIntakeChecklistSubmissionSchema
>;

export interface ForensicIntakeChecklistSnapshot {
  version: string;
  templateId: string | null;
  templateTitle: string;
  recordedAt: string;
  recordedBy: string;
  answers: Array<z.infer<typeof TeamChecklistSnapshotAnswerSchema>>;
}

export function buildBuiltinForensicIntakeSnapshot(input: {
  submission: BuiltinForensicIntakeChecklistSubmission;
  recordedBy: string;
  recordedAt: string;
}): ForensicIntakeChecklistSnapshot | null {
  const byId = new Map(input.submission.answers.map((answer) => [answer.id, answer]));
  if (byId.size !== forensicIntakeChecklistV1.length) return null;
  const answers: Array<z.infer<typeof TeamChecklistSnapshotAnswerSchema>> = [];
  for (const item of forensicIntakeChecklistV1) {
    const answer = byId.get(item.id);
    if (!answer) return null;
    const note = answer.note?.trim() ?? '';
    if (answer.state !== 'DONE' && !note) return null;
    answers.push({
      id: item.id,
      cs: item.cs,
      en: item.en,
      ...(item.de ? { de: item.de } : {}),
      ...(item.pl ? { pl: item.pl } : {}),
      state: answer.state,
      ...(note ? { note } : {}),
    });
  }
  return {
    version: 'forensic-intake-v1',
    templateId: null,
    templateTitle: 'Digital Forensics Intake',
    recordedAt: input.recordedAt,
    recordedBy: input.recordedBy,
    answers,
  };
}
