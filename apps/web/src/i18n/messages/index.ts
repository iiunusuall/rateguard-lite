import type { Locale } from '../config';
import { en, type Messages } from './en';
import { fa } from './fa';

export const messagesByLocale: Record<Locale, Messages> = {
  en,
  fa,
};

export type { Messages };
export { en, fa };
