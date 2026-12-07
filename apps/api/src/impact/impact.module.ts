import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { FlagRepository } from './flag.repository';
import { ImpactDiffService } from './impact-diff.service';

@Module({
  imports: [AuditModule],
  providers: [FlagRepository, ImpactDiffService],
  exports: [FlagRepository, ImpactDiffService],
})
export class ImpactModule {}
