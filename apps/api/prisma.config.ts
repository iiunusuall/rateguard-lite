import { existsSync } from 'fs';
import { resolve } from 'path';
import { config as loadDotenv } from 'dotenv';
import { defineConfig, env } from 'prisma/config';

const envCandidates = [
  resolve(__dirname, '../../.env'),
  resolve(process.cwd(), '../../.env'),
  resolve(process.cwd(), '.env'),
];

for (const path of envCandidates) {
  if (existsSync(path)) {
    loadDotenv({ path, override: false });
    break;
  }
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: env('DATABASE_URL'),
  },
});
