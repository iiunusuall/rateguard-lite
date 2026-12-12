import type { MessageKey } from '@/i18n/utils';

type Translate = (
  key: MessageKey,
  vars?: Record<string, string | number>,
) => string;

const ROLE_KEYS = {
  OWNER: 'members.roleOwner',
  ADMIN: 'members.roleAdmin',
  MEMBER: 'members.roleMember',
  BILLING: 'members.roleBilling',
} as const;

export function membershipRoleLabel(
  role: string | null | undefined,
  t: Translate,
): string {
  if (!role) return '';
  if (role in ROLE_KEYS) {
    return t(ROLE_KEYS[role as keyof typeof ROLE_KEYS]);
  }
  return role;
}
