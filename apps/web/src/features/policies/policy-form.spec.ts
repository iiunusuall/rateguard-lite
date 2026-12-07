import { describe, expect, it } from 'vitest';
import {
  buildClientPreview,
  defaultPolicyForm,
  formToCreateInput,
  validatePolicyForm,
} from './policy-form';

const msgs = {
  nameRequired: 'name',
  positiveInt: 'int',
  longWindowOrder: 'order',
  burstPair: 'burst',
  quotaPair: 'quota',
  extraMax: 'extra',
};

describe('policy-form validation', () => {
  it('rejects long window shorter than short window', () => {
    const form = defaultPolicyForm();
    form.name = 'Demo';
    form.shortWindowSeconds = '120';
    form.longWindowSeconds = '60';
    const errors = validatePolicyForm(form, msgs);
    expect(errors.longWindowSeconds).toBe('order');
  });

  it('requires burst pair when burst enabled', () => {
    const form = defaultPolicyForm();
    form.name = 'Demo';
    form.enableBurst = true;
    form.burstLimit = '0';
    expect(validatePolicyForm(form, msgs).burstLimit).toBe('burst');
  });

  it('maps advanced fields into create payload', () => {
    const form = defaultPolicyForm();
    form.name = 'Strict';
    form.enableBurst = true;
    form.burstLimit = '15';
    form.burstWindowSeconds = '1';
    form.enableQuota = true;
    form.quotaLimit = '1000';
    form.quotaPeriodSeconds = '86400';
    form.extraWindows = [
      { name: 'hour', limit: '500', windowSeconds: '3600' },
    ];
    const input = formToCreateInput(form);
    expect(input.burstLimit).toBe(15);
    expect(input.quotaLimit).toBe(1000);
    expect(input.extraWindows).toEqual([
      { name: 'hour', limit: 500, windowSeconds: 3600 },
    ]);
    const preview = buildClientPreview(form);
    expect(preview.burst?.limit).toBe(15);
    expect(preview.extras).toHaveLength(1);
  });
});
