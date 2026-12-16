import { MedicalEncounterItemSchema, type MedicalEncounterItem } from '@cyris/contracts';

export type MedicalRunSheetView = 'active' | 'triage' | 'transfers' | 'all';
export interface MedicalRunSheetFilters {
  view: MedicalRunSheetView;
  search?: string;
  triage?: string;
}

export function parseMedicalRunSheetView(value: string | null): MedicalRunSheetView {
  return value === 'triage' || value === 'transfers' || value === 'all' ? value : 'active';
}

/** One consistent filter for the live workspace and the printable run sheet. */
export function filterMedicalRunSheet(
  encounters: readonly MedicalEncounterItem[],
  filters: MedicalRunSheetFilters,
): MedicalEncounterItem[] {
  const fold = (text?: string | null) => (text ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ł/g, 'l').trim();
  const terms = fold(filters.search).split(/\s+/).filter(Boolean);
  return encounters.filter((record) => {
    if (filters.triage && record.triageCategory !== filters.triage) return false;
    if (terms.length) {
      const fields = [record.medicalNumber, record.personDisplayName, record.chiefComplaint, record.assignedUnitName].map(fold);
      if (!terms.every(term => fields.some(field => field.includes(term)))) return false;
    }
    if (filters.view === 'active') {
      return ['RECEIVED', 'TRIAGED', 'UNDER_CARE', 'STABILIZED'].includes(record.status);
    }
    if (filters.view === 'triage') return record.status === 'TRIAGED' || record.triageCategory === 'IMMEDIATE';
    if (filters.view === 'transfers') return record.status === 'TRANSFERRED' || Boolean(record.transferredAt);
    return true;
  });
}

export type MedicalRunSheetResult =
  | { kind: 'ready'; items: MedicalEncounterItem[] }
  | { kind: 'denied' | 'unavailable' };

export function readMedicalRunSheet(eventId: string, response: {
  ok: boolean;
  status?: number;
  data?: unknown;
}): MedicalRunSheetResult {
  if ([401, 403, 404].includes(response.status ?? 0)) return { kind: 'denied' };
  if (!response.ok) return { kind: 'unavailable' };
  const parsed = MedicalEncounterItemSchema.array().safeParse(response.data);
  if (!parsed.success || parsed.data.some(item => item.eventId !== eventId)) return { kind: 'unavailable' };
  return { kind: 'ready', items: parsed.data };
}

export const MEDICAL_RUN_SHEET_ERROR = {
  cs: { denied: 'Zdravotnické záznamy nejsou přístupné.', unavailable: 'Zdravotnický přehled se nepodařilo načíst.' },
  en: { denied: 'Medical records are not accessible.', unavailable: 'Unable to load the medical run sheet.' },
  de: { denied: 'Sanitätsakten sind nicht zugänglich.', unavailable: 'Die Sanitätsübersicht konnte nicht geladen werden.' },
  pl: { denied: 'Karty medyczne są niedostępne.', unavailable: 'Nie udało się wczytać zestawienia medycznego.' },
} as const;
