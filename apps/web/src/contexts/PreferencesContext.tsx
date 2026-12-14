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

export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

interface PreferencesContextValue {
  locale: SupportedLocale;
  timezone: string;
  theme: ThemePreference;
  resolvedTheme: ResolvedTheme;
  setLocale: (locale: SupportedLocale) => Promise<void>;
  setTimezone: (timezone: string) => Promise<void>;
  setTheme: (theme: ThemePreference) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
  formatTime: (date: Date | string | null | undefined) => string;
  formatDate: (date: Date | string | null | undefined) => string;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

const STORAGE_KEY_LOCALE = 'cyris_locale';
const STORAGE_KEY_TIMEZONE = 'cyris_timezone';
const STORAGE_KEY_THEME = 'cyris_theme';

function resolveThemePreference(theme: ThemePreference): ResolvedTheme {
  if (theme === 'dark') return 'dark';
  if (theme === 'light') return 'light';
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function PreferencesProvider({ children }: { children: React.ReactNode }) {
  const { currentUser, viewAs } = useAuth();

  // Deterministic SSR-safe defaults; hydrate client storage & timezone after mount.
  const [locale, setLocaleState] = useState<SupportedLocale>('en');
  const [timezone, setTimezoneState] = useState<string>('UTC');
  const [theme, setThemeState] = useState<ThemePreference>('light');
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>('light');

  useEffect(() => {
    try {
      const savedLocale = localStorage.getItem(STORAGE_KEY_LOCALE) as SupportedLocale | null;
      if (savedLocale === 'en' || savedLocale === 'cs' || savedLocale === 'de' || savedLocale === 'pl') {
        setLocaleState(savedLocale);
      }
      const savedTheme = localStorage.getItem(STORAGE_KEY_THEME) as ThemePreference | null;
      if (savedTheme === 'light' || savedTheme === 'dark' || savedTheme === 'system') {
        setThemeState(savedTheme);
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

  useEffect(() => {
    const applyResolved = () => {
      const next = resolveThemePreference(theme);
      setResolvedTheme(next);
      document.documentElement.dataset.theme = next;
    };
    applyResolved();
    if (theme !== 'system' || typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => applyResolved();
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, [theme]);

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

  const setTheme = useCallback((nextTheme: ThemePreference) => {
    setThemeState(nextTheme);
    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem(STORAGE_KEY_THEME, nextTheme);
      }
    } catch {}
  }, []);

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
      theme,
      resolvedTheme,
      setLocale,
      setTimezone,
      setTheme,
      t,
      formatTime,
      formatDate,
    }),
    [locale, timezone, theme, resolvedTheme, setLocale, setTimezone, setTheme, t, formatTime, formatDate]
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
