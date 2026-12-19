FROM node:26-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/
COPY packages/shared/package.json ./packages/shared/

RUN npm ci

COPY packages/shared ./packages/shared
COPY apps/api ./apps/api

WORKDIR /app/apps/api
# prisma.config.ts requires DATABASE_URL even for generate; the value is unused.
RUN DATABASE_URL="postgresql://prisma:prisma@127.0.0.1:5432/prisma?schema=public" npx prisma generate
RUN npm run build -w @rateguard/shared
RUN npm run build -w @rateguard/api

FROM node:26-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production

COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/
COPY packages/shared/package.json ./packages/shared/

RUN npm ci --omit=dev

COPY --from=builder /app/packages/shared ./packages/shared
COPY --from=builder /app/apps/api/prisma ./apps/api/prisma
COPY --from=builder /app/apps/api/prisma.config.ts ./apps/api/prisma.config.ts
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma

WORKDIR /app/apps/api

EXPOSE 3000

# Prisma CLI is installed in the production image. Do not download it with npx at startup.
# Migrations are opt-in via PRISMA_MIGRATE_ON_START=true.
# Prefer an explicit `prisma migrate deploy` step in production (see docs/database.md).
CMD ["sh", "-c", "if [ \"$PRISMA_MIGRATE_ON_START\" = \"true\" ]; then npx --no-install prisma migrate deploy; fi; exec node dist/main.js"]
