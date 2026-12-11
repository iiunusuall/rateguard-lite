import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { OrgRole, User } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { personalOrgSlug } from '../../common/utils/slug.util';
import { ensureDefaultPolicyForProject } from '../policies/ensure-default-policy';

export type UpdateProfileInput = {
  name?: string | null;
};

@Injectable()
export class UsersService {
  private readonly saltRounds = 12;

  constructor(private readonly prisma: PrismaService) {}

  async hashPassword(password: string): Promise<string> {
    return bcrypt.hash(password, this.saltRounds);
  }

  /**
   * Create a user from a precomputed password hash.
   * Callers that care about enumeration should hash before branching on existence.
   */
  async createWithPasswordHash(
    email: string,
    passwordHash: string,
    name?: string,
  ): Promise<User> {
    const normalizedEmail = email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });
    if (existing) {
      throw new ConflictException('Email already registered');
    }

    return this.prisma
      .$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            email: normalizedEmail,
            passwordHash,
            name: name?.trim() || null,
          },
        });

        const organization = await tx.organization.create({
          data: {
            name: 'Personal',
            slug: personalOrgSlug(user.id),
          },
        });

        await tx.membership.create({
          data: {
            userId: user.id,
            organizationId: organization.id,
            role: OrgRole.OWNER,
          },
        });

        const project = await tx.project.create({
          data: {
            organizationId: organization.id,
            name: 'Default',
            slug: 'default',
          },
        });

        return { user, projectId: project.id };
      })
      .then(async ({ user, projectId }) => {
        // Best-effort: Phase 2 policy table may not be migrated yet.
        await ensureDefaultPolicyForProject(this.prisma, projectId);
        return user;
      });
  }

  async create(
    email: string,
    password: string,
    name?: string,
  ): Promise<User> {
    const passwordHash = await this.hashPassword(password);
    return this.createWithPasswordHash(email, passwordHash, name);
  }

  async bumpSessionVersion(userId: string): Promise<number> {
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { sessionVersion: { increment: 1 } },
      select: { sessionVersion: true },
    });
    return updated.sessionVersion;
  }

  async findByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
    });
  }

  async findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  async getProfile(userId: string) {
    const user = await this.findById(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return this.toProfile(user);
  }

  async updateProfile(userId: string, input: UpdateProfileInput) {
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: {
        name:
          input.name === undefined
            ? undefined
            : input.name === null
              ? null
              : input.name.trim() || null,
      },
    });
    return this.toProfile(user);
  }

  async updatePassword(userId: string, password: string): Promise<void> {
    const passwordHash = await this.hashPassword(password);
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        passwordHash,
        // Invalidate every outstanding session JWT for this user.
        sessionVersion: { increment: 1 },
      },
    });
  }

  async validatePassword(user: User, password: string): Promise<boolean> {
    return bcrypt.compare(password, user.passwordHash);
  }

  toProfile(user: User) {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      emailVerifiedAt: user.emailVerifiedAt,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  toSessionUser(user: User) {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
    };
  }
}
