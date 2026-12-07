import { Body, Controller, Get, HttpCode, Post, Res, UseGuards } from '@nestjs/common';
import { type LoginInput, type RegisterInput, type UserDto, loginSchema, registerSchema } from '@spectrace/shared';
import type { CookieOptions, Response } from 'express';
import { Authenticated, Public } from '../authz/decorators/markers';
import { CurrentUserId } from '../authz/decorators/current-user';
import { Inject } from '@nestjs/common';
import { AppConfig, CONFIG } from '../core/config/env';
import { ZodValidationPipe } from '../core/validation/zod-validation.pipe';
import { AuthRateLimitGuard } from './auth-rate-limit.guard';
import { AuthService, toUserDto } from './auth.service';
import { SESSION_COOKIE, SESSION_TTL_SECONDS, SessionService } from './session.service';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  private cookieOptions(): CookieOptions {
    return { httpOnly: true, sameSite: 'lax', secure: this.config.COOKIE_SECURE, path: '/' };
  }

  private startSession(res: Response, userId: string): void {
    res.cookie(SESSION_COOKIE, this.sessions.issue(userId), { ...this.cookieOptions(), maxAge: SESSION_TTL_SECONDS * 1000 });
  }

  @Public()
  @UseGuards(AuthRateLimitGuard)
  @Post('register')
  async register(@Body(new ZodValidationPipe(registerSchema)) body: RegisterInput, @Res({ passthrough: true }) res: Response): Promise<UserDto> {
    const user = await this.auth.register(body);
    this.startSession(res, user.id);
    return toUserDto(user);
  }

  @Public()
  @UseGuards(AuthRateLimitGuard)
  @HttpCode(200)
  @Post('login')
  async login(@Body(new ZodValidationPipe(loginSchema)) body: LoginInput, @Res({ passthrough: true }) res: Response): Promise<UserDto> {
    const user = await this.auth.login(body);
    this.startSession(res, user.id);
    return toUserDto(user);
  }

  /** Public so it works with an expired session, but still CSRF-checked because it mutates cookie state. */
  @Public()
  @HttpCode(204)
  @Post('logout')
  logout(@Res({ passthrough: true }) res: Response): void {
    res.clearCookie(SESSION_COOKIE, this.cookieOptions());
  }

  @Authenticated()
  @Get('me')
  async me(@CurrentUserId() userId: string): Promise<UserDto> {
    return toUserDto(await this.auth.me(userId));
  }
}
