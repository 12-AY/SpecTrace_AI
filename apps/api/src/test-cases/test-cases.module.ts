import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { ProjectsModule } from '../projects/projects.module';
import { ProjectTestCasesController, TestCaseLifecycleController, TestCaseVersionsController, TestCasesController } from './test-cases.controller';
import { TestCasesService } from './test-cases.service';

@Module({
  imports: [AuditModule, ProjectsModule],
  controllers: [ProjectTestCasesController, TestCasesController, TestCaseLifecycleController, TestCaseVersionsController],
  providers: [TestCasesService],
  exports: [TestCasesService],
})
export class TestCasesModule {}
