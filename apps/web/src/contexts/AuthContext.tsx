'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { apiClient } from '@/lib/api-client';
import type { CurrentUserResponse, LoginRequest, ViewAsContext } from '@cyris/contracts';
import { readViewAs, clearViewAs, VIEW_AS_INVALID_EVENT } from '@/lib/view-as';

const EMPTY_PERMISSIONS: readonly string[] = [];
const SESSION_FOCUS_COOLDOWN_MS = 5000;

export interface AuthContextType {
  currentUser: CurrentUserResponse | null;
  user: CurrentUserResponse | null;
  loading: boolean;
  login: (credentials: LoginRequest) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
  isPlatformAdmin: boolean;
  viewAs: ViewAsContext | null;
  previewInvalid: boolean;
  exitViewAs: () => Promise<void>;
  hasPermission: (permission: string, eventId?: string) => boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [currentUser, setCurrentUser] = useState<CurrentUserResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [viewAs, setViewAs] = useState<ViewAsContext | null>(null);
  const [previewInvalid, setPreviewInvalid] = useState(false);

  const sessionRequest = useRef(0);
  const lastSessionSyncAt = useRef(0);
  const refreshSession = useCallback(async () => {
    const request = ++sessionRequest.current;
    try {
      const res = await apiClient.getMe();
      if (request !== sessionRequest.current) return;
      if (res.ok && res.data) {
        lastSessionSyncAt.current = Date.now();
        const next = res.data;
        setCurrentUser(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
      } else if (res.status===401||res.status===403) {
        setCurrentUser(null);
      }
    } catch {
      // A transient network failure is not an explicit session revocation.
    } finally {
      if (request === sessionRequest.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const invalidate = () => setPreviewInvalid(true);
    window.addEventListener(VIEW_AS_INVALID_EVENT, invalidate);
    try { setViewAs(readViewAs()); } catch { setPreviewInvalid(true); }
    void refreshSession();
    return () => {++sessionRequest.current;window.removeEventListener(VIEW_AS_INVALID_EVENT, invalidate);};
  }, [refreshSession]);

  useEffect(() => {
    if (!currentUser) return;
    const refreshOnInterval = () => {
      if (document.visibilityState === 'visible') void refreshSession();
    };
    const refreshOnFocus = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastSessionSyncAt.current < SESSION_FOCUS_COOLDOWN_MS) return;
      void refreshSession();
    };
    window.addEventListener('focus', refreshOnFocus);
    document.addEventListener('visibilitychange', refreshOnFocus);
    const interval = window.setInterval(refreshOnInterval, 60000);
    return () => {
      window.removeEventListener('focus', refreshOnFocus);
      document.removeEventListener('visibilitychange', refreshOnFocus);
      window.clearInterval(interval);
    };
  }, [currentUser?.user.id, refreshSession]);

  const exitViewAs = useCallback(async () => {
    let validContext = false;
    try { validContext = Boolean(readViewAs()); } catch { /* Explicit exit also clears a damaged local receipt. */ }
    if (validContext) {
      const result = await apiClient.stopViewAs();
      if (!result.ok && result.code !== 'VIEW_AS_INVALID') throw new Error(result.error || 'Unable to end preview');
    }
    clearViewAs();
    // Clear all target data and pending requests before returning as administrator.
    window.location.replace('/admin/users');
  }, []);

  const login = useCallback(async (credentials: LoginRequest) => {
    const res = await apiClient.login(credentials);
    if (res.ok) {
      await refreshSession();
      return { ok: true };
    }
    return { ok: false, error: res.error || 'Authentication failed' };
  }, [refreshSession]);

  const logout = useCallback(async () => {
    ++sessionRequest.current;
    await apiClient.logout();
    if (typeof window !== 'undefined') {
      clearViewAs();
      localStorage.removeItem('cyris_selected_event');
      window.location.href = '/';
    }
    setCurrentUser(null);
  }, []);

  const platformPermissions = currentUser?.platformPermissions ?? EMPTY_PERMISSIONS;
  const isPlatformAdmin = !viewAs && platformPermissions.includes('platform.manage');

  const hasPermission = useCallback(
    (permission: string, eventId?: string): boolean => {
      if (!currentUser) return false;
      if (!viewAs && (platformPermissions.includes('platform.manage') || platformPermissions.includes(permission))) return true;
      return currentUser.memberships.some(
        (membership) =>
          (!eventId || membership.eventId === eventId) &&
          membership.status === 'ACTIVE' &&
          (membership.permissions ?? []).includes(permission)
      );
    },
    [currentUser, platformPermissions, viewAs]
  );

  const value = useMemo<AuthContextType>(
    () => ({
      currentUser,
      user: currentUser,
      loading,
      login,
      logout,
      refreshSession,
      isPlatformAdmin,
      viewAs,
      previewInvalid,
      exitViewAs,
      hasPermission,
    }),
    [currentUser, loading, login, logout, refreshSession, isPlatformAdmin, viewAs, previewInvalid, exitViewAs, hasPermission]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
