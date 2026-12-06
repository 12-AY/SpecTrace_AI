import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthModule } from '../auth/auth.module';
import { CsrfGuard } from './guards/csrf.guard';
import { ProjectAccessGuard } from './guards/project-access.guard';
import { SessionGuard } from './guards/session.guard';
import { ResourceResolver } from './resource-resolver';

/** Global guards run in registration order: CSRF, then session, then project access. */
@Module({
  imports: [AuthModule],
  providers: [
    ResourceResolver,
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: SessionGuard },
    { provide: APP_GUARD, useClass: ProjectAccessGuard },
  ],
  exports: [ResourceResolver],
})
export class AuthzModule {}
