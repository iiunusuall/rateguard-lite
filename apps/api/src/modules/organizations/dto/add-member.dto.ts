import { IsEmail, IsIn, IsOptional } from 'class-validator';
import { OrgRole } from '@prisma/client';

export class AddMemberDto {
  @IsEmail()
  email!: string;

  @IsOptional()
  @IsIn([OrgRole.ADMIN, OrgRole.MEMBER])
  role?: OrgRole;
}
