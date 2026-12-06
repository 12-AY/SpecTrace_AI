import { Module } from '@nestjs/common';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { AuthzModule } from './authz/authz.module';
import { CoreModule } from './core/core.module';
import { HealthController } from './health.controller';
import { ProjectsModule } from './projects/projects.module';
import { RequirementsModule } from './requirements/requirements.module';
import { ReviewsModule } from './reviews/reviews.module';
import { TestCasesModule } from './test-cases/test-cases.module';

@Module({ imports: [CoreModule, AuditModule, AuthModule, AuthzModule, ProjectsModule, RequirementsModule, TestCasesModule, ReviewsModule], controllers: [HealthController] })
export class AppModule {}
