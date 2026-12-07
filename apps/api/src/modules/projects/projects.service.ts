import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { slugify, uniqueSlug } from '../../common/utils/slug.util';
import { ensureDefaultPolicyForProject } from '../policies/ensure-default-policy';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async create(orgId: string, userId: string, dto: CreateProjectDto) {
    const baseSlug = dto.slug ? slugify(dto.slug) : slugify(dto.name);
    let slug = baseSlug || uniqueSlug('project');

    const clash = await this.prisma.project.findUnique({
      where: {
        organizationId_slug: { organizationId: orgId, slug },
      },
    });
    if (clash) {
      slug = uniqueSlug(baseSlug || 'project');
    }

    try {
      const project = await this.prisma.project.create({
        data: {
          organizationId: orgId,
          name: dto.name.trim(),
          slug,
        },
      });

      await ensureDefaultPolicyForProject(this.prisma, project.id);

      await this.auditService.write({
        action: 'PROJECT_CREATED',
        organizationId: orgId,
        actorUserId: userId,
        entityType: 'Project',
        entityId: project.id,
        metadata: { name: project.name, slug: project.slug },
      });

      return project;
    } catch (error: unknown) {
      if (error instanceof ConflictException) {
        throw error;
      }
      throw new ConflictException('Project slug already exists in organization');
    }
  }

  async list(orgId: string) {
    return this.prisma.project.findMany({
      where: { organizationId: orgId },
      orderBy: { createdAt: 'asc' },
    });
  }

  async get(orgId: string, projectId: string) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, organizationId: orgId },
    });
    if (!project) {
      throw new NotFoundException('Project not found');
    }
    return project;
  }

  async getByIdForMember(projectId: string) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
    });
    if (!project) {
      throw new NotFoundException('Project not found');
    }
    return project;
  }

  async update(
    orgId: string,
    projectId: string,
    userId: string,
    dto: UpdateProjectDto,
  ) {
    await this.get(orgId, projectId);
    const project = await this.prisma.project.update({
      where: { id: projectId },
      data: { name: dto.name?.trim() },
    });

    await this.auditService.write({
      action: 'PROJECT_UPDATED',
      organizationId: orgId,
      actorUserId: userId,
      entityType: 'Project',
      entityId: project.id,
      metadata: { name: project.name },
    });

    return project;
  }
}
