import { ZodError } from 'zod';
import {
  LIMITS,
  addMemberSchema,
  createProjectSchema,
  createRequirementSchema,
  createReviewSchema,
  createTestCaseSchema,
  editRequirementSchema,
  editTestCaseSchema,
  loginSchema,
  paginationQuerySchema,
  pickErrorCode,
  registerSchema,
  requirementListQuerySchema,
  testCaseListQuerySchema,
  toFieldErrors,
  updateProjectSchema,
} from '../src';

const failure = (fn: () => unknown): ZodError => {
  try {
    fn();
  } catch (e) {
    if (e instanceof ZodError) return e;
    throw e;
  }
  throw new Error('expected a ZodError');
};
const R = '11111111-1111-4111-8111-111111111111';
const text = (n: number) => 'a'.repeat(n);

describe('auth', () => {
  const ok = { email: '  Ann@Example.COM ', password: 'Str0ng!pass', displayName: '  Ann ' };
  it('normalizes email and trims the display name', () => {
    expect(registerSchema.parse(ok)).toEqual({ email: 'ann@example.com', password: 'Str0ng!pass', displayName: 'Ann' });
  });
  it.each([
    ['too short', 'Aa1!aaa'],
    ['no uppercase', 'str0ng!pass'],
    ['no lowercase', 'STR0NG!PASS'],
    ['no digit', 'Strong!pass'],
    ['no symbol', 'Str0ngpass1'],
    ['too long', 'Aa1!' + text(LIMITS.password.max)],
  ])('rejects a weak password (%s) with WEAK_PASSWORD', (_n, password) => {
    const err = failure(() => registerSchema.parse({ ...ok, password }));
    expect(pickErrorCode(err)).toBe('WEAK_PASSWORD');
    expect(toFieldErrors(err)[0].path).toBe('password');
  });
  it('rejects a blank display name and a bad email with VALIDATION_FAILED', () => {
    expect(pickErrorCode(failure(() => registerSchema.parse({ ...ok, displayName: '   ' })))).toBe('VALIDATION_FAILED');
    expect(pickErrorCode(failure(() => registerSchema.parse({ ...ok, email: 'nope' })))).toBe('VALIDATION_FAILED');
  });
  it('login accepts any non-empty password (policy applies only to registration)', () => {
    expect(loginSchema.parse({ email: 'A@b.co', password: 'x' })).toEqual({ email: 'a@b.co', password: 'x' });
    expect(() => loginSchema.parse({ email: 'a@b.co', password: '' })).toThrow();
  });
});

describe('pagination', () => {
  it('applies defaults', () => {
    expect(paginationQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
  });
  it('coerces query strings', () => {
    expect(paginationQuerySchema.parse({ page: '3', pageSize: '50' })).toEqual({ page: 3, pageSize: 50 });
  });
  it.each(['101', '0', '-5'])('pageSize %s gives INVALID_PAGE_SIZE', (pageSize) => {
    expect(pickErrorCode(failure(() => paginationQuerySchema.parse({ pageSize })))).toBe('INVALID_PAGE_SIZE');
  });
  it('accepts the 100 boundary and rejects page 0', () => {
    expect(paginationQuerySchema.parse({ pageSize: '100' }).pageSize).toBe(100);
    expect(pickErrorCode(failure(() => paginationQuerySchema.parse({ page: '0' })))).toBe('VALIDATION_FAILED');
  });
});

describe('projects and members', () => {
  it('requires a non-blank project name within 200 characters', () => {
    expect(createProjectSchema.parse({ name: ' P ' }).name).toBe('P');
    expect(() => createProjectSchema.parse({ name: '  ' })).toThrow();
    expect(() => createProjectSchema.parse({ name: text(201) })).toThrow();
  });
  it('rejects an empty project update', () => {
    expect(() => updateProjectSchema.parse({})).toThrow();
    expect(updateProjectSchema.parse({ name: 'N' })).toEqual({ name: 'N' });
  });
  it('accepts 1-4 distinct roles', () => {
    expect(addMemberSchema.parse({ email: 'a@b.co', roles: ['owner', 'reviewer'] }).roles).toHaveLength(2);
  });
  it.each([[[]], [['owner', 'owner']], [['admin']]])('rejects invalid roles %j', (roles) => {
    expect(() => addMemberSchema.parse({ email: 'a@b.co', roles })).toThrow();
  });
});

describe('requirements', () => {
  const base = { title: ' Login lockout ', statement: 'Lock after 5 tries', criteria: [{ text: 'Locks after 5' }, { text: 'Unlocks after 15 min' }] };
  it('parses a valid create body and trims', () => {
    const out = createRequirementSchema.parse(base);
    expect(out.title).toBe('Login lockout');
    expect(out.criteria).toHaveLength(2);
  });
  it('requires at least one criterion and at most 30', () => {
    expect(() => createRequirementSchema.parse({ ...base, criteria: [] })).toThrow();
    const many = Array.from({ length: 31 }, (_v, i) => ({ text: `c${i}` }));
    expect(() => createRequirementSchema.parse({ ...base, criteria: many })).toThrow();
    expect(createRequirementSchema.parse({ ...base, criteria: many.slice(0, 30) }).criteria).toHaveLength(30);
  });
  it('rejects a client-supplied code on create (FR-REQ-008)', () => {
    expect(() => createRequirementSchema.parse({ ...base, criteria: [{ code: 'AC-01', text: 'x' }] })).toThrow();
  });
  it('flags a duplicate criterion by normalized text, at the second item', () => {
    const err = failure(() => createRequirementSchema.parse({ ...base, criteria: [{ text: 'Locks  after 5' }, { text: ' locks AFTER 5 ' }] }));
    expect(toFieldErrors(err)).toEqual([{ path: 'criteria[1].text', message: 'Duplicate criterion' }]);
  });
  it('enforces length limits', () => {
    expect(() => createRequirementSchema.parse({ ...base, title: text(201) })).toThrow();
    expect(() => createRequirementSchema.parse({ ...base, statement: text(5001) })).toThrow();
    expect(() => createRequirementSchema.parse({ ...base, criteria: [{ text: text(1001) }] })).toThrow();
    expect(createRequirementSchema.parse({ ...base, title: text(200), statement: text(5000) })).toBeTruthy();
  });
  it('blank title or statement is rejected', () => {
    expect(() => createRequirementSchema.parse({ ...base, title: '   ' })).toThrow();
    expect(() => createRequirementSchema.parse({ ...base, statement: '' })).toThrow();
  });

  const edit = { expectedVersion: 1, title: 'T', statement: 'S', criteria: [{ code: 'AC-01', text: 'a' }, { text: 'new' }] };
  it('edit accepts kept codes and new items', () => {
    expect(editRequirementSchema.parse(edit).criteria[0].code).toBe('AC-01');
  });
  it('edit requires expectedVersion >= 1', () => {
    expect(() => editRequirementSchema.parse({ ...edit, expectedVersion: 0 })).toThrow();
    const { expectedVersion: _drop, ...without } = edit;
    expect(() => editRequirementSchema.parse(without)).toThrow();
  });
  it('edit rejects malformed and repeated codes', () => {
    expect(() => editRequirementSchema.parse({ ...edit, criteria: [{ code: 'AC-1', text: 'a' }] })).toThrow();
    const err = failure(() =>
      editRequirementSchema.parse({ ...edit, criteria: [{ code: 'AC-01', text: 'a' }, { code: 'AC-01', text: 'b' }] }),
    );
    expect(toFieldErrors(err)).toEqual([{ path: 'criteria[1].code', message: 'Duplicate code' }]);
  });
  it('edit rejects duplicate texts', () => {
    expect(() => editRequirementSchema.parse({ ...edit, criteria: [{ code: 'AC-01', text: 'Same' }, { text: 'same' }] })).toThrow();
  });
  it('list query coerces booleans and validates status', () => {
    const q = requirementListQuerySchema.parse({ search: ' log ', status: 'active', hasStaleTests: 'true', page: '2' });
    expect(q).toEqual({ search: 'log', status: 'active', hasStaleTests: true, page: 2, pageSize: 20 });
    expect(() => requirementListQuerySchema.parse({ status: 'weird' })).toThrow();
    expect(() => requirementListQuerySchema.parse({ hasStaleTests: 'yes' })).toThrow();
  });
});

describe('test cases', () => {
  const step = { action: 'Enter wrong password 5 times', expected: 'Account locked' };
  const base = { title: 'Lockout', steps: [step], expectedResult: 'Locked for 15 minutes', links: [{ requirementId: R, criterionCode: 'AC-01' }] };
  it('parses a valid create body; links default to []', () => {
    expect(createTestCaseSchema.parse(base).links).toHaveLength(1);
    expect(createTestCaseSchema.parse({ ...base, links: undefined }).links).toEqual([]);
  });
  it('a link with no code means the whole requirement (null)', () => {
    expect(createTestCaseSchema.parse({ ...base, links: [{ requirementId: R }] }).links[0].criterionCode).toBeNull();
  });
  it('requires 1-50 steps with non-blank text', () => {
    expect(() => createTestCaseSchema.parse({ ...base, steps: [] })).toThrow();
    expect(() => createTestCaseSchema.parse({ ...base, steps: Array.from({ length: 51 }, () => step) })).toThrow();
    expect(() => createTestCaseSchema.parse({ ...base, steps: [{ action: ' ', expected: 'x' }] })).toThrow();
    expect(createTestCaseSchema.parse({ ...base, steps: Array.from({ length: 50 }, () => step) }).steps).toHaveLength(50);
  });
  it('rejects duplicate links, bad uuids and bad codes', () => {
    const dup = { requirementId: R, criterionCode: 'AC-01' };
    expect(toFieldErrors(failure(() => createTestCaseSchema.parse({ ...base, links: [dup, dup] })))[0].path).toBe('links[1]');
    expect(() => createTestCaseSchema.parse({ ...base, links: [{ requirementId: 'nope' }] })).toThrow();
    expect(() => createTestCaseSchema.parse({ ...base, links: [{ requirementId: R, criterionCode: 'AC-1' }] })).toThrow();
  });
  it('same requirement with different codes (and whole-requirement) is allowed', () => {
    const links = [{ requirementId: R, criterionCode: 'AC-01' }, { requirementId: R, criterionCode: 'AC-02' }, { requirementId: R, criterionCode: null }];
    expect(createTestCaseSchema.parse({ ...base, links }).links).toHaveLength(3);
  });
  it('edit needs expectedVersion; links stay undefined when omitted (copy semantics)', () => {
    const { links: _l, ...noLinks } = base;
    expect(editTestCaseSchema.parse({ ...noLinks, expectedVersion: 2 }).links).toBeUndefined();
    expect(() => editTestCaseSchema.parse({ ...noLinks })).toThrow();
  });
  it('enforces text limits', () => {
    expect(() => createTestCaseSchema.parse({ ...base, title: text(201) })).toThrow();
    expect(() => createTestCaseSchema.parse({ ...base, expectedResult: text(2001) })).toThrow();
    expect(() => createTestCaseSchema.parse({ ...base, preconditions: text(2001) })).toThrow();
  });
  it('list query validates status, lifecycle, requirementId and stale', () => {
    const q = testCaseListQuerySchema.parse({ status: 'draft', lifecycle: 'active', requirementId: R, stale: 'false' });
    expect(q).toMatchObject({ status: 'draft', lifecycle: 'active', requirementId: R, stale: false });
    expect(() => testCaseListQuerySchema.parse({ status: 'pending' })).toThrow();
    expect(() => testCaseListQuerySchema.parse({ requirementId: 'x' })).toThrow();
  });
});

describe('reviews', () => {
  it('approve works with or without feedback', () => {
    expect(createReviewSchema.parse({ decision: 'approved' })).toEqual({ decision: 'approved' });
    expect(createReviewSchema.parse({ decision: 'approved', feedback: ' ok ' }).feedback).toBe('ok');
  });
  it('reject requires non-blank feedback', () => {
    expect(() => createReviewSchema.parse({ decision: 'rejected' })).toThrow();
    expect(() => createReviewSchema.parse({ decision: 'rejected', feedback: '   ' })).toThrow();
    expect(createReviewSchema.parse({ decision: 'rejected', feedback: 'Missing negative case' }).feedback).toBe('Missing negative case');
  });
  it('reports the feedback field path and VALIDATION_FAILED', () => {
    const err = failure(() => createReviewSchema.parse({ decision: 'rejected' }));
    expect(pickErrorCode(err)).toBe('VALIDATION_FAILED');
    expect(toFieldErrors(err)[0].path).toBe('feedback');
  });
  it('limits feedback to 2000 characters and rejects unknown decisions', () => {
    expect(() => createReviewSchema.parse({ decision: 'rejected', feedback: text(2001) })).toThrow();
    expect(() => createReviewSchema.parse({ decision: 'maybe' })).toThrow();
  });
});
