import {
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { RateLimitRuleScope } from '@prisma/client';
import { ExtraWindowDto } from '../../rate-limit/dto/extra-window.dto';

export class SimulatePolicyDraftDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @IsOptional()
  @IsString()
  status?: 'ACTIVE' | 'INACTIVE';

  @IsInt()
  @Min(1)
  @Max(10_000_000)
  shortLimit!: number;

  @IsInt()
  @Min(1)
  @Max(604_800)
  shortWindowSeconds!: number;

  @IsInt()
  @Min(1)
  @Max(100_000_000)
  longLimit!: number;

  @IsInt()
  @Min(1)
  @Max(31_536_000)
  longWindowSeconds!: number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ExtraWindowDto)
  extraWindows?: ExtraWindowDto[] | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10_000_000)
  burstLimit?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(3600)
  burstWindowSeconds?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100_000_000)
  quotaLimit?: number | null;

  @IsOptional()
  @IsInt()
  @Min(60)
  @Max(31_536_000)
  quotaPeriodSeconds?: number | null;
}

export class SimulateRuleDraftDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  id?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  priority?: number;

  @IsEnum(RateLimitRuleScope)
  scope!: RateLimitRuleScope;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  matchMethod?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  matchPathPrefix?: string | null;

  @IsInt()
  @Min(1)
  @Max(100_000_000)
  limit!: number;

  @IsInt()
  @Min(1)
  @Max(31_536_000)
  windowSeconds!: number;

  @IsOptional()
  @IsString()
  status?: 'ACTIVE' | 'INACTIVE';
}

export class SimulateSampleDto {
  @IsOptional()
  @IsString()
  @MaxLength(16)
  method?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  path?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  clientIp?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  apiKeyId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  userId?: string | null;
}

export class SimulatePolicyDto {
  /**
   * When set, load that project policy + its persisted ACTIVE rules (read-only),
   * then overlay optional `policy` / `rules` drafts for what-if testing.
   */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  policyId?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => SimulatePolicyDraftDto)
  policy?: SimulatePolicyDraftDto;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SimulateRuleDraftDto)
  rules?: SimulateRuleDraftDto[];

  @ValidateNested()
  @Type(() => SimulateSampleDto)
  sample!: SimulateSampleDto;
}
