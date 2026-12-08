import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildOpenApi } from './build';

/** `npm run openapi -w @spectrace/api` writes docs/openapi.json. A test fails if the committed file is stale. */
export const OPENAPI_PATH = join(__dirname, '..', '..', '..', '..', 'docs', 'openapi.json');
export const render = () => JSON.stringify(buildOpenApi(), null, 2) + '\n';

if (require.main === module) {
  writeFileSync(OPENAPI_PATH, render());
  console.log(`wrote ${OPENAPI_PATH}`);
}
