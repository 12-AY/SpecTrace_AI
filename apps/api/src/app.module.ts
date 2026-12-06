import { Module } from '@nestjs/common';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { AuthzModule } from './authz/authz.module';
import { CoreModule } from './core/core.module';
import { HealthController } from './health.controller';

@Module({ imports: [CoreModule, AuditModule, AuthModule, AuthzModule], controllers: [HealthController] })
export class AppModule {}
