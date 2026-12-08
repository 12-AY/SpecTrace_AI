import { execSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** Truncates the E2E database and loads the demo seed. Never call it against a database you care about. Users keep their fixed ids, so sessions stay valid. */
export function reseed() {
  execSync('npm run db:reseed -w @spectrace/api', { cwd: root, stdio: 'pipe', env: { ...process.env, NODE_ENV: 'test' } });
}
