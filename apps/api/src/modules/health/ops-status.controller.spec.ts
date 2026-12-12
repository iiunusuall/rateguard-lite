import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuthService } from '../auth/auth.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { JwtStrategy } from '../auth/jwt.strategy';
import { UsersService } from '../users/users.service';
import { OpsStatusController } from './ops-status.controller';
import { OpsStatusService } from './ops-status.service';

const sample = {
  status: 'ok' as const,
  checks: {
    postgres: { status: 'up' as const, latencyMs: 2 },
    redis: { status: 'up' as const, latencyMs: 1 },
  },
  migrations: {
    state: 'upToDate' as const,
    pendingCount: 0,
    failedCount: 0,
    rolledBackCount: 0,
    checksumMismatchCount: 0,
    missingLocalCount: 0,
  },
  encryptionKeyConfigured: false,
  timestamp: '2026-12-12T00:00:00.000Z',
};

describe('ops status access', () => {
  let anonymousApp: INestApplication;
  let signedInApp: INestApplication;
  const read = jest.fn().mockResolvedValue(sample);

  beforeAll(async () => {
    const anonymous = await Test.createTestingModule({
      imports: [PassportModule.register({ defaultStrategy: 'jwt' })],
      controllers: [OpsStatusController],
      providers: [
        { provide: OpsStatusService, useValue: { read } },
        {
          provide: ConfigService,
          useValue: { getOrThrow: () => 'test-only-jwt-secret' },
        },
        { provide: UsersService, useValue: {} },
        { provide: AuthService, useValue: {} },
        JwtStrategy,
      ],
    }).compile();
    anonymousApp = anonymous.createNestApplication();
    await anonymousApp.init();

    const signedIn = await Test.createTestingModule({
      controllers: [OpsStatusController],
      providers: [{ provide: OpsStatusService, useValue: { read } }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();
    signedInApp = signedIn.createNestApplication();
    await signedInApp.init();
  });

  afterAll(async () => {
    await anonymousApp.close();
    await signedInApp.close();
  });

  it('rejects an anonymous caller', async () => {
    await request(anonymousApp.getHttpServer()).get('/v1/ops/status').expect(401);
    expect(read).not.toHaveBeenCalled();
  });

  it('returns status for an authenticated caller without secrets', async () => {
    const response = await request(signedInApp.getHttpServer())
      .get('/v1/ops/status')
      .expect(200);
    expect(response.body).toEqual(sample);
    expect(JSON.stringify(response.body)).not.toMatch(/postgres(?:ql)?:\/\//i);
    expect(response.body).not.toHaveProperty('encryptionKey');
  });
});
