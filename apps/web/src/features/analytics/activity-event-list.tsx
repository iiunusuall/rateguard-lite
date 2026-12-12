import type { AnalyticsActivityItem } from '@rateguard/shared';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { useI18n } from '@/i18n/provider';
import {
  formatActivityApiKeyLabel,
  formatActivityUpstreamLabel,
} from './activity-display';
import { categoryLabel } from './labels';

type Translate = ReturnType<typeof useI18n>['t'];

function statusVariant(statusCode: number): 'danger' | 'warning' | 'success' {
  if (statusCode >= 500) return 'danger';
  if (statusCode >= 400) return 'warning';
  return 'success';
}

export function ActivityEventList({
  items,
  t,
  formatDate,
  formatNumber,
}: {
  items: AnalyticsActivityItem[];
  t: Translate;
  formatDate: (value: string) => string;
  formatNumber: (value: number) => string;
}) {
  return (
    <>
      <div className="space-y-3 sm:hidden" data-activity-layout="compact">
        {items.map((item) => (
          <article
            key={item.id}
            className="rounded-lg border border-border bg-surface p-3 text-start"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs text-muted">{formatDate(item.createdAt)}</p>
              <Badge variant={statusVariant(item.statusCode)}>
                {item.statusCode}
              </Badge>
            </div>
            <p className="mt-2 break-words">
              <span className="ltr-isolate font-medium">{item.method}</span>
              <span className="mx-2 text-muted" aria-hidden>
                ·
              </span>
              <span className="ltr-isolate break-all">{item.path}</span>
            </p>
            <dl className="mt-2 space-y-1 text-xs text-muted">
              <div className="flex flex-wrap gap-x-2">
                <dt>{t('monitoring.category')}</dt>
                <dd className="text-foreground">
                  {categoryLabel(item.category, t)}
                </dd>
              </div>
              <div className="flex flex-wrap gap-x-2">
                <dt>{t('monitoring.latency')}</dt>
                <dd className="text-foreground">
                  {item.latencyMs == null
                    ? '—'
                    : `${formatNumber(item.latencyMs)} ${t('monitoring.ms')}`}
                </dd>
              </div>
              <div className="flex flex-wrap gap-x-2">
                <dt>{t('monitoring.key')}</dt>
                <dd className="ltr-isolate break-all text-foreground">
                  {formatActivityApiKeyLabel(item.apiKey)}
                </dd>
              </div>
              <div className="flex flex-wrap gap-x-2">
                <dt>{t('monitoring.upstream')}</dt>
                <dd className="ltr-isolate break-all text-foreground">
                  {formatActivityUpstreamLabel(item)}
                </dd>
              </div>
            </dl>
          </article>
        ))}
      </div>

      <div className="hidden sm:block" data-activity-layout="full">
        <Table className="min-w-[56rem]">
          <TableHeader>
            <TableRow>
              <TableHead>{t('monitoring.time')}</TableHead>
              <TableHead>{t('monitoring.method')}</TableHead>
              <TableHead>{t('monitoring.path')}</TableHead>
              <TableHead>{t('monitoring.status')}</TableHead>
              <TableHead>{t('monitoring.category')}</TableHead>
              <TableHead>{t('monitoring.latency')}</TableHead>
              <TableHead>{t('monitoring.key')}</TableHead>
              <TableHead>{t('monitoring.upstream')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item) => (
              <TableRow key={item.id}>
                <TableCell className="whitespace-nowrap">
                  {formatDate(item.createdAt)}
                </TableCell>
                <TableCell>
                  <span className="ltr-isolate font-medium">{item.method}</span>
                </TableCell>
                <TableCell>
                  <span className="ltr-isolate break-all">{item.path}</span>
                </TableCell>
                <TableCell>
                  <Badge variant={statusVariant(item.statusCode)}>
                    {item.statusCode}
                  </Badge>
                </TableCell>
                <TableCell>{categoryLabel(item.category, t)}</TableCell>
                <TableCell>
                  {item.latencyMs == null
                    ? '—'
                    : `${formatNumber(item.latencyMs)} ${t('monitoring.ms')}`}
                </TableCell>
                <TableCell>
                  <span className="ltr-isolate break-all">
                    {formatActivityApiKeyLabel(item.apiKey)}
                  </span>
                </TableCell>
                <TableCell>
                  <span className="ltr-isolate break-all">
                    {formatActivityUpstreamLabel(item)}
                  </span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
