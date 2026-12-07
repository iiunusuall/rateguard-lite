import { Global, Module } from '@nestjs/common';
import { AuditController } from './audit.controller';
import { AuditService } from './audit.service';
import { OrgRolesGuard } from '../../common/guards/org-roles.guard';

@Global()
@Module({
  controllers: [AuditController],
  providers: [AuditService, OrgRolesGuard],
  exports: [AuditService],
})
export class AuditModule {}
