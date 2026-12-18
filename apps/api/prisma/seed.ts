import { resolve } from 'node:path';
import { config as loadDotenv } from 'dotenv';
loadDotenv({ path: resolve(__dirname, '..', '..', '..', '.env') });
import { PrismaClient } from '@prisma/client';
import { runSeed, SeedRefusedError } from '../src/seed/seed';

async function main() {
  const prisma = new PrismaClient();
  try {
    const summary = await runSeed(prisma);
    console.log('Seeded:', summary);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err instanceof SeedRefusedError ? err.message : err);
  process.exit(1);
});
