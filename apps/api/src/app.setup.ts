import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { AppConfig, CONFIG } from './core/config/env';
import { AppLogger } from './core/logging/app-logger';

/** Shared by main.ts and the test app so both run the same HTTP configuration. */
export function configureApp(app: INestApplication): void {
  const config = app.get<AppConfig>(CONFIG);
  app.useLogger(app.get(AppLogger));
  app.setGlobalPrefix('api');
  // CORS is a browser-side control; the real CSRF defence is the required X-Requested-With header, which also forces a preflight.
  app.enableCors({
    origin: config.WEB_ORIGIN,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'X-Requested-With'],
    maxAge: 600,
  });
  if (config.WEB_DIST_DIR) serveWebApp(app as NestExpressApplication, resolve(config.WEB_DIST_DIR));
  if (config.TRUST_PROXY) (app.getHttpAdapter().getInstance() as { set: (k: string, v: unknown) => void }).set('trust proxy', 1);
}

/** The built web app: files as they are, and index.html for any other page address so the router can take over. */
function serveWebApp(app: NestExpressApplication, dir: string): void {
  app.useStaticAssets(dir, { index: false });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/') || req.path === '/api') return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(resolve(dir, 'index.html'));
  });
}
