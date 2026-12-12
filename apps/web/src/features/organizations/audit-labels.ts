import {
  ORG_AUDIT_ACTIONS,
  ORG_AUDIT_ENTITY_TYPES,
  type OrgAuditAction,
  type OrgAuditEntityType,
} from '@rateguard/shared';
import type { MessageKey } from '@/i18n/utils';

type Translate = (
  key: MessageKey,
  vars?: Record<string, string | number>,
) => string;

const ACTION_KEYS = {
  ORG_CREATED: 'audit.actions.ORG_CREATED',
  ORG_UPDATED: 'audit.actions.ORG_UPDATED',
  MEMBER_ADDED: 'audit.actions.MEMBER_ADDED',
  MEMBER_REMOVED: 'audit.actions.MEMBER_REMOVED',
  MEMBER_ROLE_CHANGED: 'audit.actions.MEMBER_ROLE_CHANGED',
  INVITATION_CREATED: 'audit.actions.INVITATION_CREATED',
  INVITATION_RESENT: 'audit.actions.INVITATION_RESENT',
  INVITATION_REVOKED: 'audit.actions.INVITATION_REVOKED',
  INVITATION_ACCEPTED: 'audit.actions.INVITATION_ACCEPTED',
  INVITATION_EMAIL_SENT: 'audit.actions.INVITATION_EMAIL_SENT',
  INVITATION_EMAIL_FAILED: 'audit.actions.INVITATION_EMAIL_FAILED',
  PROJECT_CREATED: 'audit.actions.PROJECT_CREATED',
  PROJECT_UPDATED: 'audit.actions.PROJECT_UPDATED',
  POLICY_CREATED: 'audit.actions.POLICY_CREATED',
  POLICY_UPDATED: 'audit.actions.POLICY_UPDATED',
  POLICY_ACTIVATED: 'audit.actions.POLICY_ACTIVATED',
  POLICY_DEACTIVATED: 'audit.actions.POLICY_DEACTIVATED',
  POLICY_SET_DEFAULT: 'audit.actions.POLICY_SET_DEFAULT',
  POLICY_DELETED: 'audit.actions.POLICY_DELETED',
  UPSTREAM_CREATED: 'audit.actions.UPSTREAM_CREATED',
  UPSTREAM_UPDATED: 'audit.actions.UPSTREAM_UPDATED',
  UPSTREAM_ACTIVATED: 'audit.actions.UPSTREAM_ACTIVATED',
  UPSTREAM_DEACTIVATED: 'audit.actions.UPSTREAM_DEACTIVATED',
  UPSTREAM_DELETED: 'audit.actions.UPSTREAM_DELETED',
  WEBHOOK_CREATED: 'audit.actions.WEBHOOK_CREATED',
  WEBHOOK_UPDATED: 'audit.actions.WEBHOOK_UPDATED',
  WEBHOOK_SECRET_ROTATED: 'audit.actions.WEBHOOK_SECRET_ROTATED',
  WEBHOOK_DELETED: 'audit.actions.WEBHOOK_DELETED',
  WEBHOOK_TEST_SENT: 'audit.actions.WEBHOOK_TEST_SENT',
  API_KEY_CREATED: 'audit.actions.API_KEY_CREATED',
  API_KEY_UPDATED: 'audit.actions.API_KEY_UPDATED',
  API_KEY_REVOKED: 'audit.actions.API_KEY_REVOKED',
  API_KEY_ROTATED: 'audit.actions.API_KEY_ROTATED',
  RATE_LIMIT_RULE_CREATED: 'audit.actions.RATE_LIMIT_RULE_CREATED',
  RATE_LIMIT_RULE_DELETED: 'audit.actions.RATE_LIMIT_RULE_DELETED',
} as const satisfies Record<OrgAuditAction, MessageKey>;

const ENTITY_KEYS = {
  Organization: 'audit.entities.Organization',
  Membership: 'audit.entities.Membership',
  OrganizationInvitation: 'audit.entities.OrganizationInvitation',
  Project: 'audit.entities.Project',
  RateLimitPolicy: 'audit.entities.RateLimitPolicy',
  Upstream: 'audit.entities.Upstream',
  ProjectWebhook: 'audit.entities.ProjectWebhook',
  ApiKey: 'audit.entities.ApiKey',
  RateLimitRule: 'audit.entities.RateLimitRule',
} as const satisfies Record<OrgAuditEntityType, MessageKey>;

export type AuditSelectOption = {
  value: string;
  label: string;
};

export function auditActionOptions(t: Translate): AuditSelectOption[] {
  return ORG_AUDIT_ACTIONS.map((action) => ({
    value: action,
    label: t(ACTION_KEYS[action]),
  }));
}

export function auditEntityOptions(t: Translate): AuditSelectOption[] {
  return ORG_AUDIT_ENTITY_TYPES.map((entityType) => ({
    value: entityType,
    label: t(ENTITY_KEYS[entityType]),
  }));
}

export function auditActionLabel(action: string, t: Translate): string {
  if ((ORG_AUDIT_ACTIONS as readonly string[]).includes(action)) {
    return t(ACTION_KEYS[action as OrgAuditAction]);
  }
  return action;
}

export function auditEntityLabel(entityType: string, t: Translate): string {
  if ((ORG_AUDIT_ENTITY_TYPES as readonly string[]).includes(entityType)) {
    return t(ENTITY_KEYS[entityType as OrgAuditEntityType]);
  }
  return entityType;
}
