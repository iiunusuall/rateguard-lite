import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { RateLimitRuleScope } from '@prisma/client';

export class CreateRateLimitRuleDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000)
  priority?: number;

  @IsEnum(RateLimitRuleScope)
  scope!: RateLimitRuleScope;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  matchMethod?: string;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  matchPathPrefix?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  policyId?: string;

  @IsInt()
  @Min(1)
  @Max(100_000_000)
  limit!: number;

  @IsInt()
  @Min(1)
  @Max(31_536_000)
  windowSeconds!: number;
}
