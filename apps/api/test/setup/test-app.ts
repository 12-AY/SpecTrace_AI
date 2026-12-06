import type { INestApplication, Type } from '@nestjs/common';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { AuditModule } from '../../src/audit/audit.module';
import { AuthModule } from '../../src/auth/auth.module';
import { AuthzModule } from '../../src/authz/authz.module';
import { CoreModule } from '../../src/core/core.module';

type Configure = (builder: TestingModuleBuilder) => TestingModuleBuilder;

async function build(builder: TestingModuleBuilder, configure?: Configure): Promise<INestApplication> {
  const moduleRef = await (configure ? configure(builder) : builder).compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  return app;
}

/** The real application, configured exactly as in main.ts. `configure` can override providers (e.g. the clock). */
export function createTestApp(configure?: Configure): Promise<INestApplication> {
  return build(Test.createTestingModule({ imports: [AppModule] }), configure);
}

/** Core, audit, auth and the global guards plus extra probe controllers, for testing cross-cutting behaviour in isolation. */
export function createProbeApp(controllers: Type<unknown>[], configure?: Configure): Promise<INestApplication> {
  return build(Test.createTestingModule({ imports: [CoreModule, AuditModule, AuthModule, AuthzModule], controllers }), configure);
}
