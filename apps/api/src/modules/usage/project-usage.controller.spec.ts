import { OrgRole } from '@prisma/client';
import { ORG_ROLES_KEY } from '../../common/decorators/require-roles.decorator';
import { ProjectUsageController } from './project-usage.controller';

describe('ProjectUsageController authorization metadata', () => {
  it('requires OWNER or ADMIN (MEMBER denied)', () => {
    const roles = Reflect.getMetadata(ORG_ROLES_KEY, ProjectUsageController) as
      OrgRole[] | undefined;
    expect(roles).toEqual([OrgRole.OWNER, OrgRole.ADMIN]);
    expect(roles).not.toContain(OrgRole.MEMBER);
  });
});
