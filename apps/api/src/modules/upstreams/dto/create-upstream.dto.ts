import {
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateUpstreamDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name!: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(64)
  slug?: string;

  @IsString()
  @IsUrl({ require_tld: false, protocols: ['http', 'https'] })
  @MaxLength(2048)
  baseUrl!: string;

  @IsOptional()
  @IsInt()
  @Min(1000)
  @Max(60_000)
  connectTimeoutMs?: number;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;

  /**
   * Optional Bearer token for the upstream. Encrypted at rest.
   * Never returned from API responses. OWNER/ADMIN only.
   */
  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(4096)
  bearerToken?: string;
}
