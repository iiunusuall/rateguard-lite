import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { OrgRole } from '@prisma/client';
import type { TenantRequest } from '../guards/org-roles.guard';

export type RequestMembership = {
  id: string;
  role: OrgRole;
  organizationId: string;
  userId: string;
};

export const CurrentMembership = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): RequestMembership => {
    const request = ctx.switchToHttp().getRequest<TenantRequest>();
    if (!request.membership) {
      throw new Error('Membership context missing — OrgRolesGuard required');
    }
    return request.membership;
  },
);
