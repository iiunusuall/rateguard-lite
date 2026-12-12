'use client';

import { FormEvent, useMemo, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  PolicySimulateResult,
  RateLimitPolicyDto,
  RateLimitRuleDto,
  RateLimitRuleScope,
} from '@rateguard/shared';
import { OrgRouteBreadcrumb } from '@/components/layout/org-route-breadcrumb';
import { getProject } from '@/features/projects/api';
import {
  activatePolicy,
  createPolicy,
  createRateLimitRule,
  deactivatePolicy,
  deletePolicy,
  deleteRateLimitRule,
  listPolicies,
  listRateLimitRules,
  setDefaultPolicy,
  simulatePolicy,
  updatePolicy,
} from '@/features/policies/api';
import {
  buildClientPreview,
  defaultPolicyForm,
  defaultRuleForm,
  formToCreateInput,
  policyToForm,
  validatePolicyForm,
  type PolicyFormState,
  type RuleFormState,
} from '@/features/policies/policy-form';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { PageHeader } from '@/components/ui/page-header';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FieldHelp } from '@/components/help/field-help';
import { Tabs } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useI18n } from '@/i18n/provider';

type StatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE' | 'DEFAULT';
type StudioTab = 'windows' | 'burst' | 'rules' | 'simulate';

export default function ProjectPoliciesPage() {
  const params = useParams<{ orgId: string; projectId: string }>();
  const { orgId, projectId } = params;
  const queryClient = useQueryClient();
  const { t, formatNumber } = useI18n();

  const [form, setForm] = useState<PolicyFormState>(defaultPolicyForm);
  const [ruleForm, setRuleForm] = useState<RuleFormState>(defaultRuleForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [studioTab, setStudioTab] = useState<StudioTab>('windows');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [simMethod, setSimMethod] = useState('GET');
  const [simPath, setSimPath] = useState('/users/123');
  const [simIp, setSimIp] = useState('');
  const [simKeyId, setSimKeyId] = useState('sim-key');
  const [simUserId, setSimUserId] = useState('sim-user');
  const [simulation, setSimulation] = useState<PolicySimulateResult | null>(
    null,
  );
  const [deletePolicyTarget, setDeletePolicyTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [deleteRuleTarget, setDeleteRuleTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [deletePolicyPending, setDeletePolicyPending] = useState(false);
  const [deleteRulePending, setDeleteRulePending] = useState(false);
  const deletePolicyLock = useRef(false);
  const deleteRuleLock = useRef(false);

  const projectQuery = useQuery({
    queryKey: ['project', orgId, projectId],
    queryFn: () => getProject(orgId, projectId),
  });

  const policiesQuery = useQuery({
    queryKey: ['policies', orgId, projectId],
    queryFn: () => listPolicies(orgId, projectId),
  });

  const rulesQuery = useQuery({
    queryKey: ['rate-limit-rules', orgId, projectId],
    queryFn: () => listRateLimitRules(orgId, projectId),
  });

  async function refreshPolicies() {
    await queryClient.invalidateQueries({
      queryKey: ['policies', orgId, projectId],
    });
  }

  async function refreshRules() {
    await queryClient.invalidateQueries({
      queryKey: ['rate-limit-rules', orgId, projectId],
    });
  }

  const validationMessages = {
    nameRequired: t('policies.validationName'),
    positiveInt: t('policies.validationPositive'),
    longWindowOrder: t('policies.validationWindowOrder'),
    burstPair: t('policies.validationBurst'),
    quotaPair: t('policies.validationQuota'),
    extraMax: t('policies.validationExtraMax'),
  };

  const formErrors = validatePolicyForm(form, validationMessages);
  const preview = buildClientPreview(form);

  const filteredPolicies = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (policiesQuery.data ?? []).filter((policy) => {
      if (statusFilter === 'ACTIVE' && policy.status !== 'ACTIVE') return false;
      if (statusFilter === 'INACTIVE' && policy.status !== 'INACTIVE')
        return false;
      if (statusFilter === 'DEFAULT' && !policy.isDefault) return false;
      if (!q) return true;
      const hay = `${policy.name} ${policy.description ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [policiesQuery.data, search, statusFilter]);

  const selectedRules = useMemo(() => {
    const rules = rulesQuery.data ?? [];
    if (!editingId) return rules;
    return rules.filter(
      (rule) => rule.policyId === null || rule.policyId === editingId,
    );
  }, [rulesQuery.data, editingId]);

  const createMutation = useMutation({
    mutationFn: () => createPolicy(orgId, projectId, formToCreateInput(form)),
    onSuccess: async () => {
      setForm(defaultPolicyForm());
      setEditingId(null);
      setError(null);
      setNotice(t('policies.created'));
      await refreshPolicies();
    },
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : t('common.createFailed')),
  });

  const updateMutation = useMutation({
    mutationFn: () => {
      const input = formToCreateInput(form);
      return updatePolicy(orgId, projectId, editingId!, {
        name: input.name,
        description: input.description ?? null,
        shortLimit: input.shortLimit,
        shortWindowSeconds: input.shortWindowSeconds,
        longLimit: input.longLimit,
        longWindowSeconds: input.longWindowSeconds,
        extraWindows: input.extraWindows ?? null,
        burstLimit: form.enableBurst ? input.burstLimit! : null,
        burstWindowSeconds: form.enableBurst
          ? input.burstWindowSeconds!
          : null,
        quotaLimit: form.enableQuota ? input.quotaLimit! : null,
        quotaPeriodSeconds: form.enableQuota
          ? input.quotaPeriodSeconds!
          : null,
      });
    },
    onSuccess: async () => {
      setError(null);
      setNotice(t('policies.saved'));
      await refreshPolicies();
    },
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : t('common.updateFailed')),
  });

  const simulateMutation = useMutation({
    mutationFn: () => {
      const input = formToCreateInput(form);
      return simulatePolicy(orgId, projectId, {
        policyId: editingId ?? undefined,
        policy: {
          name: input.name || 'Draft',
          description: input.description ?? null,
          status: editingId
            ? policiesQuery.data?.find((p) => p.id === editingId)?.status
            : 'ACTIVE',
          shortLimit: input.shortLimit,
          shortWindowSeconds: input.shortWindowSeconds,
          longLimit: input.longLimit,
          longWindowSeconds: input.longWindowSeconds,
          extraWindows: input.extraWindows ?? null,
          burstLimit: form.enableBurst ? input.burstLimit! : null,
          burstWindowSeconds: form.enableBurst
            ? input.burstWindowSeconds!
            : null,
          quotaLimit: form.enableQuota ? input.quotaLimit! : null,
          quotaPeriodSeconds: form.enableQuota
            ? input.quotaPeriodSeconds!
            : null,
        },
        sample: {
          method: simMethod || null,
          path: simPath || null,
          clientIp: simIp || null,
          apiKeyId: simKeyId || null,
          userId: simUserId || null,
        },
      });
    },
    onSuccess: (result) => {
      setSimulation(result);
      setError(null);
    },
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : t('common.failed')),
  });

  const createRuleMutation = useMutation({
    mutationFn: () =>
      createRateLimitRule(orgId, projectId, {
        name: ruleForm.name.trim(),
        priority: Number(ruleForm.priority) || 100,
        scope: ruleForm.scope,
        matchMethod: ruleForm.matchMethod.trim() || undefined,
        matchPathPrefix: ruleForm.matchPathPrefix.trim() || undefined,
        policyId:
          ruleForm.bindToPolicy && editingId ? editingId : undefined,
        limit: Number(ruleForm.limit),
        windowSeconds: Number(ruleForm.windowSeconds),
      }),
    onSuccess: async () => {
      setRuleForm(defaultRuleForm());
      setNotice(t('policies.ruleCreated'));
      setError(null);
      await refreshRules();
    },
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : t('common.createFailed')),
  });

  function patchForm<K extends keyof PolicyFormState>(
    key: K,
    value: PolicyFormState[K],
  ) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function onSave(e: FormEvent) {
    e.preventDefault();
    const errors = validatePolicyForm(form, validationMessages);
    if (Object.keys(errors).length) {
      setError(errors.form || Object.values(errors)[0] || t('common.failed'));
      return;
    }
    if (editingId) {
      updateMutation.mutate();
    } else {
      createMutation.mutate();
    }
  }

  function startEdit(policy: RateLimitPolicyDto) {
    setEditingId(policy.id);
    setForm(policyToForm(policy));
    setNotice(null);
    setSimulation(null);
    setStudioTab('windows');
  }

  function startCreate() {
    setEditingId(null);
    setForm(defaultPolicyForm());
    setSimulation(null);
    setStudioTab('windows');
  }

  const studioTabItems = useMemo(
    () => [
      { id: 'windows', label: t('policies.windowsTitle') },
      { id: 'burst', label: t('policies.advancedTitle') },
      { id: 'rules', label: t('policies.rulesTitle') },
      { id: 'simulate', label: t('policies.runSimulation') },
    ],
    [t],
  );

  async function confirmDeletePolicy() {
    if (!deletePolicyTarget || deletePolicyPending || deletePolicyLock.current) {
      return;
    }
    deletePolicyLock.current = true;
    setDeletePolicyPending(true);
    try {
      await deletePolicy(orgId, projectId, deletePolicyTarget.id);
      if (editingId === deletePolicyTarget.id) startCreate();
      setDeletePolicyTarget(null);
      setError(null);
      await refreshPolicies();
    } catch (err: unknown) {
      setError(
        err instanceof ApiError ? err.message : t('common.deleteFailed'),
      );
    } finally {
      deletePolicyLock.current = false;
      setDeletePolicyPending(false);
    }
  }

  async function confirmDeleteRule() {
    if (!deleteRuleTarget || deleteRulePending || deleteRuleLock.current) {
      return;
    }
    deleteRuleLock.current = true;
    setDeleteRulePending(true);
    try {
      await deleteRateLimitRule(orgId, projectId, deleteRuleTarget.id);
      setDeleteRuleTarget(null);
      setError(null);
      setNotice(t('policies.ruleDeleted'));
      await refreshRules();
    } catch (err: unknown) {
      setError(
        err instanceof ApiError ? err.message : t('common.deleteFailed'),
      );
    } finally {
      deleteRuleLock.current = false;
      setDeleteRulePending(false);
    }
  }

  function scopeLabel(scope: RateLimitRuleScope) {
    switch (scope) {
      case 'API_KEY':
        return t('policies.scopeApiKey');
      case 'USER':
        return t('policies.scopeUser');
      case 'CLIENT_IP':
        return t('policies.scopeClientIp');
      case 'ENDPOINT':
        return t('policies.scopeEndpoint');
      default:
        return scope;
    }
  }

  if (projectQuery.isLoading) {
    return <p className="text-muted">{t('project.loading')}</p>;
  }
  if (projectQuery.isError || !projectQuery.data) {
    return <p className="text-danger">{t('project.unavailable')}</p>;
  }

  return (
    <div className="rg-page space-y-4">
      <PageHeader
        title={t('policies.title')}
        description={t('policies.subtitle', { name: projectQuery.data.name })}
        helpArticleId="feat-policies"
        breadcrumb={
          <OrgRouteBreadcrumb
            orgId={orgId}
            project={{ id: projectId, name: projectQuery.data.name }}
            section={t('policies.title')}
          />
        }
      />

      {error ? <p className="text-sm text-danger">{error}</p> : null}
      {notice ? <p className="text-sm text-primary">{notice}</p> : null}


      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        <aside className="flex w-full shrink-0 flex-col gap-3 lg:w-72 xl:w-80">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">
            {t('policies.detailsTitle')}
          </h2>
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('policies.searchPlaceholder')}
          />
          <select
            className="rounded-md border border-border-strong bg-surface px-3 py-2 text-sm"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as StatusFilter)
            }
            aria-label={t('policies.filterAll')}
          >
            <option value="ALL">{t('policies.filterAll')}</option>
            <option value="ACTIVE">{t('policies.filterActive')}</option>
            <option value="INACTIVE">{t('policies.filterInactive')}</option>
            <option value="DEFAULT">{t('policies.filterDefault')}</option>
          </select>
          <Button type="button" size="sm" variant="secondary" onClick={startCreate}>
            {t('policies.newPolicy')}
          </Button>

          {policiesQuery.isLoading ? (
            <p className="text-sm text-muted">{t('policies.loading')}</p>
          ) : null}
          {policiesQuery.isError ? (
            <p className="text-sm text-danger">{t('policies.loadFailed')}</p>
          ) : null}
          {(filteredPolicies.length ?? 0) === 0 && !policiesQuery.isLoading ? (
            <p className="text-sm text-muted">{t('policies.empty')}</p>
          ) : null}

          <div className="max-h-[min(70vh,36rem)] space-y-2 overflow-y-auto pe-1">
            {filteredPolicies.map((policy) => {
              const selected = editingId === policy.id;
              return (
                <div
                  key={policy.id}
                  className={cn(
                    'rounded-lg border px-3 py-2.5 text-sm transition-colors',
                    selected
                      ? 'border-primary/50 bg-primary-soft/30'
                      : 'border-border bg-surface/80 hover:bg-surface-muted/50',
                  )}
                >
                  <button
                    type="button"
                    className="w-full text-start"
                    onClick={() => startEdit(policy)}
                  >
                    <p className="font-medium text-foreground">{policy.name}</p>
                    <p className="mt-1 flex flex-wrap gap-1">
                      {policy.isDefault ? (
                        <Badge variant="outline">{t('policies.defaultBadge')}</Badge>
                      ) : null}
                      <Badge
                        variant={
                          policy.status === 'ACTIVE' ? 'success' : 'secondary'
                        }
                      >
                        {policy.status === 'INACTIVE'
                          ? t('policies.inactiveBadge')
                          : policy.status}
                      </Badge>
                    </p>
                    <p className="mt-1 text-xs text-muted ltr-isolate">
                      {formatNumber(policy.shortLimit)}/
                      {formatNumber(policy.shortWindowSeconds)}s ·{' '}
                      {formatNumber(policy.longLimit)}/
                      {formatNumber(policy.longWindowSeconds)}s
                    </p>
                  </button>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {policy.status === 'ACTIVE' ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs"
                        disabled={policy.isDefault}
                        onClick={() =>
                          deactivatePolicy(orgId, projectId, policy.id)
                            .then(refreshPolicies)
                            .catch((err: unknown) =>
                              setError(
                                err instanceof ApiError
                                  ? err.message
                                  : t('common.failed'),
                              ),
                            )
                        }
                      >
                        {t('policies.deactivate')}
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs"
                        onClick={() =>
                          activatePolicy(orgId, projectId, policy.id)
                            .then(refreshPolicies)
                            .catch((err: unknown) =>
                              setError(
                                err instanceof ApiError
                                  ? err.message
                                  : t('common.failed'),
                              ),
                            )
                        }
                      >
                        {t('policies.activate')}
                      </Button>
                    )}
                    {!policy.isDefault ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs"
                        disabled={policy.status !== 'ACTIVE'}
                        onClick={() =>
                          setDefaultPolicy(orgId, projectId, policy.id)
                            .then(refreshPolicies)
                            .catch((err: unknown) =>
                              setError(
                                err instanceof ApiError
                                  ? err.message
                                  : t('common.failed'),
                              ),
                            )
                        }
                      >
                        {t('policies.setDefault')}
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs text-danger"
                      disabled={
                        policy.isDefault ||
                        deletePolicyPending ||
                        deleteRulePending
                      }
                      onClick={() => {
                        setError(null);
                        setDeletePolicyTarget({
                          id: policy.id,
                          name: policy.name,
                        });
                      }}
                    >
                      {t('policies.delete')}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        <main className="min-w-0 flex-1 overflow-hidden rounded-xl border border-border bg-surface">
          <div className="border-b border-border px-4 py-3">
            <h2 className="text-sm font-semibold text-foreground">
              {editingId ? t('policies.selectedPolicy') : t('policies.newPolicy')}
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              {t('policies.createDescription')}
            </p>
            <div className="mt-3">
              <Tabs
                items={studioTabItems}
                value={studioTab}
                onValueChange={(value) => setStudioTab(value as StudioTab)}
              />
            </div>
          </div>

          <div className="p-4">
            {(studioTab === 'windows' || studioTab === 'burst') && (
              <form className="grid gap-4" onSubmit={onSave}>
                {studioTab === 'windows' ? (
                  <>
                    <div className="grid gap-4 md:grid-cols-2">
                      <div className="space-y-2 md:col-span-2">
                        <Label htmlFor="policyName">{t('policies.name')}</Label>
                        <Input
                          id="policyName"
                          required
                          value={form.name}
                          onChange={(e) => patchForm('name', e.target.value)}
                        />
                        {formErrors.name ? (
                          <p className="text-xs text-danger">{formErrors.name}</p>
                        ) : null}
                      </div>
                      <div className="space-y-2 md:col-span-2">
                        <Label htmlFor="policyDescription">
                          {t('policies.description')}
                        </Label>
                        <Input
                          id="policyDescription"
                          value={form.description}
                          onChange={(e) =>
                            patchForm('description', e.target.value)
                          }
                        />
                      </div>
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Label htmlFor="shortLimit">
                            {t('policies.shortLimit')}
                          </Label>
                          <FieldHelp articleHref="/learn/features/policies-rules" />
                        </div>
                        <Input
                          id="shortLimit"
                          type="number"
                          min={1}
                          required
                          className="ltr-isolate"
                          value={form.shortLimit}
                          onChange={(e) =>
                            patchForm('shortLimit', e.target.value)
                          }
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="shortWindow">
                          {t('policies.shortWindow')}
                        </Label>
                        <Input
                          id="shortWindow"
                          type="number"
                          min={1}
                          required
                          className="ltr-isolate"
                          value={form.shortWindowSeconds}
                          onChange={(e) =>
                            patchForm('shortWindowSeconds', e.target.value)
                          }
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="longLimit">{t('policies.longLimit')}</Label>
                        <Input
                          id="longLimit"
                          type="number"
                          min={1}
                          required
                          className="ltr-isolate"
                          value={form.longLimit}
                          onChange={(e) =>
                            patchForm('longLimit', e.target.value)
                          }
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="longWindow">
                          {t('policies.longWindow')}
                        </Label>
                        <Input
                          id="longWindow"
                          type="number"
                          min={1}
                          required
                          className="ltr-isolate"
                          value={form.longWindowSeconds}
                          onChange={(e) =>
                            patchForm('longWindowSeconds', e.target.value)
                          }
                        />
                        {formErrors.longWindowSeconds ? (
                          <p className="text-xs text-danger">
                            {formErrors.longWindowSeconds}
                          </p>
                        ) : null}
                      </div>
                      {!editingId ? (
                        <label className="flex items-center gap-2 md:col-span-2 text-sm text-foreground">
                          <input
                            type="checkbox"
                            checked={form.isDefault}
                            onChange={(e) =>
                              patchForm('isDefault', e.target.checked)
                            }
                          />
                          {t('policies.makeDefault')}
                        </label>
                      ) : null}
                    </div>
                    <div className="rounded-lg border border-border bg-surface-muted/40 p-3 text-sm text-foreground">
                      <p className="text-xs font-medium text-muted">
                        {t('policies.previewTitle')}
                      </p>
                      <p className="mt-2">
                        <span className="font-medium">{preview.name || '—'}</span>
                      </p>
                      {preview.description ? <p>{preview.description}</p> : null}
                      <p className="mt-1 ltr-isolate text-xs">
                        {formatNumber(preview.short.limit)} /{' '}
                        {formatNumber(preview.short.windowSeconds)}s ·{' '}
                        {formatNumber(preview.long.limit)} /{' '}
                        {formatNumber(preview.long.windowSeconds)}s
                      </p>
                    </div>
                  </>
                ) : null}

                {studioTab === 'burst' ? (
                  <div className="space-y-3">
                    <div>
                      <p className="font-medium text-foreground">
                        {t('policies.advancedTitle')}
                      </p>
                      <p className="text-xs text-muted">
                        {t('policies.advancedHint')}
                      </p>
                    </div>
                    <label className="flex flex-wrap items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={form.enableBurst}
                        onChange={(e) =>
                          patchForm('enableBurst', e.target.checked)
                        }
                      />
                      {t('policies.enableBurst')}
                      <FieldHelp articleHref="/learn/configure/policies" />
                    </label>
                    {form.enableBurst ? (
                      <div className="grid gap-3 md:grid-cols-2">
                        <Input
                          type="number"
                          min={1}
                          className="ltr-isolate"
                          aria-label={t('policies.burstLimit')}
                          value={form.burstLimit}
                          onChange={(e) =>
                            patchForm('burstLimit', e.target.value)
                          }
                        />
                        <Input
                          type="number"
                          min={1}
                          className="ltr-isolate"
                          aria-label={t('policies.burstWindow')}
                          value={form.burstWindowSeconds}
                          onChange={(e) =>
                            patchForm('burstWindowSeconds', e.target.value)
                          }
                        />
                      </div>
                    ) : null}
                    <label className="flex flex-wrap items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={form.enableQuota}
                        onChange={(e) =>
                          patchForm('enableQuota', e.target.checked)
                        }
                      />
                      {t('policies.enableQuota')}
                      <FieldHelp articleHref="/learn/configure/policies" />
                    </label>
                    {form.enableQuota ? (
                      <div className="grid gap-3 md:grid-cols-2">
                        <Input
                          type="number"
                          min={1}
                          className="ltr-isolate"
                          aria-label={t('policies.quotaLimit')}
                          value={form.quotaLimit}
                          onChange={(e) =>
                            patchForm('quotaLimit', e.target.value)
                          }
                        />
                        <Input
                          type="number"
                          min={60}
                          className="ltr-isolate"
                          aria-label={t('policies.quotaPeriod')}
                          value={form.quotaPeriodSeconds}
                          onChange={(e) =>
                            patchForm('quotaPeriodSeconds', e.target.value)
                          }
                        />
                      </div>
                    ) : null}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium">
                          {t('policies.extraWindows')}
                        </p>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={form.extraWindows.length >= 8}
                          onClick={() =>
                            patchForm('extraWindows', [
                              ...form.extraWindows,
                              {
                                name: '',
                                limit: '100',
                                windowSeconds: '3600',
                              },
                            ])
                          }
                        >
                          {t('policies.addExtraWindow')}
                        </Button>
                      </div>
                      {form.extraWindows.map((extra, index) => (
                        <div
                          key={`extra-${index}`}
                          className="grid gap-2 md:grid-cols-4"
                        >
                          <Input
                            placeholder={t('policies.extraName')}
                            value={extra.name}
                            onChange={(e) => {
                              const next = [...form.extraWindows];
                              next[index] = { ...extra, name: e.target.value };
                              patchForm('extraWindows', next);
                            }}
                          />
                          <Input
                            type="number"
                            min={1}
                            className="ltr-isolate"
                            placeholder={t('policies.extraLimit')}
                            value={extra.limit}
                            onChange={(e) => {
                              const next = [...form.extraWindows];
                              next[index] = { ...extra, limit: e.target.value };
                              patchForm('extraWindows', next);
                            }}
                          />
                          <Input
                            type="number"
                            min={1}
                            className="ltr-isolate"
                            placeholder={t('policies.extraWindow')}
                            value={extra.windowSeconds}
                            onChange={(e) => {
                              const next = [...form.extraWindows];
                              next[index] = {
                                ...extra,
                                windowSeconds: e.target.value,
                              };
                              patchForm('extraWindows', next);
                            }}
                          />
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              patchForm(
                                'extraWindows',
                                form.extraWindows.filter((_, i) => i !== index),
                              )
                            }
                          >
                            {t('policies.removeExtraWindow')}
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div className="flex flex-wrap gap-2 border-t border-border pt-4">
                  <Button
                    type="submit"
                    disabled={
                      createMutation.isPending || updateMutation.isPending
                    }
                  >
                    {editingId
                      ? updateMutation.isPending
                        ? t('policies.saving')
                        : t('policies.save')
                      : createMutation.isPending
                        ? t('policies.creating')
                        : t('policies.create')}
                  </Button>
                  <Button type="button" variant="secondary" onClick={startCreate}>
                    {t('policies.newPolicy')}
                  </Button>
                </div>
              </form>
            )}

            {studioTab === 'rules' ? (
              <div className="space-y-4">
                <p className="text-xs text-muted">{t('policies.rulesHint')}</p>
                <form
                  className="grid gap-3 md:grid-cols-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    createRuleMutation.mutate();
                  }}
                >
                  <Input
                    required
                    value={ruleForm.name}
                    onChange={(e) =>
                      setRuleForm((p) => ({ ...p, name: e.target.value }))
                    }
                    placeholder={t('policies.ruleName')}
                  />
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Label className="text-xs">{t('policies.ruleScope')}</Label>
                      <FieldHelp articleHref="/learn/features/policies-rules" />
                    </div>
                    <select
                      className="w-full rounded-md border border-border-strong bg-surface px-3 py-2 text-sm"
                      value={ruleForm.scope}
                      onChange={(e) =>
                        setRuleForm((p) => ({
                          ...p,
                          scope: e.target.value as RateLimitRuleScope,
                        }))
                      }
                      aria-label={t('policies.ruleScope')}
                    >
                      <option value="API_KEY">{t('policies.scopeApiKey')}</option>
                      <option value="USER">{t('policies.scopeUser')}</option>
                      <option value="CLIENT_IP">
                        {t('policies.scopeClientIp')}
                      </option>
                      <option value="ENDPOINT">
                        {t('policies.scopeEndpoint')}
                      </option>
                    </select>
                  </div>
                  <Input
                    type="number"
                    className="ltr-isolate"
                    value={ruleForm.priority}
                    onChange={(e) =>
                      setRuleForm((p) => ({ ...p, priority: e.target.value }))
                    }
                    placeholder={t('policies.rulePriority')}
                  />
                  <Input
                    className="ltr-isolate"
                    value={ruleForm.matchMethod}
                    onChange={(e) =>
                      setRuleForm((p) => ({ ...p, matchMethod: e.target.value }))
                    }
                    placeholder={t('policies.ruleMethod')}
                  />
                  <Input
                    className="ltr-isolate"
                    value={ruleForm.matchPathPrefix}
                    onChange={(e) =>
                      setRuleForm((p) => ({
                        ...p,
                        matchPathPrefix: e.target.value,
                      }))
                    }
                    placeholder={t('policies.rulePath')}
                    aria-describedby="policy-rule-path-hint"
                  />
                  <p
                    id="policy-rule-path-hint"
                    className="text-xs text-muted md:col-span-2"
                  >
                    {t('policies.rulePathHint')}
                  </p>
                  <Input
                    type="number"
                    min={1}
                    required
                    className="ltr-isolate"
                    value={ruleForm.limit}
                    onChange={(e) =>
                      setRuleForm((p) => ({ ...p, limit: e.target.value }))
                    }
                    placeholder={t('policies.ruleLimit')}
                  />
                  <Input
                    type="number"
                    min={1}
                    required
                    className="ltr-isolate"
                    value={ruleForm.windowSeconds}
                    onChange={(e) =>
                      setRuleForm((p) => ({
                        ...p,
                        windowSeconds: e.target.value,
                      }))
                    }
                    placeholder={t('policies.ruleWindow')}
                  />
                  <label className="flex items-center gap-2 text-sm md:col-span-2">
                    <input
                      type="checkbox"
                      checked={ruleForm.bindToPolicy}
                      onChange={(e) =>
                        setRuleForm((p) => ({
                          ...p,
                          bindToPolicy: e.target.checked,
                        }))
                      }
                      disabled={!editingId}
                    />
                    {t('policies.ruleBindPolicy')}
                  </label>
                  <div className="md:col-span-2">
                    <Button
                      type="submit"
                      disabled={createRuleMutation.isPending}
                    >
                      {createRuleMutation.isPending
                        ? t('policies.addingRule')
                        : t('policies.addRule')}
                    </Button>
                  </div>
                </form>

                {rulesQuery.isLoading ? (
                  <p className="text-muted">{t('policies.rulesLoading')}</p>
                ) : null}
                {rulesQuery.isError ? (
                  <p className="text-danger">{t('policies.rulesLoadFailed')}</p>
                ) : null}
                {(selectedRules.length ?? 0) === 0 && !rulesQuery.isLoading ? (
                  <p className="text-sm text-muted">{t('policies.rulesEmpty')}</p>
                ) : null}
                <div className="space-y-2">
                  {selectedRules.map((rule: RateLimitRuleDto) => (
                    <div
                      key={rule.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm"
                    >
                      <div>
                        <p className="font-medium text-foreground">{rule.name}</p>
                        <p className="text-xs text-muted ltr-isolate">
                          {scopeLabel(rule.scope)} · pri {rule.priority} ·{' '}
                          {formatNumber(rule.limit)}/
                          {formatNumber(rule.windowSeconds)}s
                          {rule.matchMethod ? ` · ${rule.matchMethod}` : ''}
                          {rule.matchPathPrefix
                            ? ` · ${rule.matchPathPrefix}`
                            : ''}
                          {rule.policyId ? ` · policy` : ' · project'}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={deleteRulePending || deletePolicyPending}
                        onClick={() => {
                          setError(null);
                          setDeleteRuleTarget({ id: rule.id, name: rule.name });
                        }}
                      >
                        {t('policies.deleteRule')}
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {studioTab === 'simulate' ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs text-muted">{t('policies.testHint')}</p>
                  <FieldHelp articleHref="/learn/features/policies-rules" />
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <Input
                    className="ltr-isolate"
                    value={simMethod}
                    onChange={(e) => setSimMethod(e.target.value)}
                    aria-label={t('policies.testMethod')}
                    placeholder={t('policies.testMethod')}
                  />
                  <div className="space-y-1.5">
                    <Input
                      className="ltr-isolate"
                      value={simPath}
                      onChange={(e) => setSimPath(e.target.value)}
                      aria-label={t('policies.testPath')}
                      placeholder="/users/123"
                    />
                    <p className="text-xs text-muted">
                      {t('policies.testPathHint')}
                    </p>
                  </div>
                  <Input
                    className="ltr-isolate"
                    value={simIp}
                    onChange={(e) => setSimIp(e.target.value)}
                    aria-label={t('policies.testClientIp')}
                    placeholder={t('policies.testClientIp')}
                  />
                  <Input
                    className="ltr-isolate"
                    value={simKeyId}
                    onChange={(e) => setSimKeyId(e.target.value)}
                    aria-label={t('policies.testApiKeyId')}
                    placeholder={t('policies.testApiKeyId')}
                  />
                  <Input
                    className="ltr-isolate md:col-span-2"
                    value={simUserId}
                    onChange={(e) => setSimUserId(e.target.value)}
                    aria-label={t('policies.testUserId')}
                    placeholder={t('policies.testUserId')}
                  />
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={simulateMutation.isPending}
                  onClick={() => simulateMutation.mutate()}
                >
                  {simulateMutation.isPending
                    ? t('policies.simulating')
                    : t('policies.runSimulation')}
                </Button>
                {simulation ? (
                  <div className="space-y-2 rounded-lg border border-warning/40 bg-warning-soft p-3 text-sm text-foreground">
                    <p className="font-medium text-warning">
                      {t('policies.simulationBadge')}
                    </p>
                    <p className="ltr-isolate">
                      redisTouched={String(simulation.redisTouched)} ·
                      persisted={String(simulation.persisted)}
                    </p>
                    <p>
                      {simulation.policyEnabled
                        ? t('policies.previewEnabled')
                        : t('policies.previewDisabled')}
                    </p>
                    <p className="font-medium">{t('policies.windowsTitle')}</p>
                    <ul className="list-disc ps-5 ltr-isolate">
                      {simulation.windows.map((w) => (
                        <li key={w.id}>
                          {w.id}: {w.limit}/{w.windowSeconds}s ({w.source})
                        </li>
                      ))}
                    </ul>
                    <p className="font-medium">{t('policies.matchedRules')}</p>
                    <ul className="list-disc ps-5">
                      {simulation.matchedRules.length === 0 ? (
                        <li>{t('policies.previewNone')}</li>
                      ) : (
                        simulation.matchedRules.map((r) => (
                          <li key={r.id} className="ltr-isolate">
                            {r.name} · {r.scope} · {r.limit}/{r.windowSeconds}s
                          </li>
                        ))
                      )}
                    </ul>
                    <p className="font-medium">{t('policies.skippedRules')}</p>
                    <ul className="list-disc ps-5">
                      {simulation.skippedRules.length === 0 ? (
                        <li>{t('policies.previewNone')}</li>
                      ) : (
                        simulation.skippedRules.map((r) => (
                          <li key={r.id} className="ltr-isolate">
                            {r.name}: {r.reason}
                          </li>
                        ))
                      )}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </main>
      </div>
      <Dialog
        open={deletePolicyTarget !== null}
        onOpenChange={(open) => {
          if (!open && deletePolicyPending) return;
          if (!open) setDeletePolicyTarget(null);
        }}
        title={t('policies.confirmDeleteTitle')}
        description={
          deletePolicyTarget
            ? t('policies.confirmDelete', { name: deletePolicyTarget.name })
            : undefined
        }
        closeLabel={t('common.close')}
        backdropLabel={t('common.closeDialog')}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={deletePolicyPending}
              onClick={() => {
                if (deletePolicyPending) return;
                setDeletePolicyTarget(null);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={deletePolicyPending || !deletePolicyTarget}
              onClick={() => void confirmDeletePolicy()}
            >
              {deletePolicyPending
                ? t('policies.deleting')
                : t('common.confirm')}
            </Button>
          </>
        }
      >
        {error && deletePolicyTarget ? (
          <p className="text-sm text-danger">{error}</p>
        ) : null}
      </Dialog>

      <Dialog
        open={deleteRuleTarget !== null}
        onOpenChange={(open) => {
          if (!open && deleteRulePending) return;
          if (!open) setDeleteRuleTarget(null);
        }}
        title={t('policies.confirmDeleteRuleTitle')}
        description={
          deleteRuleTarget
            ? t('policies.confirmDeleteRule', { name: deleteRuleTarget.name })
            : undefined
        }
        closeLabel={t('common.close')}
        backdropLabel={t('common.closeDialog')}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={deleteRulePending}
              onClick={() => {
                if (deleteRulePending) return;
                setDeleteRuleTarget(null);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={deleteRulePending || !deleteRuleTarget}
              onClick={() => void confirmDeleteRule()}
            >
              {deleteRulePending
                ? t('policies.deletingRule')
                : t('common.confirm')}
            </Button>
          </>
        }
      >
        {error && deleteRuleTarget ? (
          <p className="text-sm text-danger">{error}</p>
        ) : null}
      </Dialog>
    </div>
  );
}
