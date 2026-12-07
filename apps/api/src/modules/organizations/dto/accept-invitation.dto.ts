import { IsString, MinLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class AcceptInvitationDto {
  @ApiProperty({ description: 'Raw invitation token from the invite link' })
  @IsString()
  @MinLength(32)
  token!: string;
}
