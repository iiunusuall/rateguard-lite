import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { existsSync } from 'fs';
import { resolve } from 'path';
import configuration from './config/configuration';
import { validateEnv } from './config/env.validation';
import { loadRootEnv } from './config/load-root-env';
import { PrismaModule } from './prisma/prisma.module';
import { RedisModule } from './redis/redis.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { ApiKeysModule } from './modules/api-keys/api-keys.module';
import { RateLimitModule } from './modules/rate-limit/rate-limit.module';
import { UsageModule } from './modules/usage/usage.module';
import { ProtectedModule } from './modules/protected/protected.module';
import { HealthModule } from './modules/health/health.module';
import { OrganizationsModule } from './modules/organizations/organizations.module';
import { ProjectsModule } from './modules/projects/projects.module';
import { PoliciesModule } from './modules/policies/policies.module';
import { UpstreamsModule } from './modules/upstreams/upstreams.module';
import { GatewayModule } from './modules/gateway/gateway.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { AuditModule } from './modules/audit/audit.module';
import { MailModule } from './modules/mail/mail.module';
import { WebhooksModule } from './modules/webhooks/webhooks.module';

loadRootEnv();

function resolveEnvFilePath(): string[] {
  const candidates = [
    resolve(__dirname, '../../../.env'),
    resolve(process.cwd(), '../../.env'),
    resolve(process.cwd(), '.env'),
  ];
  return candidates.filter((path) => existsSync(path));
}

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: resolveEnvFilePath(),
      load: [configuration],
      validate: validateEnv,
    }),
    PrismaModule,
    RedisModule,
    MailModule,
    AuditModule,
    UsersModule,
    AuthModule,
    OrganizationsModule,
    ProjectsModule,
    PoliciesModule,
    UpstreamsModule,
    ApiKeysModule,
    RateLimitModule,
    GatewayModule,
    AnalyticsModule,
    WebhooksModule,
    UsageModule,
    ProtectedModule,
    HealthModule,
  ],
})
export class AppModule {}
