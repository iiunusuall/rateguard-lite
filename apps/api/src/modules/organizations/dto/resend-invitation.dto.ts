import { IsIn, IsOptional } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class ResendInvitationDto {
  @ApiPropertyOptional({
    enum: ['en', 'fa'],
    description: 'Invitation email locale. Defaults to English.',
  })
  @IsOptional()
  @IsIn(['en', 'fa'])
  locale?: 'en' | 'fa';
}
