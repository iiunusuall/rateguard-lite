import type { RateLimitExtraWindow, RateLimitRuleScope } from '@rateguard/shared';

export type PolicyFormState = {
  name: string;
  description: string;
  shortLimit: string;
  shortWindowSeconds: string;
  longLimit: string;
  longWindowSeconds: string;
  isDefault: boolean;
  enableBurst: boolean;
  burstLimit: string;
  burstWindowSeconds: string;
  enableQuota: boolean;
  quotaLimit: string;
  quotaPeriodSeconds: string;
  extraWindows: Array<{ name: string; limit: string; windowSeconds: string }>;
};

export type RuleFormState = {
  name: string;
  priority: string;
  scope: RateLimitRuleScope;
  matchMethod: string;
  matchPathPrefix: string;
  limit: string;
  windowSeconds: string;
  bindToPolicy: boolean;
};

export const defaultPolicyForm = (): PolicyFormState => ({
  name: '',
  description: '',
  shortLimit: '60',
  shortWindowSeconds: '60',
  longLimit: '10000',
  longWindowSeconds: '86400',
  isDefault: false,
  enableBurst: false,
  burstLimit: '20',
  burstWindowSeconds: '1',
  enableQuota: false,
  quotaLimit: '50000',
  quotaPeriodSeconds: '2592000',
  extraWindows: [],
});

export const defaultRuleForm = (): RuleFormState => ({
  name: '',
  priority: '100',
  scope: 'API_KEY',
  matchMethod: '',
  matchPathPrefix: '',
  limit: '100',
  windowSeconds: '60',
  bindToPolicy: true,
});

export type PolicyFormErrors = Partial<Record<keyof PolicyFormState | 'form', string>>;

export function validatePolicyForm(
  form: PolicyFormState,
  messages: {
    nameRequired: string;
    positiveInt: string;
    longWindowOrder: string;
    burstPair: string;
    quotaPair: string;
    extraMax: string;
  },
): PolicyFormErrors {
  const errors: PolicyFormErrors = {};
  if (form.name.trim().length < 2) {
    errors.name = messages.nameRequired;
  }
  const nums: Array<[keyof PolicyFormState, string]> = [
    ['shortLimit', form.shortLimit],
    ['shortWindowSeconds', form.shortWindowSeconds],
    ['longLimit', form.longLimit],
    ['longWindowSeconds', form.longWindowSeconds],
  ];
  for (const [key, raw] of nums) {
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 1 || !Number.isInteger(n)) {
      errors[key] = messages.positiveInt;
    }
  }
  const shortW = Number(form.shortWindowSeconds);
  const longW = Number(form.longWindowSeconds);
  if (
    Number.isFinite(shortW) &&
    Number.isFinite(longW) &&
    longW < shortW
  ) {
    errors.longWindowSeconds = messages.longWindowOrder;
  }
  if (form.enableBurst) {
    const bl = Number(form.burstLimit);
    const bw = Number(form.burstWindowSeconds);
    if (!Number.isFinite(bl) || bl < 1 || !Number.isFinite(bw) || bw < 1) {
      errors.burstLimit = messages.burstPair;
    }
  }
  if (form.enableQuota) {
    const ql = Number(form.quotaLimit);
    const qp = Number(form.quotaPeriodSeconds);
    if (!Number.isFinite(ql) || ql < 1 || !Number.isFinite(qp) || qp < 60) {
      errors.quotaLimit = messages.quotaPair;
    }
  }
  if (form.extraWindows.length > 8) {
    errors.extraWindows = messages.extraMax as unknown as string;
    errors.form = messages.extraMax;
  }
  for (const extra of form.extraWindows) {
    const lim = Number(extra.limit);
    const win = Number(extra.windowSeconds);
    if (!Number.isFinite(lim) || lim < 1 || !Number.isFinite(win) || win < 1) {
      errors.form = messages.positiveInt;
    }
  }
  return errors;
}

export function formToCreateInput(form: PolicyFormState) {
  const extras: RateLimitExtraWindow[] = form.extraWindows
    .map((w) => ({
      name: w.name.trim() || undefined,
      limit: Number(w.limit),
      windowSeconds: Number(w.windowSeconds),
    }))
    .filter((w) => Number.isFinite(w.limit) && Number.isFinite(w.windowSeconds));

  return {
    name: form.name.trim(),
    description: form.description.trim() || undefined,
    shortLimit: Number(form.shortLimit),
    shortWindowSeconds: Number(form.shortWindowSeconds),
    longLimit: Number(form.longLimit),
    longWindowSeconds: Number(form.longWindowSeconds),
    isDefault: form.isDefault || undefined,
    extraWindows: extras.length ? extras : undefined,
    burstLimit: form.enableBurst ? Number(form.burstLimit) : undefined,
    burstWindowSeconds: form.enableBurst
      ? Number(form.burstWindowSeconds)
      : undefined,
    quotaLimit: form.enableQuota ? Number(form.quotaLimit) : undefined,
    quotaPeriodSeconds: form.enableQuota
      ? Number(form.quotaPeriodSeconds)
      : undefined,
  };
}

export function policyToForm(policy: {
  name: string;
  description?: string | null;
  shortLimit: number;
  shortWindowSeconds: number;
  longLimit: number;
  longWindowSeconds: number;
  isDefault: boolean;
  extraWindows?: RateLimitExtraWindow[] | null;
  burstLimit?: number | null;
  burstWindowSeconds?: number | null;
  quotaLimit?: number | null;
  quotaPeriodSeconds?: number | null;
}): PolicyFormState {
  return {
    name: policy.name,
    description: policy.description ?? '',
    shortLimit: String(policy.shortLimit),
    shortWindowSeconds: String(policy.shortWindowSeconds),
    longLimit: String(policy.longLimit),
    longWindowSeconds: String(policy.longWindowSeconds),
    isDefault: policy.isDefault,
    enableBurst: policy.burstLimit != null && policy.burstWindowSeconds != null,
    burstLimit: String(policy.burstLimit ?? 20),
    burstWindowSeconds: String(policy.burstWindowSeconds ?? 1),
    enableQuota:
      policy.quotaLimit != null && policy.quotaPeriodSeconds != null,
    quotaLimit: String(policy.quotaLimit ?? 50000),
    quotaPeriodSeconds: String(policy.quotaPeriodSeconds ?? 2592000),
    extraWindows: (policy.extraWindows ?? []).map((w) => ({
      name: w.name ?? '',
      limit: String(w.limit),
      windowSeconds: String(w.windowSeconds),
    })),
  };
}

export function buildClientPreview(form: PolicyFormState) {
  const input = formToCreateInput(form);
  const who = ['API_KEY'];
  return {
    name: input.name || '—',
    description: input.description || null,
    enabled: true,
    who,
    short: {
      limit: input.shortLimit,
      windowSeconds: input.shortWindowSeconds,
    },
    long: {
      limit: input.longLimit,
      windowSeconds: input.longWindowSeconds,
    },
    extras: input.extraWindows ?? [],
    burst:
      input.burstLimit != null && input.burstWindowSeconds != null
        ? {
            limit: input.burstLimit,
            windowSeconds: input.burstWindowSeconds,
          }
        : null,
    quota:
      input.quotaLimit != null && input.quotaPeriodSeconds != null
        ? {
            limit: input.quotaLimit,
            windowSeconds: input.quotaPeriodSeconds,
          }
        : null,
  };
}
