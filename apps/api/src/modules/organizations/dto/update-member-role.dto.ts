import { IsIn } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { OrgRole } from '@prisma/client';

export class UpdateMemberRoleDto {
  @ApiProperty({ enum: [OrgRole.ADMIN, OrgRole.MEMBER] })
  @IsIn([OrgRole.ADMIN, OrgRole.MEMBER])
  role!: OrgRole;
}
