import { loadRootEnv } from './config/load-root-env';
loadRootEnv();

import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { json, raw, text, urlencoded } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/http-exception.filter';
import {
  assertSafeCorsConfiguration,
  assertSafeGatewayLoopbackConfiguration,
  assertSafeTrustProxyConfiguration,
  resolveCorsOriginOption,
  resolveExpressTrustProxySetting,
} from './config/production-guards';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  const config = app.get(ConfigService);
  const nodeEnv = config.get<string>('nodeEnv') ?? 'development';
  const corsOrigin =
    config.get<string>('corsOrigin') ?? 'http://localhost:3001';
  const maxBodyBytes =
    config.get<number>('gateway.maxBodyBytes') ?? 1024 * 1024;

  // Defense in depth (also enforced in validateEnv at ConfigModule load).
  assertSafeCorsConfiguration(nodeEnv, corsOrigin);
  assertSafeGatewayLoopbackConfiguration(
    nodeEnv,
    process.env.GATEWAY_ALLOW_LOOPBACK,
  );

  // Reverse-proxy trust for req.ip (CLIENT_IP rules). Requires TRUSTED_PROXIES
  // allowlist — never a bare hop count. Canonicalize IPv4-mapped IPv6 so
  // Express/proxy-addr sees the same semantics validation approved (H1).
  const trustProxy = config.get<boolean>('trustProxy') === true;
  const trustedProxies = config.get<string[]>('trustedProxies') ?? [];
  const canonicalTrustedProxies = assertSafeTrustProxyConfiguration(
    nodeEnv,
    trustProxy ? 'true' : 'false',
    trustedProxies.join(','),
  );
  const expressTrust = resolveExpressTrustProxySetting(
    trustProxy,
    canonicalTrustedProxies,
  );
  if (expressTrust !== false) {
    const expressApp = app.getHttpAdapter().getInstance() as {
      set?: (setting: string, value: unknown) => void;
    };
    expressApp.set?.('trust proxy', expressTrust);
  }

  app.use(helmet());
  app.use(cookieParser());
  app.use(json({ limit: maxBodyBytes }));
  app.use(urlencoded({ extended: true, limit: maxBodyBytes }));
  app.use(text({ limit: maxBodyBytes }));
  app.use(
    raw({
      type: ['application/octet-stream', 'application/*+octet-stream'],
      limit: maxBodyBytes,
    }),
  );

  // Never use origin:true / * with credentials. Explicit allowlist only.
  app.enableCors({
    origin: resolveCorsOriginOption(corsOrigin, nodeEnv),
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  app.useGlobalFilters(new AllExceptionsFilter());

  if (nodeEnv !== 'production') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('RateGuard Lite API')
      .setDescription(
        [
          'RateGuard Lite — auth, orgs, projects, API keys, rate-limit policies, and API gateway.',
          '',
          '## Gateway',
          'Clients call ` /v1/gateway/{upstreamSlug}/... ` with header `X-API-Key`.',
          'RateGuard validates the key, enforces the key/project policy via Redis, then proxies to the project upstream.',
          'Configure upstreams under ` /v1/organizations/{orgId}/projects/{projectId}/upstreams `.',
        ].join('\n'),
      )
      .setVersion('0.3.0')
      .addCookieAuth('rg_session')
      .addBearerAuth()
      .addApiKey({ type: 'apiKey', name: 'X-API-Key', in: 'header' }, 'api-key')
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document);
  }

  const port = config.get<number>('port') ?? 3000;
  await app.listen(port);
}

void bootstrap();
