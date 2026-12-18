// Runs the Prisma CLI with the repository's root .env loaded, so `cp .env.example .env` at the root is enough
// (Prisma itself only reads a .env next to the schema or the package, not the workspace root).
// Variables already set in the environment win, so CI and Render are unaffected.
const { resolve, dirname, join } = require('node:path');
const { spawnSync } = require('node:child_process');
require('dotenv').config({ path: resolve(__dirname, '..', '..', '..', '.env') });
const cli = join(dirname(require.resolve('prisma/package.json')), 'build', 'index.js');
const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], { stdio: 'inherit', env: process.env });
process.exit(result.status ?? 1);
