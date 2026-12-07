import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AppConfig, CONFIG } from '../core/config/env';
import { DomainError } from '../core/errors/domain-error';
import { CLOCK } from './session.service';

interface Window {
  count: number;
  resetAt: number;
}

/**
 * Fixed-window limit on register and login, one bucket per route and client address (FR-AUTH-013/014, TBD-8).
 * It runs after the global guards, so a request without the CSRF header is refused first and is not counted;
 * an invalid body is counted, so brute force with junk bodies is limited too.
 * The window lives in this process, which is enough for the single instance the SDD allows. A library limiter
 * was not used because v6 suffixes the Retry-After header for named limiters, and TBD-8 requires the plain header.
 */
@Injectable()
export class AuthRateLimitGuard implements CanActivate {
  private readonly windows = new Map<string, Window>();

  constructor(
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly now: () => number,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();
    const now = this.now();
    this.sweep(now);

    const key = `${context.getHandler().name}|${req.ip ?? 'unknown'}`;
    const current = this.windows.get(key);
    const window = current && current.resetAt > now ? current : { count: 0, resetAt: now + this.config.AUTH_RATE_LIMIT_TTL_MS };
    window.count += 1;
    this.windows.set(key, window);

    if (window.count > this.config.AUTH_RATE_LIMIT) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((window.resetAt - now) / 1000))));
      throw new DomainError('RATE_LIMITED');
    }
    return true;
  }

  /** Drops expired windows so the map cannot grow without bound. */
  private sweep(now: number): void {
    if (this.windows.size < 1000) return;
    for (const [key, w] of this.windows) if (w.resetAt <= now) this.windows.delete(key);
  }
}
