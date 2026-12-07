FROM node:26-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/
COPY packages/shared/package.json ./packages/shared/

RUN npm ci

COPY packages/shared ./packages/shared
COPY apps/api ./apps/api

WORKDIR /app/apps/api
RUN npx prisma@7 generate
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

# Migrations are opt-in via PRISMA_MIGRATE_ON_START=true.
# Prefer an explicit `prisma migrate deploy` step in production (see docs/database.md).
CMD ["sh", "-c", "if [ \"$PRISMA_MIGRATE_ON_START\" = \"true\" ]; then npx prisma@7 migrate deploy; fi; exec node dist/main.js"]
