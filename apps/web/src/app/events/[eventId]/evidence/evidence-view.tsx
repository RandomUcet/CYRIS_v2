'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';

type EvidenceReturnView = { evidenceId: string; query: string };

const EvidenceViewContext = createContext<{
  returnView: EvidenceReturnView | null;
  rememberView: (view: EvidenceReturnView) => void;
}>({ returnView: null, rememberView: () => {} });

export const useEvidenceView = () => useContext(EvidenceViewContext);

export function EvidenceViewProvider({ children }: { children: ReactNode }) {
  const [returnView, rememberView] = useState<EvidenceReturnView | null>(null);
  return <EvidenceViewContext.Provider value={{ returnView, rememberView }}>{children}</EvidenceViewContext.Provider>;
}
