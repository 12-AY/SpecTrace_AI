import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { MembersController } from './members.controller';
import { MembersService } from './members.service';
import { MembershipRepository } from './membership.repository';
import { ProjectRepository } from './project.repository';
import { ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';

@Module({
  imports: [AuditModule],
  controllers: [ProjectsController, MembersController],
  providers: [ProjectsService, MembersService, ProjectRepository, MembershipRepository],
  exports: [ProjectRepository],
})
export class ProjectsModule {}
