import type { INestApplication } from '@nestjs/common';
import { AppConfig, CONFIG } from './core/config/env';
import { AppLogger } from './core/logging/app-logger';

/** Shared by main.ts and the test app so both run the same HTTP configuration. */
export function configureApp(app: INestApplication): void {
  const config = app.get<AppConfig>(CONFIG);
  app.useLogger(app.get(AppLogger));
  app.setGlobalPrefix('api');
  app.enableCors({ origin: config.WEB_ORIGIN, credentials: true });
}
