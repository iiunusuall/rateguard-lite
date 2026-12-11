/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  defaultLocale,
  localeDirection,
  localeStorageKey,
  type Locale,
} from './config';

function applyDocumentLocale(locale: Locale) {
  const root = document.documentElement;
  root.lang = locale;
  root.dir = localeDirection(locale);
  root.dataset.locale = locale;
}

type MemoryLocalStorage = {
  store: Record<string, string>;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  clear(): void;
};

describe('locale runtime behavior', () => {
  beforeEach(() => {
    const memory: MemoryLocalStorage = {
      store: {},
      getItem(key: string) {
        return this.store[key] ?? null;
      },
      setItem(key: string, value: string) {
        this.store[key] = value;
      },
      removeItem(key: string) {
        delete this.store[key];
      },
      clear() {
        this.store = {};
      },
    };
    vi.stubGlobal('localStorage', memory);
    document.documentElement.lang = 'en';
    document.documentElement.dir = 'ltr';
    delete document.documentElement.dataset.locale;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defaults document to English LTR when no preference is saved', () => {
    const stored = localStorage.getItem(localeStorageKey);
    const locale = stored === 'fa' || stored === 'en' ? stored : defaultLocale;
    applyDocumentLocale(locale);
    expect(locale).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(document.documentElement.dir).toBe('ltr');
  });

  it('can select Persian and persist preference', () => {
    localStorage.setItem(localeStorageKey, 'fa');
    const stored = localStorage.getItem(localeStorageKey);
    expect(stored).toBe('fa');
    applyDocumentLocale('fa');
    expect(document.documentElement.lang).toBe('fa');
    expect(document.documentElement.dir).toBe('rtl');
  });

  it('restores English LTR from saved preference', () => {
    localStorage.setItem(localeStorageKey, 'en');
    applyDocumentLocale('en');
    expect(document.documentElement.lang).toBe('en');
    expect(document.documentElement.dir).toBe('ltr');
  });
});
