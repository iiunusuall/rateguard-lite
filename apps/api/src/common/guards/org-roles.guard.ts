import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { OrgRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthUser } from '../decorators/current-user.decorator';
import { ORG_ROLES_KEY } from '../decorators/require-roles.decorator';

export type TenantRequest = {
  user?: AuthUser;
  params: {
    orgId?: string;
    organizationId?: string;
    projectId?: string;
  };
  membership?: {
    id: string;
    role: OrgRole;
    organizationId: string;
    userId: string;
  };
};

@Injectable()
export class OrgRolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredRoles =
      this.reflector.getAllAndOverride<OrgRole[]>(ORG_ROLES_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];

    const request = context.switchToHttp().getRequest<TenantRequest>();
    const user = request.user;
    if (!user) {
      throw new ForbiddenException('Authentication required');
    }

    let organizationId =
      request.params.orgId ?? request.params.organizationId ?? undefined;

    if (!organizationId && request.params.projectId) {
      const project = await this.prisma.project.findUnique({
        where: { id: request.params.projectId },
        select: { organizationId: true },
      });
      if (!project) {
        throw new NotFoundException('Project not found');
      }
      organizationId = project.organizationId;
    }

    if (!organizationId) {
      throw new ForbiddenException('Organization context required');
    }

    const membership = await this.prisma.membership.findUnique({
      where: {
        userId_organizationId: {
          userId: user.userId,
          organizationId,
        },
      },
    });

    if (!membership) {
      throw new ForbiddenException('You are not a member of this organization');
    }

    request.membership = {
      id: membership.id,
      role: membership.role,
      organizationId: membership.organizationId,
      userId: membership.userId,
    };

    if (requiredRoles.length === 0) {
      return true;
    }

    if (!requiredRoles.includes(membership.role)) {
      throw new ForbiddenException('Insufficient organization role');
    }

    return true;
  }
}
