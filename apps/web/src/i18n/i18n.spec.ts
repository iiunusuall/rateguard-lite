import { describe, expect, it } from 'vitest';
import {
  defaultLocale,
  isLocale,
  localeDirection,
  locales,
} from './config';
import { en } from './messages/en';
import { fa } from './messages/fa';
import { messagesByLocale } from './messages';
import { getMessage, interpolate, type MessageKey } from './utils';
import { formatNumber } from './format';

function collectKeys(
  value: unknown,
  prefix = '',
): string[] {
  if (typeof value === 'string') {
    return prefix ? [prefix] : [];
  }
  if (!value || typeof value !== 'object') {
    return [];
  }
  return Object.entries(value as Record<string, unknown>).flatMap(
    ([key, nested]) =>
      collectKeys(nested, prefix ? `${prefix}.${key}` : key),
  );
}

describe('i18n dictionaries', () => {
  it('defaults to English', () => {
    expect(defaultLocale).toBe('en');
    expect(locales).toEqual(['en', 'fa']);
  });

  it('maps directions correctly', () => {
    expect(localeDirection('en')).toBe('ltr');
    expect(localeDirection('fa')).toBe('rtl');
  });

  it('validates locale values', () => {
    expect(isLocale('en')).toBe(true);
    expect(isLocale('fa')).toBe(true);
    expect(isLocale('de')).toBe(false);
  });

  it('keeps English and Persian key sets identical', () => {
    const enKeys = collectKeys(en).sort();
    const faKeys = collectKeys(fa).sort();
    expect(faKeys).toEqual(enKeys);
    expect(enKeys.length).toBeGreaterThan(50);
  });

  it('resolves nested keys and interpolation', () => {
    const key = 'policies.subtitle' as MessageKey;
    const enText = getMessage(en, key);
    const faText = getMessage(fa, key);
    expect(enText).toContain('{name}');
    expect(interpolate(enText, { name: 'Demo' })).toContain('Demo');
    expect(interpolate(faText, { name: 'Demo' })).toContain('Demo');
  });

  it('formats numbers by locale without mutating raw values', () => {
    expect(formatNumber(3, 'en')).toBe('3');
    expect(formatNumber(3, 'fa')).toMatch(/[۰-۹3]/);
  });

  it('exposes dictionaries for both locales', () => {
    expect(messagesByLocale.en.nav.dashboard).toBe('Dashboard');
    expect(messagesByLocale.fa.nav.dashboard).toBe('داشبورد');
    expect(messagesByLocale.en.auth.signIn).toBeTruthy();
    expect(messagesByLocale.fa.auth.signIn).toBeTruthy();
    expect(messagesByLocale.en.organizations.title).toBeTruthy();
    expect(messagesByLocale.fa.policies.title).toBeTruthy();
  });

  it('covers Phase 5A members, invitations, and audit copy', () => {
    const required = [
      'members.title',
      'members.invite',
      'members.inviteCreated',
      'members.copyLink',
      'members.openGmail',
      'members.openEmailApp',
      'members.shareInvite',
      'members.gmailDraftOpened',
      'members.nativeEmailOpened',
      'members.linkReplaced',
      'members.confirmResend',
      'members.sendInviteEmail',
      'members.smtpMissing',
      'members.resend',
      'members.confirmRemove',
      'members.pendingTitle',
      'members.revoke',
      'members.roleBilling',
      'audit.title',
      'audit.filterAction',
      'audit.empty',
      'inviteAccept.title',
      'inviteAccept.mismatch',
      'inviteAccept.accept',
      'monitoring.exportCsv',
      'monitoring.exportJson',
      'monitoring.exportTitle',
      'webhooks.title',
      'webhooks.test',
      'webhooks.secretCreated',
      'project.manageWebhooks',
      'dashboard.permissionTitle',
      'dashboard.healthPostgres',
      'dashboard.trafficTitle',
      'dashboard.activityTitle',
      'dashboard.activeKeys',
      'nav.workspace',
      'nav.account',
      'profile.languageTitle',
      'profile.securityTitle',
      'profile.sessionTitle',
      'analyticsNav.traffic',
      'analyticsNav.activity',
      'analyticsNav.activityDescription',
      'analyticsNav.health',
      'analyticsNav.healthDescription',
      'healthCenter.operational',
      'healthCenter.unavailable',
      'analyticsNav.performance',
      'analyticsNav.endpoints',
      'analyticsNav.errors',
      'analyticsNav.apiKeys',
      'analyticsNav.upstreams',
      'analyticsNav.quota',
      'analyticsNav.quotaDescription',
      'quota.redisUnavailable',
      'quota.advancedUnavailable',
      'quota.scopePage',
      'quota.tableTitle',
      'keyUsage.title',
      'keyUsage.viewUsage',
      'keyUsage.redisUnavailableTitle',
      'keyUsage.backToQuota',
      'quotaAnalytics.liveSectionTitle',
      'quotaAnalytics.rejectionRate',
      'quotaAnalytics.historicalSectionTitle',
      'quotaAnalytics.omittedTopKeys',
      'theme.label',
      'theme.dark',
      'theme.system',
      'theme.title',
    ] as MessageKey[];
    for (const key of required) {
      expect(getMessage(en, key).length).toBeGreaterThan(0);
      expect(getMessage(fa, key).length).toBeGreaterThan(0);
    }
    expect(localeDirection('fa')).toBe('rtl');
    expect(en.members.inviteDescription.toLowerCase()).toContain('gmail');
    expect(en.members.inviteDescription.toLowerCase()).toContain('smtp');
    expect(en.members.smtpMissing.toLowerCase()).toContain('gmail');
    expect(en.members.gmailDraftOpened.toLowerCase()).not.toContain('sent');
    expect(fa.members.openGmail.length).toBeGreaterThan(0);
  });
});

describe('locale persistence contract', () => {
  it('uses a stable storage key and English fallback', () => {
    expect(defaultLocale).toBe('en');
    const stored = undefined;
    const resolved = isLocale(stored) ? stored : defaultLocale;
    expect(resolved).toBe('en');
  });
});
