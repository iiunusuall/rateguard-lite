import { IsBoolean, IsEmail, IsIn, IsOptional } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { OrgRole } from '@prisma/client';

export class CreateInvitationDto {
  @ApiProperty({ example: 'dev@example.com' })
  @IsEmail()
  email!: string;

  @ApiProperty({ enum: [OrgRole.ADMIN, OrgRole.MEMBER] })
  @IsIn([OrgRole.ADMIN, OrgRole.MEMBER])
  role!: OrgRole;

  @ApiPropertyOptional({
    description:
      'When true, attempt SMTP delivery after the invitation is persisted. Copy-link remains available in the response.',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  sendEmail?: boolean;

  @ApiPropertyOptional({
    enum: ['en', 'fa'],
    description: 'Invitation email locale. Defaults to English.',
  })
  @IsOptional()
  @IsIn(['en', 'fa'])
  locale?: 'en' | 'fa';
}
