import { Controller, Get, Header, ServiceUnavailableException } from '@nestjs/common';
import { RATEGUARD_SERVICE_NAME } from '@rateguard/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';

@Controller('v1/health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  @Get()
  async check() {
    const [postgres, redis] = await Promise.all([
      this.prisma.isHealthy(),
      this.redis.isHealthy(),
    ]);

    const status = postgres && redis ? 'ok' : 'degraded';

    return {
      status,
      service: RATEGUARD_SERVICE_NAME,
      checks: {
        postgres: postgres ? 'up' : 'down',
        redis: redis ? 'up' : 'down',
      },
      timestamp: new Date().toISOString(),
    };
  }

  @Get('ready')
  @Header('Cache-Control', 'no-store')
  async ready() {
    const health = await this.check();
    if (health.status !== 'ok') {
      throw new ServiceUnavailableException('Required dependencies are not ready');
    }
    return { status: 'ready' };
  }
}
