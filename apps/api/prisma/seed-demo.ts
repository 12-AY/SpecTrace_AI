import { resolve } from 'node:path';
import { config as loadDotenv } from 'dotenv';
loadDotenv({ path: resolve(__dirname, '..', '..', '..', '.env') });
import { PrismaClient } from '@prisma/client';
import { runSeed } from '../src/seed/seed';
import { makeDemoVariant } from '../src/seed/demo-variant';

/**
 * Fills a deployed database with a demo project, once. Does nothing if there are users already, so it is safe to run on
 * every start. Needs SEED_DEMO_PASSWORD (12+ characters): the default password is written in the repository.
 */
async function main() {
  const prisma = new PrismaClient();
  try {
    if (process.env.DEMO_SEED !== 'true') return console.log('Demo seed skipped: DEMO_SEED is not true.');
    if (await prisma.user.count()) return console.log('Demo seed skipped: the database already has users.');
    const password = process.env.SEED_DEMO_PASSWORD;
    if (!password || password.length < 12) throw new Error('Set SEED_DEMO_PASSWORD to at least 12 characters for the demo seed.');
    console.log('Demo seed done:', await runSeed(prisma, { password, allowProduction: true, variant: makeDemoVariant() }));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
