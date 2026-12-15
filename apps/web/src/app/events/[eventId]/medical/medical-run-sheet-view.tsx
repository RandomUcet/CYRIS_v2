'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import type { MedicalRunSheetView } from '@/lib/medical-run-sheet';

// A list return needs no patient search text in the detail URL or browser storage.
type EncounterOrigin = { encounterId: string; view: MedicalRunSheetView; search: string; triage: string };

const MedicalViewContext = createContext<{
  origin: EncounterOrigin | null;
  rememberOrigin: (origin: EncounterOrigin) => void;
}>({ origin: null, rememberOrigin: () => {} });

export const useMedicalRunSheetView = () => useContext(MedicalViewContext);

export function MedicalRunSheetViewProvider({ children }: { children: ReactNode }) {
  const [origin, rememberOrigin] = useState<EncounterOrigin | null>(null);
  return <MedicalViewContext.Provider value={{ origin, rememberOrigin }}>{children}</MedicalViewContext.Provider>;
}
