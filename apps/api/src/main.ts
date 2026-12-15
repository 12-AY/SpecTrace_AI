import 'reflect-metadata';
import { resolve } from 'node:path';
import { config as loadDotenv } from 'dotenv';
import { NestFactory } from '@nestjs/core';
import { RecoveryService } from './ai/recovery.service';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { CONFIG, type AppConfig } from './core/config/env';

loadDotenv({ path: resolve(__dirname, '..', '..', '..', '.env') });

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  configureApp(app);
  app.enableShutdownHooks();
  const config = app.get<AppConfig>(CONFIG);
  await app.init();
  // Jobs interrupted by the last shutdown, before any new request arrives.
  if (config.AI_RUNNER === 'in-process') await app.get(RecoveryService).recoverAtBoot();
  await app.listen(config.PORT);
}
bootstrap();
