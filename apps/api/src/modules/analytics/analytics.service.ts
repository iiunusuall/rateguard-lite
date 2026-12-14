import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { GatewayEventCategory, Prisma } from '@prisma/client';
import type { AnalyticsEndpointAggregate, AnalyticsEndpointSort, AnalyticsEndpointsPage } from '@rateguard/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { isAnalyticsSchemaReady } from './analytics-schema';
import {
  ANALYTICS_EXPORT_MAX_ROWS,
  buildAnalyticsCsv,
  toAnalyticsExportRow,
  type AnalyticsExportRow,
} from './analytics-export.util';

export type AnalyticsRange = {
  from: Date;
  to: Date;
};

export type AnalyticsExportFormat = 'csv' | 'json';

const endpointOrder = {
  requests: Prisma.sql`total DESC, method ASC, path ASC`,
  failures: Prisma.sql`failed DESC, total DESC, method ASC, path ASC`,
  p95: Prisma.sql`p95_ms DESC NULLS LAST, total DESC, method ASC, path ASC`,
} satisfies Record<AnalyticsEndpointSort, Prisma.Sql>;

type EndpointAggregateRow = {
  method: string;
  path: string;
  total: number;
  successful: number;
  failed: number;
  rate_limited: number;
  avg_ms: number | null;
  p95_ms: number | null;
};

function toEndpointAggregate(row: EndpointAggregateRow): AnalyticsEndpointAggregate {
  return {
    method: row.method,
    path: row.path,
    total: row.total,
    successful: row.successful,
    failed: row.failed,
    rateLimited: row.rate_limited,
    averageLatencyMs: roundLatencyMs(row.avg_ms),
    p95LatencyMs: roundLatencyMs(row.p95_ms),
  };
}

@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async overview(orgId: string, projectId: string, range: AnalyticsRange) {
    await this.assertReadyAndProject(orgId, projectId);
    const where = this.baseWhere(projectId, range);

    const [
      total,
      success,
      rateLimited,
      upstreamErrors,
      authErrors,
      gatewayErrors,
      latency,
    ] = await Promise.all([
      this.prisma.gatewayRequestEvent.count({ where }),
      this.prisma.gatewayRequestEvent.count({
        where: { ...where, category: GatewayEventCategory.SUCCESS },
      }),
      this.prisma.gatewayRequestEvent.count({
        where: { ...where, category: GatewayEventCategory.RATE_LIMITED },
      }),
      this.prisma.gatewayRequestEvent.count({
        where: { ...where, category: GatewayEventCategory.UPSTREAM_ERROR },
      }),
      this.prisma.gatewayRequestEvent.count({
        where: { ...where, category: GatewayEventCategory.CLIENT_AUTH },
      }),
      this.prisma.gatewayRequestEvent.count({
        where: { ...where, category: GatewayEventCategory.GATEWAY_ERROR },
      }),
      this.prisma.gatewayRequestEvent.aggregate({
        where: { ...where, latencyMs: { not: null } },
        _avg: { latencyMs: true },
      }),
    ]);

    const failed = total - success;
    return {
      range: { from: range.from.toISOString(), to: range.to.toISOString() },
      totals: {
        requests: total,
        successful: success,
        failed: Math.max(failed, 0),
        rateLimited,
        upstreamErrors,
        clientAuthErrors: authErrors,
        gatewayErrors,
        averageLatencyMs: latency._avg.latencyMs
          ? Math.round(latency._avg.latencyMs)
          : null,
      },
    };
  }

  async timeseries(orgId: string, projectId: string, range: AnalyticsRange) {
    await this.assertReadyAndProject(orgId, projectId);
    const bucketHours = this.bucketHours(range);
    const rows = await this.prisma.$queryRaw<
      Array<{
        bucket: Date;
        total: bigint;
        successful: bigint;
        failed: bigint;
        rate_limited: bigint;
      }>
    >`
      SELECT
        to_timestamp(floor(extract(epoch from "createdAt") / ${bucketHours * 3600}) * ${bucketHours * 3600}) AS bucket,
        COUNT(*)::bigint AS total,
        COUNT(*) FILTER (WHERE category = 'SUCCESS')::bigint AS successful,
        COUNT(*) FILTER (WHERE category <> 'SUCCESS')::bigint AS failed,
        COUNT(*) FILTER (WHERE category = 'RATE_LIMITED')::bigint AS rate_limited
      FROM "GatewayRequestEvent"
      WHERE "projectId" = ${projectId}
        AND "createdAt" >= ${range.from}
        AND "createdAt" <= ${range.to}
      GROUP BY 1
      ORDER BY 1 ASC
    `;

    return {
      range: { from: range.from.toISOString(), to: range.to.toISOString() },
      bucketHours,
      points: rows.map((row) => ({
        timestamp: new Date(row.bucket).toISOString(),
        total: Number(row.total),
        successful: Number(row.successful),
        failed: Number(row.failed),
        rateLimited: Number(row.rate_limited),
      })),
    };
  }

  async statusDistribution(
    orgId: string,
    projectId: string,
    range: AnalyticsRange,
  ) {
    await this.assertReadyAndProject(orgId, projectId);
    const grouped = await this.prisma.gatewayRequestEvent.groupBy({
      by: ['statusCode'],
      where: this.baseWhere(projectId, range),
      _count: { _all: true },
      orderBy: { statusCode: 'asc' },
    });
    return {
      items: grouped.map((item) => ({
        statusCode: item.statusCode,
        count: item._count._all,
      })),
    };
  }

  async errorBreakdown(
    orgId: string,
    projectId: string,
    range: AnalyticsRange,
  ) {
    await this.assertReadyAndProject(orgId, projectId);
    const grouped = await this.prisma.gatewayRequestEvent.groupBy({
      by: ['category'],
      where: {
        ...this.baseWhere(projectId, range),
        category: { not: GatewayEventCategory.SUCCESS },
      },
      _count: { _all: true },
    });
    return {
      items: grouped.map((item) => ({
        category: item.category,
        count: item._count._all,
      })),
    };
  }

  async topApiKeys(
    orgId: string,
    projectId: string,
    range: AnalyticsRange,
    limit = 10,
  ) {
    await this.assertReadyAndProject(orgId, projectId);
    const grouped = await this.prisma.gatewayRequestEvent.groupBy({
      by: ['apiKeyId'],
      where: {
        ...this.baseWhere(projectId, range),
        apiKeyId: { not: null },
      },
      _count: { _all: true },
      orderBy: { _count: { apiKeyId: 'desc' } },
      take: Math.min(Math.max(limit, 1), 50),
    });
    const ids = grouped
      .map((g) => g.apiKeyId)
      .filter((id): id is string => Boolean(id));
    const keys = await this.prisma.apiKey.findMany({
      where: { id: { in: ids }, projectId },
      select: { id: true, name: true, keyPrefix: true, status: true },
    });
    const byId = new Map(keys.map((k) => [k.id, k]));
    return {
      items: grouped.map((g) => {
        const key = g.apiKeyId ? byId.get(g.apiKeyId) : undefined;
        return {
          apiKeyId: g.apiKeyId,
          name: key?.name ?? 'Unknown key',
          keyPrefix: key?.keyPrefix ?? null,
          status: key?.status ?? null,
          requests: g._count._all,
        };
      }),
    };
  }

  async topUpstreams(
    orgId: string,
    projectId: string,
    range: AnalyticsRange,
    limit = 10,
  ) {
    await this.assertReadyAndProject(orgId, projectId);
    const take = Number.isFinite(limit)
      ? Math.min(Math.max(Math.trunc(limit), 1), 50)
      : 10;
    const rows = await this.prisma.$queryRaw<
      Array<{
        upstreamId: string | null;
        name: string | null;
        slug: string | null;
        status: 'ACTIVE' | 'INACTIVE' | null;
        requests: bigint;
        upstreamErrors: bigint;
        p95LatencyMs: number | null;
      }>
    >(Prisma.sql`
      WITH ranked AS (
        SELECT
          "upstreamId",
          CASE WHEN "upstreamId" IS NULL THEN "upstreamSlug" END AS historical_slug,
          COUNT(*) AS requests,
          COUNT(*) FILTER (WHERE category = 'UPSTREAM_ERROR') AS "upstreamErrors",
          percentile_cont(0.95) WITHIN GROUP (ORDER BY "latencyMs")
            FILTER (WHERE category IN ('SUCCESS', 'UPSTREAM_ERROR')) AS "p95LatencyMs"
        FROM "GatewayRequestEvent"
        WHERE "projectId" = ${projectId}
          AND "createdAt" >= ${range.from}
          AND "createdAt" <= ${range.to}
        GROUP BY 1, 2
        ORDER BY requests DESC, "upstreamId" ASC NULLS LAST, historical_slug ASC NULLS LAST
        LIMIT ${take}
      )
      SELECT
        ranked."upstreamId",
        upstream.name,
        COALESCE(upstream.slug, ranked.historical_slug, last_seen."upstreamSlug") AS slug,
        upstream.status::text AS status,
        ranked.requests,
        ranked."upstreamErrors",
        ranked."p95LatencyMs"
      FROM ranked
      LEFT JOIN "Upstream" upstream
        ON upstream.id = ranked."upstreamId" AND upstream."projectId" = ${projectId}
      LEFT JOIN LATERAL (
        SELECT event."upstreamSlug"
        FROM "GatewayRequestEvent" event
        WHERE upstream.id IS NULL
          AND event."upstreamId" = ranked."upstreamId"
          AND event."projectId" = ${projectId}
          AND event."createdAt" >= ${range.from}
          AND event."createdAt" <= ${range.to}
          AND event."upstreamSlug" IS NOT NULL
        ORDER BY event."createdAt" DESC, event.id DESC
        LIMIT 1
      ) last_seen ON true
      ORDER BY ranked.requests DESC, ranked."upstreamId" ASC NULLS LAST,
        ranked.historical_slug ASC NULLS LAST
    `);

    return {
      items: rows.map((row) => ({
        ...row,
        name: row.name ?? row.slug ?? 'Unknown upstream',
        requests: Number(row.requests),
        upstreamErrors: Number(row.upstreamErrors),
      })),
    };
  }

  async recentActivity(
    orgId: string,
    projectId: string,
    range: AnalyticsRange,
    page = 1,
    pageSize = 20,
    status?: string,
  ) {
    await this.assertReadyAndProject(orgId, projectId);
    const take = Math.min(Math.max(pageSize, 1), 100);
    const skip = (Math.max(page, 1) - 1) * take;
    const where = this.baseWhere(projectId, range);
    switch (status) {
      case undefined:
        break;
      case '2xx':
        where.statusCode = { gte: 200, lt: 300 };
        break;
      case '4xx':
        where.statusCode = { gte: 400, lt: 500 };
        break;
      case '5xx':
        where.statusCode = { gte: 500, lt: 600 };
        break;
      case '429':
        where.statusCode = 429;
        break;
      default:
        throw new BadRequestException('Invalid activity status filter');
    }
    const [total, rows] = await Promise.all([
      this.prisma.gatewayRequestEvent.count({ where }),
      this.prisma.gatewayRequestEvent.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take,
        include: {
          apiKey: { select: { id: true, name: true, keyPrefix: true } },
          upstream: { select: { id: true, name: true, slug: true } },
        },
      }),
    ]);

    return {
      page: Math.max(page, 1),
      pageSize: take,
      total,
      items: rows.map((row) => ({
        id: row.id,
        method: row.method,
        path: row.path,
        statusCode: row.statusCode,
        category: row.category,
        latencyMs: row.latencyMs,
        rateLimited: row.rateLimited,
        upstreamSlug: row.upstreamSlug,
        createdAt: row.createdAt.toISOString(),
        apiKey: row.apiKey
          ? {
              id: row.apiKey.id,
              name: row.apiKey.name,
              keyPrefix: row.apiKey.keyPrefix,
            }
          : null,
        upstream: row.upstream
          ? {
              id: row.upstream.id,
              name: row.upstream.name,
              slug: row.upstream.slug,
            }
          : null,
      })),
    };
  }

  async utilization(orgId: string, projectId: string, range: AnalyticsRange) {
    await this.assertReadyAndProject(orgId, projectId);
    const where = this.baseWhere(projectId, range);
    const [total, rateLimited] = await Promise.all([
      this.prisma.gatewayRequestEvent.count({ where }),
      this.prisma.gatewayRequestEvent.count({
        where: { ...where, rateLimited: true },
      }),
    ]);
    return {
      requests: total,
      rateLimited,
      utilizationPercent:
        total === 0 ? 0 : Math.round((rateLimited / total) * 1000) / 10,
    };
  }

  /**
   * Latency percentiles from GatewayRequestEvent.latencyMs via PostgreSQL
   * percentile_cont — never loads raw events into app memory.
   */
  async latency(orgId: string, projectId: string, range: AnalyticsRange) {
    await this.assertReadyAndProject(orgId, projectId);
    const rows = await this.prisma.$queryRaw<
      Array<{
        samples: bigint;
        avg_ms: number | null;
        p50_ms: number | null;
        p95_ms: number | null;
        p99_ms: number | null;
        min_ms: number | null;
        max_ms: number | null;
      }>
    >`
      SELECT
        COUNT(*)::bigint AS samples,
        AVG("latencyMs")::float AS avg_ms,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY "latencyMs")::float AS p50_ms,
        percentile_cont(0.95) WITHIN GROUP (ORDER BY "latencyMs")::float AS p95_ms,
        percentile_cont(0.99) WITHIN GROUP (ORDER BY "latencyMs")::float AS p99_ms,
        MIN("latencyMs")::float AS min_ms,
        MAX("latencyMs")::float AS max_ms
      FROM "GatewayRequestEvent"
      WHERE "projectId" = ${projectId}
        AND "createdAt" >= ${range.from}
        AND "createdAt" <= ${range.to}
        AND "latencyMs" IS NOT NULL
    `;

    const row = rows[0];
    const samples = Number(row?.samples ?? 0);
    return {
      range: { from: range.from.toISOString(), to: range.to.toISOString() },
      samples,
      averageMs: samples > 0 ? roundLatencyMs(row?.avg_ms) : null,
      p50Ms: samples > 0 ? roundLatencyMs(row?.p50_ms) : null,
      p95Ms: samples > 0 ? roundLatencyMs(row?.p95_ms) : null,
      p99Ms: samples > 0 ? roundLatencyMs(row?.p99_ms) : null,
      minMs: samples > 0 ? roundLatencyMs(row?.min_ms) : null,
      maxMs: samples > 0 ? roundLatencyMs(row?.max_ms) : null,
    };
  }

  /** Time-bucketed latency statistics for performance trend charts. */
  async latencyTrend(orgId: string, projectId: string, range: AnalyticsRange) {
    await this.assertReadyAndProject(orgId, projectId);
    const bucketHours = this.bucketHours(range);
    const rows = await this.prisma.$queryRaw<
      Array<{
        bucket: Date;
        samples: bigint;
        avg_ms: number | null;
        p50_ms: number | null;
        p95_ms: number | null;
        p99_ms: number | null;
      }>
    >`
      SELECT
        to_timestamp(
          floor(extract(epoch from "createdAt") / ${bucketHours * 3600})
            * ${bucketHours * 3600}
        ) AS bucket,
        COUNT("latencyMs")::bigint AS samples,
        AVG("latencyMs")::float AS avg_ms,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY "latencyMs")::float AS p50_ms,
        percentile_cont(0.95) WITHIN GROUP (ORDER BY "latencyMs")::float AS p95_ms,
        percentile_cont(0.99) WITHIN GROUP (ORDER BY "latencyMs")::float AS p99_ms
      FROM "GatewayRequestEvent"
      WHERE "projectId" = ${projectId}
        AND "createdAt" >= ${range.from}
        AND "createdAt" <= ${range.to}
      GROUP BY 1
      ORDER BY 1 ASC
    `;

    return {
      range: { from: range.from.toISOString(), to: range.to.toISOString() },
      bucketHours,
      points: rows.map((row) => {
        const samples = Number(row.samples);
        return {
          timestamp: new Date(row.bucket).toISOString(),
          samples,
          averageMs: samples > 0 ? roundLatencyMs(row.avg_ms) : null,
          p50Ms: samples > 0 ? roundLatencyMs(row.p50_ms) : null,
          p95Ms: samples > 0 ? roundLatencyMs(row.p95_ms) : null,
          p99Ms: samples > 0 ? roundLatencyMs(row.p99_ms) : null,
        };
      }),
    };
  }

  /**
   * Server-side endpoint aggregation (method + path) with bounded pagination.
   */
  async endpoints(
    orgId: string,
    projectId: string,
    range: AnalyticsRange,
    page = 1,
    pageSize = 20,
    sortBy: string = 'requests',
  ): Promise<AnalyticsEndpointsPage> {
    await this.assertReadyAndProject(orgId, projectId);
    const take = this.parsePageSize(pageSize);
    const currentPage = this.parsePage(page);
    const skip = (currentPage - 1) * take;
    if (sortBy !== 'requests' && sortBy !== 'failures' && sortBy !== 'p95') {
      throw new BadRequestException('sortBy must be requests, failures, or p95');
    }
    const order = endpointOrder[sortBy];

    // Every result uses one database snapshot. The total and traffic leader
    // are selected independently of the page, including for an empty slice.
    const [result] = await this.prisma.$queryRaw<
      Array<{
        total: bigint;
        items: EndpointAggregateRow[];
        most_requested: EndpointAggregateRow | null;
      }>
    >(Prisma.sql`
      WITH endpoint_groups AS (
        SELECT
          method,
          path,
          COUNT(*) AS total,
          COUNT(*) FILTER (WHERE category = 'SUCCESS') AS successful,
          COUNT(*) FILTER (WHERE category <> 'SUCCESS') AS failed,
          COUNT(*) FILTER (WHERE category = 'RATE_LIMITED') AS rate_limited,
          AVG("latencyMs")::float AS avg_ms,
          percentile_cont(0.95) WITHIN GROUP (ORDER BY "latencyMs")::float AS p95_ms
        FROM "GatewayRequestEvent"
        WHERE "projectId" = ${projectId}
          AND "createdAt" >= ${range.from}
          AND "createdAt" <= ${range.to}
        GROUP BY method, path
      ),
      page_rows AS (
        SELECT * FROM endpoint_groups
        ORDER BY ${order}
        LIMIT ${take} OFFSET ${skip}
      )
      SELECT
        (SELECT COUNT(*) FROM endpoint_groups) AS total,
        COALESCE(
          (SELECT json_agg(page_rows ORDER BY ${order}) FROM page_rows),
          '[]'::json
        ) AS items,
        (
          SELECT row_to_json(endpoint_groups)
          FROM endpoint_groups
          ORDER BY ${endpointOrder.requests}
          LIMIT 1
        ) AS most_requested
    `);

    return {
      range: { from: range.from.toISOString(), to: range.to.toISOString() },
      page: currentPage,
      pageSize: take,
      total: Number(result?.total ?? 0),
      items: (result?.items ?? []).map(toEndpointAggregate),
      mostRequestedEndpoint: result?.most_requested
        ? toEndpointAggregate(result.most_requested)
        : null,
    };
  }

  parsePage(raw: number): number {
    if (!Number.isFinite(raw) || raw < 1 || !Number.isInteger(raw)) {
      throw new BadRequestException('page must be an integer >= 1');
    }
    return raw;
  }

  parsePageSize(raw: number): number {
    if (!Number.isFinite(raw) || raw < 1 || !Number.isInteger(raw)) {
      throw new BadRequestException('pageSize must be an integer >= 1');
    }
    return Math.min(raw, 100);
  }

  /**
   * Project-scoped event export for CSV/JSON downloads.
   * Caps rows at ANALYTICS_EXPORT_MAX_ROWS to bound memory and query cost.
   */
  async exportEvents(
    orgId: string,
    projectId: string,
    range: AnalyticsRange,
    format: AnalyticsExportFormat,
  ) {
    await this.assertReadyAndProject(orgId, projectId);
    const where = this.baseWhere(projectId, range);
    const [totalMatching, rows, overview] = await Promise.all([
      this.prisma.gatewayRequestEvent.count({ where }),
      this.prisma.gatewayRequestEvent.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: ANALYTICS_EXPORT_MAX_ROWS,
        include: {
          apiKey: { select: { name: true, keyPrefix: true } },
          upstream: { select: { name: true, slug: true } },
        },
      }),
      this.overview(orgId, projectId, range),
    ]);

    const items: AnalyticsExportRow[] = rows.map((row) =>
      toAnalyticsExportRow({
        createdAt: row.createdAt,
        category: row.category,
        method: row.method,
        path: row.path,
        statusCode: row.statusCode,
        latencyMs: row.latencyMs,
        rateLimited: row.rateLimited,
        apiKey: row.apiKey,
        upstream: row.upstream,
        upstreamSlug: row.upstreamSlug,
      }),
    );

    const truncated = totalMatching > items.length;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const baseName = `rateguard-analytics-${projectId.slice(0, 8)}-${stamp}`;

    if (format === 'csv') {
      return {
        format: 'csv' as const,
        filename: `${baseName}.csv`,
        contentType: 'text/csv; charset=utf-8',
        body: buildAnalyticsCsv(items),
        totalMatching,
        returned: items.length,
        truncated,
        maxRows: ANALYTICS_EXPORT_MAX_ROWS,
      };
    }

    return {
      format: 'json' as const,
      filename: `${baseName}.json`,
      contentType: 'application/json; charset=utf-8',
      body: {
        meta: {
          organizationId: orgId,
          projectId,
          exportedAt: new Date().toISOString(),
          range: {
            from: range.from.toISOString(),
            to: range.to.toISOString(),
          },
          format: 'json' as const,
          maxRows: ANALYTICS_EXPORT_MAX_ROWS,
          totalMatching,
          returned: items.length,
          truncated,
        },
        summary: overview.totals,
        items,
      },
      totalMatching,
      returned: items.length,
      truncated,
      maxRows: ANALYTICS_EXPORT_MAX_ROWS,
    };
  }

  parseExportFormat(raw?: string): AnalyticsExportFormat {
    const value = (raw ?? 'json').trim().toLowerCase();
    if (value !== 'csv' && value !== 'json') {
      throw new BadRequestException('format must be csv or json');
    }
    return value;
  }

  parseRange(query: {
    range?: string;
    from?: string;
    to?: string;
  }): AnalyticsRange {
    const to = query.to ? new Date(query.to) : new Date();
    if (Number.isNaN(to.getTime())) {
      throw new BadRequestException('Invalid to date');
    }
    if (query.from) {
      const from = new Date(query.from);
      if (Number.isNaN(from.getTime()) || from > to) {
        throw new BadRequestException('Invalid from date');
      }
      return { from, to };
    }
    const preset = query.range ?? '24h';
    const ms =
      preset === '7d'
        ? 7 * 24 * 60 * 60 * 1000
        : preset === '30d'
          ? 30 * 24 * 60 * 60 * 1000
          : 24 * 60 * 60 * 1000;
    return { from: new Date(to.getTime() - ms), to };
  }

  private bucketHours(range: AnalyticsRange): number {
    const spanMs = range.to.getTime() - range.from.getTime();
    const days = spanMs / (24 * 60 * 60 * 1000);
    if (days <= 2) return 1;
    if (days <= 14) return 6;
    return 24;
  }

  private baseWhere(
    projectId: string,
    range: AnalyticsRange,
  ): Prisma.GatewayRequestEventWhereInput {
    return {
      projectId,
      createdAt: { gte: range.from, lte: range.to },
    };
  }

  private async assertReadyAndProject(orgId: string, projectId: string) {
    const ready = await isAnalyticsSchemaReady(this.prisma);
    if (!ready) {
      throw new ServiceUnavailableException(
        'Analytics schema is not applied yet. Run the Phase 4 migration first.',
      );
    }
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, organizationId: orgId },
      select: { id: true },
    });
    if (!project) {
      throw new NotFoundException('Project not found');
    }
  }
}

function roundLatencyMs(value: number | null | undefined): number | null {
  if (value == null || Number.isNaN(Number(value))) return null;
  return Math.round(Number(value));
}
