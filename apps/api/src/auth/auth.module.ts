import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthRateLimitGuard } from './auth-rate-limit.guard';
import { AuthService } from './auth.service';
import { PasswordService } from './password.service';
import { CLOCK, SessionService } from './session.service';

@Module({
  controllers: [AuthController],
  providers: [AuthRateLimitGuard, AuthService, PasswordService, SessionService, { provide: CLOCK, useValue: () => Date.now() }],
  exports: [SessionService, CLOCK],
})
export class AuthModule {}
