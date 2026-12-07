import type { Messages } from './messages';

type Primitive = string | number | boolean | null | undefined;

type Join<K, P> = K extends string | number
  ? P extends string | number
    ? `${K}.${P}`
    : never
  : never;

type Leaves<T> = T extends Primitive
  ? never
  : {
      [K in keyof T & string]: T[K] extends Primitive
        ? K
        : Join<K, Leaves<T[K]>>;
    }[keyof T & string];

export type MessageKey = Leaves<Messages>;

export function getMessage(
  dictionary: Messages,
  key: MessageKey,
): string {
  const parts = key.split('.');
  let current: unknown = dictionary;
  for (const part of parts) {
    if (current == null || typeof current !== 'object') {
      return key;
    }
    current = (current as Record<string, unknown>)[part];
  }
  return typeof current === 'string' ? current : key;
}

export function interpolate(
  template: string,
  vars?: Record<string, string | number>,
): string {
  if (!vars) return template;
  return Object.entries(vars).reduce(
    (acc, [name, value]) =>
      acc.replaceAll(`{${name}}`, String(value)),
    template,
  );
}
