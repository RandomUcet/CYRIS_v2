'use client';

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

function useViewState() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  return useMemo(() => ({ page, setPage, search, setSearch, statusFilter, setStatusFilter }),
    [page, search, statusFilter]);
}

const CourtDocketViewContext = createContext<ReturnType<typeof useViewState> | null>(null);

export function CourtDocketViewProvider({ children }: { children: ReactNode }) {
  // Retain the view during court navigation, never in the URL or browser storage.
  const view = useViewState();
  return <CourtDocketViewContext.Provider value={view}>{children}</CourtDocketViewContext.Provider>;
}

export function useCourtDocketView() {
  const view = useContext(CourtDocketViewContext);
  if (!view) throw new Error('Court docket view is outside its layout');
  return view;
}
