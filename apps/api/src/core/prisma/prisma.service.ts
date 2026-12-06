import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { AppConfig, CONFIG } from '../config/env';

export type Tx = Prisma.TransactionClient;

/** Interactive transaction settings (docs/PLATFORM_ERD.md section 13). */
export const TX_OPTIONS = { timeout: 10_000, maxWait: 5_000 } as const;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor(@Inject(CONFIG) config: AppConfig) {
    super({ datasourceUrl: config.DATABASE_URL });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  /** The only way services open a transaction, so settings stay uniform. */
  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.$transaction(fn, TX_OPTIONS);
  }
}
