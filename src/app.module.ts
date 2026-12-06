import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import configuration from './config/configuration';
import { validateEnv } from './config/env.validation';
import { PrismaModule } from './prisma/prisma.module';
import { RedisModule } from './redis/redis.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { ApiKeysModule } from './modules/api-keys/api-keys.module';
import { RateLimitModule } from './modules/rate-limit/rate-limit.module';
import { UsageModule } from './modules/usage/usage.module';
import { ProtectedModule } from './modules/protected/protected.module';
import { HealthModule } from './modules/health/health.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      validate: validateEnv,
    }),
    PrismaModule,
    RedisModule,
    UsersModule,
    AuthModule,
    ApiKeysModule,
    RateLimitModule,
    UsageModule,
    ProtectedModule,
    HealthModule,
  ],
})
export class AppModule {}
