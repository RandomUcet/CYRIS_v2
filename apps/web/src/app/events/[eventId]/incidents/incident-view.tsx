'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';

type IncidentReturnView = { incidentId: string; query: string };

const IncidentViewContext = createContext<{
  returnView: IncidentReturnView | null;
  rememberView: (view: IncidentReturnView) => void;
}>({ returnView: null, rememberView: () => {} });

export const useIncidentView = () => useContext(IncidentViewContext);

export function IncidentViewProvider({ children }: { children: ReactNode }) {
  const [returnView, rememberView] = useState<IncidentReturnView | null>(null);
  return <IncidentViewContext.Provider value={{ returnView, rememberView }}>{children}</IncidentViewContext.Provider>;
}
