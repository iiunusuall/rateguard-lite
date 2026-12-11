import {
  IsBoolean,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

export class UpdateUpstreamDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(64)
  slug?: string;

  @IsOptional()
  @IsString()
  @IsUrl({ require_tld: false, protocols: ['http', 'https'] })
  @MaxLength(2048)
  baseUrl?: string;

  @IsOptional()
  @IsInt()
  @Min(1000)
  @Max(60_000)
  connectTimeoutMs?: number;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsObject()
  metadata?: Record<string, unknown> | null;

  /**
   * Replace upstream Bearer token. Encrypted at rest; never echoed.
   * OWNER/ADMIN only. Mutually exclusive with clearBearerAuth.
   */
  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(4096)
  bearerToken?: string;

  /** Remove configured upstream authentication. OWNER/ADMIN only. */
  @IsOptional()
  @IsBoolean()
  clearBearerAuth?: boolean;
}
