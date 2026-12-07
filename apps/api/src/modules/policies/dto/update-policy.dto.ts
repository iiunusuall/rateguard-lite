import {
  IsArray,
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

export class UpdatePolicyDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10_000_000)
  shortLimit?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(604_800)
  shortWindowSeconds?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100_000_000)
  longLimit?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31_536_000)
  longWindowSeconds?: number;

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
