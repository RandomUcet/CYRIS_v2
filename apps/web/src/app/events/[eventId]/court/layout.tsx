'use client';

import type { ReactNode } from 'react';
import { useParams } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { CourtDocketViewProvider } from './court-docket-view';

export default function CourtLayout({ children }: { children: ReactNode }) {
  const { eventId } = useParams<{ eventId: string }>();
  const { currentUser, viewAs } = useAuth();
  const scope = JSON.stringify([eventId, currentUser?.user.id, viewAs?.id,
    currentUser?.memberships.find(membership => membership.eventId === eventId),
    currentUser?.platformPermissions]);
  return <CourtDocketViewProvider key={scope}>{children}</CourtDocketViewProvider>;
}
