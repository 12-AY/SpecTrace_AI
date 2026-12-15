import { Inject, Injectable, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { AppConfig, CONFIG } from '../config/env';

export type Tx = Prisma.TransactionClient;

/** Interactive transaction settings (docs/PLATFORM_ERD.md section 13). */
export const TX_OPTIONS = { timeout: 10_000, maxWait: 5_000 } as const;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnApplicationShutdown {
  constructor(@Inject(CONFIG) config: AppConfig) {
    super({ datasourceUrl: config.DATABASE_URL });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  /** After every onModuleDestroy, so the AI job runner has stopped writing before the connection closes. */
  async onApplicationShutdown(): Promise<void> {
    await this.$disconnect();
  }

  /**
   * One consistent, read-only snapshot for a set of queries (the dashboard, P1 plan C-13). At the default READ COMMITTED
   * each statement sees its own snapshot, so figures from different statements could disagree; REPEATABLE READ gives them one.
   */
  readSnapshot<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        return fn(tx);
      },
      { ...TX_OPTIONS, isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  /** The only way services open a transaction, so settings stay uniform. */
  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.$transaction(fn, TX_OPTIONS);
  }
}
