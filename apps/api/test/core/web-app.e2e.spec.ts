import type { INestApplication } from '@nestjs/common';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestApp } from '../setup/test-app';
import { raw } from '../setup/http';

describe('the API serving the built web app (WEB_DIST_DIR)', () => {
  let app: INestApplication;
  let dir: string;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'web-dist-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>SpecTrace AI</title><div id="root"></div>');
    writeFileSync(join(dir, 'assets', 'app.js'), 'console.log(1)');
    process.env.WEB_DIST_DIR = dir;
    app = await createTestApp();
  });
  afterAll(async () => {
    delete process.env.WEB_DIST_DIR;
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('serves files from the build folder', async () => {
    const res = await raw(app).get('/assets/app.js');
    expect(res.status).toBe(200);
    expect(res.text).toContain('console.log');
  });

  it.each(['/', '/login', '/projects/abc/requirements', '/projects/abc/ai-jobs/xyz'])('serves index.html for the page address %s', async (path) => {
    const res = await raw(app).get(path);
    expect(res.status).toBe(200);
    expect(res.text).toContain('<div id="root">');
    expect(res.headers['cache-control']).toBe('no-cache');
  });

  it('leaves the API alone: health answers, and an unknown API path is still a JSON 404', async () => {
    expect((await raw(app).get('/api/health')).body).toEqual({ status: 'ok' });
    const missing = await raw(app).get('/api/no-such-route');
    expect(missing.status).toBe(404);
    expect(missing.headers['content-type']).toMatch(/json/);
  });

  it('does not turn other methods into the page', async () => {
    expect((await raw(app).post('/login')).status).toBe(404);
  });
});
