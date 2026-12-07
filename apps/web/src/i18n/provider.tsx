'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  defaultLocale,
  isLocale,
  localeDirection,
  localeStorageKey,
  type Locale,
} from './config';
import { messagesByLocale } from './messages';
import { formatDate, formatNumber } from './format';
import {
  getMessage,
  interpolate,
  type MessageKey,
} from './utils';

type TranslateFn = (
  key: MessageKey,
  vars?: Record<string, string | number>,
) => string;

type I18nContextValue = {
  locale: Locale;
  dir: 'ltr' | 'rtl';
  setLocale: (locale: Locale) => void;
  t: TranslateFn;
  formatNumber: (value: number) => string;
  formatDate: (value: string | number | Date) => string;
};

const I18nContext = createContext<I18nContextValue | null>(null);

function readStoredLocale(): Locale {
  if (typeof window === 'undefined') return defaultLocale;
  try {
    const stored = window.localStorage.getItem(localeStorageKey);
    if (isLocale(stored)) return stored;
  } catch {
    // ignore storage failures
  }
  return defaultLocale;
}

function applyDocumentLocale(locale: Locale) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.lang = locale;
  root.dir = localeDirection(locale);
  root.dataset.locale = locale;
}

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(defaultLocale);

  useEffect(() => {
    const initial = readStoredLocale();
    setLocaleState(initial);
    applyDocumentLocale(initial);
  }, []);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    applyDocumentLocale(next);
    try {
      window.localStorage.setItem(localeStorageKey, next);
    } catch {
      // ignore storage failures
    }
  }, []);

  const value = useMemo<I18nContextValue>(() => {
    const dictionary = messagesByLocale[locale];
    return {
      locale,
      dir: localeDirection(locale),
      setLocale,
      t: (key, vars) => interpolate(getMessage(dictionary, key), vars),
      formatNumber: (n) => formatNumber(n, locale),
      formatDate: (d) => formatDate(d, locale),
    };
  }, [locale, setLocale]);

  return (
    <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within LocaleProvider');
  }
  return ctx;
}
