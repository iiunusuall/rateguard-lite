import { OrgRole } from '@prisma/client';
import { ORG_ROLES_KEY } from '../../common/decorators/require-roles.decorator';
import { AnalyticsController } from './analytics.controller';

describe('AnalyticsController authorization metadata', () => {
  it('requires OWNER or ADMIN on the controller (MEMBER and BILLING denied)', () => {
    const roles = Reflect.getMetadata(
      ORG_ROLES_KEY,
      AnalyticsController,
    ) as OrgRole[] | undefined;
    expect(roles).toEqual([OrgRole.OWNER, OrgRole.ADMIN]);
    expect(roles).not.toContain(OrgRole.MEMBER);
    expect(roles).not.toContain(OrgRole.BILLING);
  });
});
