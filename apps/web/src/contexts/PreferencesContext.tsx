'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from './AuthContext';
import { apiClient } from '@/lib/api-client';
import {
  type SupportedLocale,
  SUPPORTED_LOCALES,
  COMMON_TIMEZONES,
  translate,
  formatOperationalTime,
  formatOperationalDate,
} from '@/lib/i18n';

interface PreferencesContextValue {
  locale: SupportedLocale;
  timezone: string;
  setLocale: (locale: SupportedLocale) => Promise<void>;
  setTimezone: (timezone: string) => Promise<void>;
  t: (key: string, params?: Record<string, string | number>) => string;
  formatTime: (date: Date | string | null | undefined) => string;
  formatDate: (date: Date | string | null | undefined) => string;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

const STORAGE_KEY_LOCALE = 'cyris_locale';
const STORAGE_KEY_TIMEZONE = 'cyris_timezone';

export function PreferencesProvider({ children }: { children: React.ReactNode }) {
  const { currentUser, viewAs } = useAuth();

  // Deterministic SSR-safe defaults; hydrate client storage & timezone after mount.
  const [locale, setLocaleState] = useState<SupportedLocale>('en');
  const [timezone, setTimezoneState] = useState<string>('UTC');

  useEffect(() => {
    try {
      const savedLocale = localStorage.getItem(STORAGE_KEY_LOCALE) as SupportedLocale | null;
      if (savedLocale === 'en' || savedLocale === 'cs' || savedLocale === 'de' || savedLocale === 'pl') {
        setLocaleState(savedLocale);
      }
      const savedTimezone = localStorage.getItem(STORAGE_KEY_TIMEZONE);
      if (savedTimezone) {
        setTimezoneState(savedTimezone);
      } else {
        const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
        if (resolved) setTimezoneState(resolved);
      }
    } catch {}
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  // Sync preferences from backend when authenticated
  useEffect(() => {
    if (!currentUser) return;

    let mounted = true;
    apiClient
      .getUserPreferences()
      .then((res) => {
        if (!mounted || !res.ok || !res.data) return;
        const data = res.data;
        if (data.locale && (data.locale === 'en' || data.locale === 'cs' || data.locale === 'de' || data.locale === 'pl')) {
          setLocaleState(data.locale);
          if (typeof window !== 'undefined' && !viewAs) {
            localStorage.setItem(STORAGE_KEY_LOCALE, data.locale);
          }
        }
        if (data.timezone) {
          setTimezoneState(data.timezone);
          if (typeof window !== 'undefined' && !viewAs) {
            localStorage.setItem(STORAGE_KEY_TIMEZONE, data.timezone);
          }
        }
      })
      .catch(() => {});

    return () => {
      mounted = false;
    };
  }, [currentUser, viewAs]);

  const setLocale = useCallback(
    async (newLocale: SupportedLocale) => {
      setLocaleState(newLocale);
      if (typeof window !== 'undefined' && !viewAs) {
        localStorage.setItem(STORAGE_KEY_LOCALE, newLocale);
      }
      if (currentUser && !viewAs) {
        await apiClient.updateUserPreferences({ locale: newLocale }).catch(() => {});
      }
    },
    [currentUser, viewAs]
  );

  const setTimezone = useCallback(
    async (newTz: string) => {
      setTimezoneState(newTz);
      if (typeof window !== 'undefined' && !viewAs) {
        localStorage.setItem(STORAGE_KEY_TIMEZONE, newTz);
      }
      if (currentUser && !viewAs) {
        await apiClient.updateUserPreferences({ timezone: newTz }).catch(() => {});
      }
    },
    [currentUser, viewAs]
  );

  const t = useCallback(
    (key: string, params?: Record<string, string | number>) => {
      return translate(locale, key, params);
    },
    [locale]
  );

  const formatTime = useCallback(
    (date: Date | string | null | undefined) => {
      return formatOperationalTime(date, timezone, locale);
    },
    [timezone, locale]
  );

  const formatDate = useCallback(
    (date: Date | string | null | undefined) => {
      return formatOperationalDate(date, timezone, locale);
    },
    [timezone, locale]
  );

  const value = useMemo<PreferencesContextValue>(
    () => ({
      locale,
      timezone,
      setLocale,
      setTimezone,
      t,
      formatTime,
      formatDate,
    }),
    [locale, timezone, setLocale, setTimezone, t, formatTime, formatDate]
  );

  return (
    <PreferencesContext.Provider value={value}>
      {children}
    </PreferencesContext.Provider>
  );
}

export function usePreferences() {
  const ctx = useContext(PreferencesContext);
  if (!ctx) {
    throw new Error('usePreferences must be used within a PreferencesProvider');
  }
  return ctx;
}
