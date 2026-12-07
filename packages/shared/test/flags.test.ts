import { AUDIT_ACTION_ENTITY, LIMITS, auditEventListQuerySchema, impactFlagListQuerySchema, resolveImpactFlagSchema } from '../src';

const ID = '00000000-0000-4000-8000-000000000001';

describe('impact flag list query (route 35)', () => {
  it('accepts each filter and rejects decision together with status=open', () => {
    expect(impactFlagListQuerySchema.parse({ status: 'open' }).status).toBe('open');
    expect(impactFlagListQuerySchema.parse({ decision: 'needs_update' }).decision).toBe('needs_update');
    expect(impactFlagListQuerySchema.parse({ requirementId: ID, testCaseId: ID }).testCaseId).toBe(ID);
    expect(impactFlagListQuerySchema.parse({ status: 'resolved', decision: 'obsolete' }).status).toBe('resolved');
    expect(impactFlagListQuerySchema.safeParse({ status: 'open', decision: 'obsolete' }).success).toBe(false);
  });
  it('rejects an unknown status, a malformed id and a page size outside 1..100', () => {
    expect(impactFlagListQuerySchema.safeParse({ status: 'closed' }).success).toBe(false);
    expect(impactFlagListQuerySchema.safeParse({ requirementId: 'nope' }).success).toBe(false);
    expect(impactFlagListQuerySchema.safeParse({ pageSize: 101 }).success).toBe(false);
  });
});

describe('resolve impact flag (route 37)', () => {
  it('requires a non-blank note for needs_update and obsolete', () => {
    for (const decision of ['needs_update', 'obsolete'] as const) {
      expect(resolveImpactFlagSchema.safeParse({ decision, expectedToVersion: 2 }).success).toBe(false);
      expect(resolveImpactFlagSchema.safeParse({ decision, note: '   ', expectedToVersion: 2 }).success).toBe(false);
      expect(resolveImpactFlagSchema.safeParse({ decision, note: 'Rewrite step 2', expectedToVersion: 2 }).success).toBe(true);
    }
  });
  it('accepts still_valid without a note and turns a blank note into no note', () => {
    expect(resolveImpactFlagSchema.parse({ decision: 'still_valid', expectedToVersion: 2 }).note).toBeUndefined();
    expect(resolveImpactFlagSchema.parse({ decision: 'still_valid', note: '   ', expectedToVersion: 2 }).note).toBeUndefined();
    expect(resolveImpactFlagSchema.parse({ decision: 'still_valid', note: ' fine ', expectedToVersion: 2 }).note).toBe('fine');
  });
  it('rejects a note over the limit, an unknown decision and a missing or invalid expectedToVersion', () => {
    expect(resolveImpactFlagSchema.safeParse({ decision: 'needs_update', note: 'x'.repeat(LIMITS.flagNote.max + 1), expectedToVersion: 2 }).success).toBe(false);
    expect(resolveImpactFlagSchema.safeParse({ decision: 'maybe', note: 'x', expectedToVersion: 2 }).success).toBe(false);
    expect(resolveImpactFlagSchema.safeParse({ decision: 'still_valid' }).success).toBe(false);
    expect(resolveImpactFlagSchema.safeParse({ decision: 'still_valid', expectedToVersion: 1 }).success).toBe(false);
    expect(resolveImpactFlagSchema.safeParse({ decision: 'still_valid', expectedToVersion: 2.5 }).success).toBe(false);
  });
});

describe('audit list query (route 43)', () => {
  it('accepts an entity type and id, and rejects an unknown type or a malformed id', () => {
    expect(auditEventListQuerySchema.parse({ entityType: 'requirement', entityId: ID }).entityType).toBe('requirement');
    expect(auditEventListQuerySchema.safeParse({ entityType: 'spaceship' }).success).toBe(false);
    expect(auditEventListQuerySchema.safeParse({ entityId: '123' }).success).toBe(false);
  });
});

describe('audit action catalogue', () => {
  it('maps test_link.advanced to test_link', () => {
    expect(AUDIT_ACTION_ENTITY['test_link.advanced']).toBe('test_link');
  });
});
