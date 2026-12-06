import { Module } from '@nestjs/common';
import { AuditModule } from './audit/audit.module';
import { CoreModule } from './core/core.module';
import { HealthController } from './health.controller';

@Module({ imports: [CoreModule, AuditModule], controllers: [HealthController] })
export class AppModule {}
