import type { INestApplication } from '@nestjs/common';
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
  if (config.TRUST_PROXY) (app.getHttpAdapter().getInstance() as { set: (k: string, v: unknown) => void }).set('trust proxy', 1);
}
