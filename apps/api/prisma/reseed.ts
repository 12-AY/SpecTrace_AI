import { resolve } from 'node:path';
import { config as loadDotenv } from 'dotenv';
loadDotenv({ path: resolve(__dirname, '..', '..', '..', '.env') });
import { PrismaClient } from '@prisma/client';
import { runSeed } from '../src/seed/seed';

/** Empties every table except Prisma's bookkeeping, then loads the demo seed. For the E2E database; refuses to run in production (the seed does). */
async function main() {
  const prisma = new PrismaClient();
  try {
    if (process.env.NODE_ENV === 'production') throw new Error('Refusing to reseed: NODE_ENV is production.');
    const tables = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
    console.log('Reseeded:', await runSeed(prisma));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
