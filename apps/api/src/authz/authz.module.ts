import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthModule } from '../auth/auth.module';
import { CsrfGuard } from './guards/csrf.guard';
import { SessionGuard } from './guards/session.guard';

/** Global guards run in registration order: CSRF, then session. ProjectAccessGuard joins in WP4. */
@Module({
  imports: [AuthModule],
  providers: [
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: SessionGuard },
  ],
})
export class AuthzModule {}
