import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class ExtraWindowDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  name?: string;

  @IsInt()
  @Min(1)
  @Max(100_000_000)
  limit!: number;

  @IsInt()
  @Min(1)
  @Max(31_536_000)
  windowSeconds!: number;
}
