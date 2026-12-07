import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { ImpactModule } from '../impact/impact.module';
import { ProjectsModule } from '../projects/projects.module';
import { ProjectRequirementsController, RequirementVersionsController, RequirementsController } from './requirements.controller';
import { RequirementsService } from './requirements.service';

@Module({
  imports: [AuditModule, ImpactModule, ProjectsModule],
  controllers: [ProjectRequirementsController, RequirementsController, RequirementVersionsController],
  providers: [RequirementsService],
  exports: [RequirementsService],
})
export class RequirementsModule {}
