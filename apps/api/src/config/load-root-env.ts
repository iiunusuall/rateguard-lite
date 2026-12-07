import { existsSync } from 'fs';
import { resolve } from 'path';
import { config as loadDotenv } from 'dotenv';

/**
 * Load the monorepo-root `.env` (preferred) or a local apps/api `.env`.
 * Safe to call multiple times.
 */
export function loadRootEnv(): void {
  const candidates = [
    resolve(__dirname, '../../../../.env'), // from dist/config or src/config → repo root
    resolve(process.cwd(), '../../.env'), // when cwd is apps/api
    resolve(process.cwd(), '.env'), // local fallback
  ];

  for (const path of candidates) {
    if (existsSync(path)) {
      loadDotenv({ path, override: false });
      return;
    }
  }
}
