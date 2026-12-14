import {
  Controller,
  Get,
  Header,
  Param,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiProduces, ApiQuery, ApiTags } from '@nestjs/swagger';
import { OrgRole } from '@prisma/client';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OrgRolesGuard } from '../../common/guards/org-roles.guard';
import { RequireRoles } from '../../common/decorators/require-roles.decorator';
import { AnalyticsService } from './analytics.service';

@ApiTags('analytics')
@Controller('v1/organizations/:orgId/projects/:projectId/analytics')
@UseGuards(JwtAuthGuard, OrgRolesGuard)
@RequireRoles(OrgRole.OWNER, OrgRole.ADMIN)
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Get('export')
  @ApiOperation({
    summary: 'Export gateway request analytics as CSV or JSON',
    description:
      'Returns up to 5000 sanitized event rows for the selected range. Never includes raw API keys, tokens, bodies, or credentials.',
  })
  @ApiProduces('text/csv', 'application/json')
  @Header('Cache-Control', 'no-store')
  async export(
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Query('format') format: string | undefined,
    @Query('range') range: string | undefined,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const parsed = this.analyticsService.parseRange({ range, from, to });
    const exportFormat = this.analyticsService.parseExportFormat(format);
    const result = await this.analyticsService.exportEvents(
      orgId,
      projectId,
      parsed,
      exportFormat,
    );

    res.setHeader('Content-Type', result.contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${result.filename}"`,
    );
    res.setHeader('X-Export-Total-Matching', String(result.totalMatching));
    res.setHeader('X-Export-Returned', String(result.returned));
    res.setHeader('X-Export-Truncated', result.truncated ? 'true' : 'false');
    res.setHeader('X-Export-Max-Rows', String(result.maxRows));

    if (result.format === 'csv') {
      return result.body;
    }
    return result.body;
  }

  @Get('overview')
  overview(
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Query('range') range?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const parsed = this.analyticsService.parseRange({ range, from, to });
    return this.analyticsService.overview(orgId, projectId, parsed);
  }

  @Get('timeseries')
  timeseries(
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Query('range') range?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const parsed = this.analyticsService.parseRange({ range, from, to });
    return this.analyticsService.timeseries(orgId, projectId, parsed);
  }

  @Get('status-codes')
  statusCodes(
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Query('range') range?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const parsed = this.analyticsService.parseRange({ range, from, to });
    return this.analyticsService.statusDistribution(orgId, projectId, parsed);
  }

  @Get('errors')
  errors(
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Query('range') range?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const parsed = this.analyticsService.parseRange({ range, from, to });
    return this.analyticsService.errorBreakdown(orgId, projectId, parsed);
  }

  @Get('top-keys')
  topKeys(
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Query('range') range?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('limit') limit?: string,
  ) {
    const parsed = this.analyticsService.parseRange({ range, from, to });
    return this.analyticsService.topApiKeys(
      orgId,
      projectId,
      parsed,
      limit ? Number(limit) : 10,
    );
  }

  @Get('top-upstreams')
  topUpstreams(
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Query('range') range?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('limit') limit?: string,
  ) {
    const parsed = this.analyticsService.parseRange({ range, from, to });
    return this.analyticsService.topUpstreams(
      orgId,
      projectId,
      parsed,
      limit ? Number(limit) : 10,
    );
  }

  @Get('utilization')
  utilization(
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Query('range') range?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const parsed = this.analyticsService.parseRange({ range, from, to });
    return this.analyticsService.utilization(orgId, projectId, parsed);
  }

  @Get('activity')
  activity(
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Query('range') range?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('status') status?: string,
  ) {
    const parsed = this.analyticsService.parseRange({ range, from, to });
    return this.analyticsService.recentActivity(
      orgId,
      projectId,
      parsed,
      page ? Number(page) : 1,
      pageSize ? Number(pageSize) : 20,
      status,
    );
  }

  @Get('latency')
  @ApiOperation({
    summary: 'Latency summary with percentiles',
    description:
      'Returns average, p50, p95, p99, min, and max latency in milliseconds from GatewayRequestEvent rows with non-null latencyMs.',
  })
  latency(
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Query('range') range?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const parsed = this.analyticsService.parseRange({ range, from, to });
    return this.analyticsService.latency(orgId, projectId, parsed);
  }

  @Get('latency-trend')
  @ApiOperation({
    summary: 'Time-bucketed latency trend',
    description:
      'Returns per-bucket average and percentile latency statistics for the selected range.',
  })
  latencyTrend(
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Query('range') range?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const parsed = this.analyticsService.parseRange({ range, from, to });
    return this.analyticsService.latencyTrend(orgId, projectId, parsed);
  }

  @Get('endpoints')
  @ApiQuery({
    name: 'sortBy',
    required: false,
    enum: ['requests', 'failures', 'p95'],
    description: 'Rank all endpoint groups before pagination (default: requests).',
  })
  @ApiOperation({
    summary: 'Aggregated endpoint analytics',
    description:
      'Server-side GROUP BY method+path with request totals, success/failure/rate-limited counts, average latency, and p95 latency.',
  })
  endpoints(
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Query('range') range?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('sortBy') sortBy?: string,
  ) {
    const parsed = this.analyticsService.parseRange({ range, from, to });
    return this.analyticsService.endpoints(
      orgId,
      projectId,
      parsed,
      page ? Number(page) : 1,
      pageSize ? Number(pageSize) : 20,
      sortBy,
    );
  }
}
