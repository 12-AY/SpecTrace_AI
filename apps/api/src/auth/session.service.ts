import { createHmac, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { AppConfig, CONFIG } from '../core/config/env';

export const CLOCK = Symbol('CLOCK');
/** Milliseconds since the epoch. Replaced in tests to exercise expiry. */
export type Clock = () => number;

export const SESSION_COOKIE = 'st_session';
export const SESSION_TTL_SECONDS = 8 * 60 * 60; // 8 h absolute, no refresh (FR-AUTH-008)

interface SessionPayload {
  sub: string;
  iat: number;
  exp: number;
}

const VERSION = 'v1';
const b64 = (buf: Buffer | string) => Buffer.from(buf).toString('base64url');

/**
 * Stateless HS256-style session token: `v1.<payload>.<signature>`.
 * Carries only the user id and times, never roles (FR-X-007). There is no
 * server-side revocation (SDD gap G-6).
 */
@Injectable()
export class SessionService {
  constructor(
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  issue(userId: string): string {
    const iat = Math.floor(this.clock() / 1000);
    const payload = b64(JSON.stringify({ sub: userId, iat, exp: iat + SESSION_TTL_SECONDS } satisfies SessionPayload));
    return `${VERSION}.${payload}.${this.sign(payload)}`;
  }

  /** Returns the user id for a valid, unexpired token, otherwise null. Never throws. */
  verify(token: string | undefined): string | null {
    if (!token) return null;
    const parts = token.split('.');
    if (parts.length !== 3 || parts[0] !== VERSION) return null;
    const [, payload, signature] = parts;

    const expected = Buffer.from(this.sign(payload));
    const actual = Buffer.from(signature);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;

    try {
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Partial<SessionPayload>;
      if (typeof data.sub !== 'string' || typeof data.exp !== 'number') return null;
      return data.exp > Math.floor(this.clock() / 1000) ? data.sub : null;
    } catch {
      return null;
    }
  }

  private sign(payload: string): string {
    return b64(createHmac('sha256', this.config.SESSION_SECRET).update(`${VERSION}.${payload}`).digest());
  }
}
