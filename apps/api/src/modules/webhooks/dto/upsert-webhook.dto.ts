import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsUrl,
} from 'class-validator';

export const WEBHOOK_EVENT_CATEGORIES = [
  'RATE_LIMITED',
  'UPSTREAM_ERROR',
  'GATEWAY_ERROR',
] as const;

export type WebhookEventCategoryDto =
  (typeof WEBHOOK_EVENT_CATEGORIES)[number];

export class UpsertWebhookDto {
  @IsUrl({ require_tld: false, protocols: ['https'] })
  url!: string;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsIn(WEBHOOK_EVENT_CATEGORIES, { each: true })
  eventCategories!: WebhookEventCategoryDto[];

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

export class UpdateWebhookDto {
  @IsOptional()
  @IsUrl({ require_tld: false, protocols: ['https'] })
  url?: string;

  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsIn(WEBHOOK_EVENT_CATEGORIES, { each: true })
  eventCategories?: WebhookEventCategoryDto[];

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}
