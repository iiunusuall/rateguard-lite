import { describe, expect, it } from 'vitest';
import { en } from '@/i18n/messages/en';
import { fa } from '@/i18n/messages/fa';
import type { Messages } from '@/i18n/messages';
import { getMessage, type MessageKey } from '@/i18n/utils';
import { auditActionOptions } from './audit-labels';
import { membershipRoleLabel } from './role-label';

function translate(dictionary: Messages) {
  return (key: MessageKey, vars?: Record<string, string | number>) => {
    const template = getMessage(dictionary, key);
    if (!vars) return template;
    return Object.entries(vars).reduce(
      (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
      template,
    );
  };
}

describe('audit action labels', () => {
  it('localizes API_KEY_UPDATED while the filter value stays the raw code', () => {
    const english = auditActionOptions(translate(en)).find(
      (option) => option.value === 'API_KEY_UPDATED',
    );
    const persian = auditActionOptions(translate(fa)).find(
      (option) => option.value === 'API_KEY_UPDATED',
    );

    expect(english).toEqual({
      value: 'API_KEY_UPDATED',
      label: 'API key updated',
    });
    expect(persian?.value).toBe('API_KEY_UPDATED');
    expect(persian?.label).toBe('کلید API به‌روز شد');
    expect(persian?.label).not.toBe('API_KEY_UPDATED');
  });

  it('localizes dashboard role labels', () => {
    expect(membershipRoleLabel('OWNER', translate(en))).toBe('Owner');
    expect(membershipRoleLabel('ADMIN', translate(en))).toBe('Admin');
    expect(membershipRoleLabel('MEMBER', translate(en))).toBe('Member');
    expect(membershipRoleLabel('OWNER', translate(fa))).toBe('مالک');
    expect(membershipRoleLabel('ADMIN', translate(fa))).toBe('ادمین');
    expect(membershipRoleLabel('MEMBER', translate(fa))).toBe('عضو');
  });
});
