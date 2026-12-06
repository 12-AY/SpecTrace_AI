import { BadRequestException, ForbiddenException, HttpException, InternalServerErrorException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createRequirementSchema, paginationQuerySchema, registerSchema } from '@spectrace/shared';
import { ZodError } from 'zod';
import { DomainError } from '../../src/core/errors/domain-error';
import { isOpenFlagViolation, isBackstopViolation, uniqueViolationCode } from '../../src/core/errors/prisma-errors';
import { toErrorResponse } from '../../src/core/errors/to-error-response';

const known = (code: string, meta?: Record<string, unknown>, message = 'db error') =>
  new Prisma.PrismaClientKnownRequestError(message, { code, clientVersion: 'test', meta });

describe('toErrorResponse: domain and validation errors', () => {
  it('maps a DomainError to its catalogue status and body', () => {
    const r = toErrorResponse(new DomainError('STALE_EDIT'));
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ statusCode: 409, code: 'STALE_EDIT' });
    expect(r.isServerFault).toBe(false);
  });
  it('keeps a custom message and field errors', () => {
    const r = toErrorResponse(new DomainError('VALIDATION_FAILED', 'Bad', [{ path: 'title', message: 'Required' }]));
    expect(r.body).toEqual({ statusCode: 400, code: 'VALIDATION_FAILED', message: 'Bad', errors: [{ path: 'title', message: 'Required' }] });
  });
  it('omits errors when the list is empty', () => {
    expect(toErrorResponse(new DomainError('NOT_FOUND', undefined, [])).body).not.toHaveProperty('errors');
  });
  it('maps a raw ZodError and picks WEAK_PASSWORD', () => {
    const weak = registerSchema.safeParse({ email: 'a@b.co', password: 'weak', displayName: 'A' });
    const r = toErrorResponse((weak as { error: ZodError }).error);
    expect(r.body.code).toBe('WEAK_PASSWORD');
    expect(r.status).toBe(400);
    expect(r.body.errors?.[0].path).toBe('password');
  });
  it('maps pageSize problems to INVALID_PAGE_SIZE', () => {
    const bad = paginationQuerySchema.safeParse({ pageSize: '500' });
    expect(toErrorResponse((bad as { error: ZodError }).error).body.code).toBe('INVALID_PAGE_SIZE');
  });
  it('reports nested field paths', () => {
    const bad = createRequirementSchema.safeParse({ title: 'T', statement: 'S', criteria: [{ text: 'a' }, { text: 'A' }] });
    expect(toErrorResponse((bad as { error: ZodError }).error).body.errors).toEqual([{ path: 'criteria[1].text', message: 'Duplicate criterion' }]);
  });
});

describe('toErrorResponse: HTTP exceptions and parser errors', () => {
  it.each([
    [new UnauthorizedException(), 401, 'UNAUTHENTICATED'],
    [new ForbiddenException(), 403, 'FORBIDDEN_ROLE'],
    [new NotFoundException(), 404, 'NOT_FOUND'],
    [new BadRequestException('x'), 400, 'VALIDATION_FAILED'],
    [new HttpException('slow down', 429), 429, 'RATE_LIMITED'],
  ] as const)('%s', (ex, status, code) => {
    const r = toErrorResponse(ex);
    expect(r.status).toBe(status);
    expect(r.body.code).toBe(code);
    expect(r.isServerFault).toBe(false);
  });
  it('treats 5xx HttpExceptions as server faults with a generic message', () => {
    const r = toErrorResponse(new InternalServerErrorException('db password is hunter2'));
    expect(r.status).toBe(500);
    expect(r.body.message).toBe('Something went wrong');
    expect(r.isServerFault).toBe(true);
  });
  it('maps body-parser failures to 400 VALIDATION_FAILED', () => {
    const r = toErrorResponse(Object.assign(new SyntaxError('Unexpected token'), { status: 400, type: 'entity.parse.failed' }));
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: 'VALIDATION_FAILED', message: 'Malformed request body' });
    const big = toErrorResponse(Object.assign(new Error('too big'), { status: 413, type: 'entity.too.large' }));
    expect(big.body.message).toBe('Request body too large');
  });
});

describe('toErrorResponse: unknown errors never leak (NFR-SEC-003)', () => {
  it('returns a generic 500 and flags it as a server fault', () => {
    const r = toErrorResponse(new Error('SELECT * FROM users WHERE password=...'));
    expect(r.status).toBe(500);
    expect(r.body).toEqual({ statusCode: 500, code: 'INTERNAL_ERROR', message: 'Something went wrong' });
    expect(r.isServerFault).toBe(true);
  });
  it('handles throwing non-errors', () => {
    expect(toErrorResponse('a string').body.code).toBe('INTERNAL_ERROR');
    expect(toErrorResponse(undefined).status).toBe(500);
    expect(toErrorResponse(null).status).toBe(500);
  });
});

describe('Prisma error mapping (column lists, as reported for model queries)', () => {
  it.each([
    [['email'], 'EMAIL_TAKEN'],
    [['project_id', 'title_key'], 'DUPLICATE_TITLE'],
    [['project_id', 'user_id'], 'ALREADY_MEMBER'],
    [['test_case_version_id'], 'ALREADY_REVIEWED'],
    [['project_id', 'test_case_version_id'], 'ALREADY_REVIEWED'],
    [['target_requirement_version_id', 'type', 'active_marker'], 'JOB_ALREADY_ACTIVE'],
  ])('P2002 on %j gives %s', (target, code) => {
    const r = toErrorResponse(known('P2002', { target }));
    expect(r.body.code).toBe(code);
    expect(r.status).toBe(409);
  });
  it('an unmapped unique violation is a server fault, not a 409', () => {
    expect(uniqueViolationCode(known('P2002', { target: ['something_else'] }))).toBeNull();
    expect(toErrorResponse(known('P2002', { target: ['something_else'] })).status).toBe(500);
  });
  it('maps P2003 to INVALID_REFERENCE and P2025 to NOT_FOUND', () => {
    expect(toErrorResponse(known('P2003')).body.code).toBe('INVALID_REFERENCE');
    expect(toErrorResponse(known('P2025')).body.code).toBe('NOT_FOUND');
  });
});

describe('Prisma error mapping (raw queries report only `Key (columns)=(values)`)', () => {
  const raw = (columns: string) =>
    known('P2010', { code: '23505', message: `Key (${columns})=(secret-value, 1) already exists.` }, 'Raw query failed');
  it.each([
    ['email', 'EMAIL_TAKEN'],
    ['project_id, title_key', 'DUPLICATE_TITLE'],
    ['project_id, user_id', 'ALREADY_MEMBER'],
    ['test_case_version_id', 'ALREADY_REVIEWED'],
    ['target_requirement_version_id, type, active_marker', 'JOB_ALREADY_ACTIVE'],
  ])('Key (%s) gives %s', (columns, code) => {
    expect(uniqueViolationCode(raw(columns))).toBe(code);
  });
  it('never forwards the offending values to the client', () => {
    const r = toErrorResponse(raw('email'));
    expect(JSON.stringify(r.body)).not.toContain('secret-value');
  });
  it('still understands a constraint name when one is present', () => {
    const named = known('P2010', { code: '23505', message: 'duplicate key value violates unique constraint "users_email_key"' }, 'Raw query failed');
    expect(uniqueViolationCode(named)).toBe('EMAIL_TAKEN');
  });
  it('detects the open-flag constraint so the flag service can retry', () => {
    expect(isOpenFlagViolation(raw('test_case_version_id, requirement_id, open_marker'))).toBe(true);
    expect(isOpenFlagViolation(known('P2002', { target: ['test_case_version_id', 'requirement_id', 'open_marker'] }))).toBe(true);
    expect(isOpenFlagViolation(raw('email'))).toBe(false);
  });
});

describe('backstop (ST001) detection', () => {
  it('recognises ST001 in the message or in meta', () => {
    expect(isBackstopViolation(new Error('ERROR: UPDATE on requirement_version is forbidden (SQLSTATE ST001)'))).toBe(true);
    // A failure at COMMIT carries only the message text, which every trigger prefixes with "ST001:".
    expect(isBackstopViolation(new Error('Error in connector: Error querying the database: ERROR: ST001: review without matching status change'))).toBe(true);
    expect(isBackstopViolation(known('P2010', { code: 'ST001', message: 'x' }, 'Raw query failed'))).toBe(true);
    expect(isBackstopViolation(new Error('ordinary'))).toBe(false);
    expect(isBackstopViolation(undefined)).toBe(false);
  });
  it('maps to a logged 500', () => {
    const r = toErrorResponse(new Error('code ST001: only status may change'));
    expect(r.status).toBe(500);
    expect(r.isServerFault).toBe(true);
  });
});
