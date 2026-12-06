import { Global, MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { AppConfig, CONFIG, loadConfig } from './config/env';
import { AllExceptionsFilter } from './errors/all-exceptions.filter';
import { AppLogger } from './logging/app-logger';
import { httpLogMiddleware, requestIdMiddleware } from './logging/request-id.middleware';
import { PrismaService } from './prisma/prisma.service';

@Global()
@Module({
  providers: [
    { provide: CONFIG, useFactory: (): AppConfig => loadConfig() },
    { provide: AppLogger, useFactory: () => new AppLogger() },
    PrismaService,
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
  exports: [CONFIG, AppLogger, PrismaService],
})
export class CoreModule implements NestModule {
  constructor(private readonly logger: AppLogger) {}

  /** Request id and access logging apply to every app that includes the core module. */
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(requestIdMiddleware, httpLogMiddleware(this.logger)).forRoutes('*');
  }
}
