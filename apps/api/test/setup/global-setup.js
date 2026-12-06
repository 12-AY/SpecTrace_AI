// Applies every migration (including the hand-written CHECK and trigger
// migrations) to the test database. Never uses `prisma db push`.
const { execSync } = require('node:child_process');
const path = require('node:path');

module.exports = async () => {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error('TEST_DATABASE_URL is not set. Point it at a throwaway Postgres 16 database.');
  }
  // `migrate deploy` never touches the shadow database, but Prisma insists the URL differs from the main one.
  const shadow = url.replace(/\/([^/?]+)(\?|$)/, '/$1_shadow$2');
  const apiDir = path.resolve(__dirname, '..', '..');
  const prisma = path.resolve(apiDir, '..', '..', 'node_modules', '.bin', process.platform === 'win32' ? 'prisma.cmd' : 'prisma');
  execSync(`"${prisma}" migrate deploy`, {
    cwd: apiDir,
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: url, SHADOW_DATABASE_URL: shadow, PRISMA_HIDE_UPDATE_MESSAGE: '1' },
  });
};
