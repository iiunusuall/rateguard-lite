import {
  IsArray,
  IsBoolean,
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
import { ExtraWindowDto } from '../../rate-limit/dto/extra-window.dto';

export class CreatePolicyDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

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
  @IsBoolean()
  isDefault?: boolean;

  /** Phase 7: additional fixed windows (AND-enforced). */
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ExtraWindowDto)
  extraWindows?: ExtraWindowDto[];

  /** Phase 7: burst fixed-window spike protection. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10_000_000)
  burstLimit?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(3600)
  burstWindowSeconds?: number;

  /** Phase 7: long-term quota (separate conceptual quota period). */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100_000_000)
  quotaLimit?: number;

  @IsOptional()
  @IsInt()
  @Min(60)
  @Max(31_536_000)
  quotaPeriodSeconds?: number;
}
