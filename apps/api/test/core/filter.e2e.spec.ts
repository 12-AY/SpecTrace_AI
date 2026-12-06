import { Body, Controller, Get, NotFoundException, Post } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { createReviewSchema } from '@spectrace/shared';
import request from 'supertest';
import { Public } from '../../src/authz/decorators/markers';
import { DomainError } from '../../src/core/errors/domain-error';
import { ZodValidationPipe } from '../../src/core/validation/zod-validation.pipe';
import { api } from '../setup/http';
import { createProbeApp } from '../setup/test-app';

/** Public so these tests exercise the error filter, not the session guard. */
@Public()
@Controller('probe')
class ProbeController {
  @Get('domain') domain() { throw new DomainError('SELF_REVIEW'); }
  @Get('http-404') http404() { throw new NotFoundException(); }
  @Get('boom') boom() { throw new Error('connection string postgresql://u:secretpw@db/x'); }
  @Post('review') review(@Body(new ZodValidationPipe(createReviewSchema)) body: unknown) { return body; }
}

describe('global error handling over HTTP', () => {
  let app: INestApplication;
  beforeAll(async () => { app = await createProbeApp([ProbeController]); });
  afterAll(async () => { await app.close(); });

  it('returns the uniform body for a DomainError', async () => {
    const res = await request(app.getHttpServer()).get('/api/probe/domain').expect(403);
    expect(res.body).toEqual({ statusCode: 403, code: 'SELF_REVIEW', message: 'You cannot review your own work' });
  });
  it('maps framework 404s and unknown routes to NOT_FOUND', async () => {
    expect((await request(app.getHttpServer()).get('/api/probe/http-404').expect(404)).body.code).toBe('NOT_FOUND');
    expect((await request(app.getHttpServer()).get('/api/no-such-route').expect(404)).body.code).toBe('NOT_FOUND');
  });
  it('hides unknown errors behind a generic 500', async () => {
    const res = await request(app.getHttpServer()).get('/api/probe/boom').expect(500);
    expect(res.body).toEqual({ statusCode: 500, code: 'INTERNAL_ERROR', message: 'Something went wrong' });
    expect(JSON.stringify(res.body)).not.toContain('secretpw');
  });
  it('validates bodies with the shared schema and returns field errors', async () => {
    const res = await api(app).post('/api/probe/review').send({ decision: 'rejected' }).expect(400);
    expect(res.body).toMatchObject({ statusCode: 400, code: 'VALIDATION_FAILED', message: 'Validation failed' });
    expect(res.body.errors).toEqual([{ path: 'feedback', message: 'Required' }]);
  });
  it('passes the parsed (trimmed) value through on success', async () => {
    const res = await api(app).post('/api/probe/review').send({ decision: 'approved', feedback: '  fine  ' }).expect(201);
    expect(res.body).toEqual({ decision: 'approved', feedback: 'fine' });
  });
  it('returns the uniform body for malformed JSON', async () => {
    const res = await api(app).post('/api/probe/review').set('Content-Type', 'application/json').send('{"broken"').expect(400);
    expect(res.body).toMatchObject({ statusCode: 400, code: 'VALIDATION_FAILED' });
  });
  it('echoes a safe x-request-id and generates one otherwise', async () => {
    const echoed = await request(app.getHttpServer()).get('/api/probe/domain').set('x-request-id', 'req-abc_1');
    expect(echoed.headers['x-request-id']).toBe('req-abc_1');
    const generated = await request(app.getHttpServer()).get('/api/probe/domain').set('x-request-id', 'bad id with spaces');
    expect(generated.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });
  it('sets CORS for the configured origin with credentials', async () => {
    const res = await request(app.getHttpServer()).get('/api/probe/domain').set('Origin', 'http://localhost:5173');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });
});

describe('the real application', () => {
  it('serves /api/health with a request id and logs the request as one JSON line', async () => {
    const { createTestApp } = await import('../setup/test-app');
    const lines: string[] = [];
    const spy = jest.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => {
      lines.push(String(chunk));
      return true;
    });
    const app = await createTestApp();
    try {
      const res = await request(app.getHttpServer()).get('/api/health').set('x-request-id', 'health-1').expect(200);
      expect(res.body).toEqual({ status: 'ok' });
      expect(res.headers['x-request-id']).toBe('health-1');
    } finally {
      spy.mockRestore();
      await app.close();
    }
    const logged = lines.flatMap((l) => l.split('\n')).filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));
    const access = logged.find((l) => l.msg === 'request' && l.requestId === 'health-1');
    expect(access).toMatchObject({ level: 'info', method: 'GET', status: 200 });
    expect(access.route).toContain('/health');
  });
});
