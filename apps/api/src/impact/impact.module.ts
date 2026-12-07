import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { ProjectsModule } from '../projects/projects.module';
import { TestCasesModule } from '../test-cases/test-cases.module';
import { FlagRepository } from './flag.repository';
import { ImpactFlagsController, ProjectImpactFlagsController } from './flags.controller';
import { FlagsService } from './flags.service';
import { ImpactDiffService } from './impact-diff.service';

/**
 * Impact flags. TestCasesModule must never import this module (or RequirementsModule), or the dependency becomes a cycle;
 * if that is ever needed, move archiveInTx into a repository both can use.
 */
@Module({
  imports: [AuditModule, ProjectsModule, TestCasesModule],
  controllers: [ProjectImpactFlagsController, ImpactFlagsController],
  providers: [FlagRepository, ImpactDiffService, FlagsService],
  exports: [FlagRepository, ImpactDiffService],
})
export class ImpactModule {}
