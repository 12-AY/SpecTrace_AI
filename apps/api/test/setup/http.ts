import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { Response } from 'supertest';

export const CSRF = { name: 'X-Requested-With', value: 'spectrace-test' } as const;

/** Thin wrapper that sends the CSRF header on every request and carries a cookie when given one. */
export function api(app: INestApplication, cookie?: string) {
  const withDefaults = (req: request.Test) => {
    req.set(CSRF.name, CSRF.value);
    if (cookie) req.set('Cookie', cookie);
    return req;
  };
  const server = app.getHttpServer();
  return {
    get: (url: string) => withDefaults(request(server).get(url)),
    post: (url: string) => withDefaults(request(server).post(url)),
    patch: (url: string) => withDefaults(request(server).patch(url)),
    delete: (url: string) => withDefaults(request(server).delete(url)),
  };
}

/** Plain supertest without the CSRF header or cookie. */
export const raw = (app: INestApplication) => request(app.getHttpServer());

export function setCookieHeader(res: Response, name: string): string | undefined {
  const all = res.headers['set-cookie'] as unknown as string[] | undefined;
  return all?.find((c) => c.startsWith(`${name}=`));
}

/** "name=value" pair from a Set-Cookie header, ready to send back as a Cookie header. */
export function cookiePair(res: Response, name: string): string {
  const header = setCookieHeader(res, name);
  if (!header) throw new Error(`no ${name} cookie in response`);
  return header.split(';')[0];
}
