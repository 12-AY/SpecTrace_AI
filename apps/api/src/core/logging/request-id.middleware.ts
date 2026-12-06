import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { RequestCtx } from '../../authz/request-context';
import type { AppLogger } from './app-logger';

export const REQUEST_ID_HEADER = 'x-request-id';
const SAFE_ID = /^[A-Za-z0-9._-]{1,64}$/;

/** Echoes a well-formed incoming id, otherwise generates one (prevents log injection through the header). */
export function chooseRequestId(incoming: unknown): string {
  return typeof incoming === 'string' && SAFE_ID.test(incoming) ? incoming : randomUUID();
}

export type RequestWithId = Request & { id?: string; ctx?: RequestCtx };

export function requestIdMiddleware(req: RequestWithId, res: Response, next: NextFunction): void {
  req.id = chooseRequestId(req.headers[REQUEST_ID_HEADER]);
  res.setHeader(REQUEST_ID_HEADER, req.id);
  next();
}

/** One JSON line per request: method, path (no query string), status, duration, request id, user id. */
export function httpLogMiddleware(logger: AppLogger) {
  return (req: RequestWithId, res: Response, next: NextFunction): void => {
    const started = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      logger.info('request', {
        method: req.method,
        route: req.baseUrl + (req.route?.path ?? req.path),
        status: res.statusCode,
        durationMs: Math.round(ms * 10) / 10,
        requestId: req.id,
        userId: req.ctx?.userId,
      });
    });
    next();
  };
}
