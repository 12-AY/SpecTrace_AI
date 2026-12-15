import {
  JOB_ERROR_CODES,
  JOB_ERROR_MESSAGES,
  aiJobListQuerySchema,
  analysisResultSchema,
  createGenerationJobSchema,
  generationOutputSchema,
  generationResultSchema,
} from '../src';

const uuid = '11111111-1111-4111-8111-111111111111';
const draft = { title: 'T', preconditions: null, steps: [{ action: 'a', expected: 'e' }], expectedResult: 'r', criteria: ['AC-01'] };

describe('AI job schemas', () => {
  it('createGenerationJobSchema accepts 1 and 10 and rejects 0, 11, 2.5, a string and extra keys', () => {
    for (const count of [1, 10]) expect(createGenerationJobSchema.safeParse({ count }).success).toBe(true);
    for (const body of [{ count: 0 }, { count: 11 }, { count: 2.5 }, { count: '3' }, {}, { count: 3, extra: 1 }]) {
      expect(createGenerationJobSchema.safeParse(body).success).toBe(false);
    }
  });

  it('aiJobListQuerySchema accepts status, type and requirementId and rejects unknown values', () => {
    expect(aiJobListQuerySchema.safeParse({ status: 'failed', type: 'generation', requirementId: uuid }).success).toBe(true);
    for (const q of [{ status: 'done' }, { type: 'other' }, { requirementId: 'x' }]) expect(aiJobListQuerySchema.safeParse(q).success).toBe(false);
  });

  it('analysisResultSchema accepts the seeded analysis result', () => {
    const seeded = { findings: [{ criterion: 'AC-04', issue: 'No test covers administrator unlock' }], droppedCodes: [] };
    expect(analysisResultSchema.safeParse(seeded).success).toBe(true);
  });

  it('generationResultSchema requires versionIds and rejects the legacy {drafts: 2} shape', () => {
    const result = { requested: 2, versionIds: [uuid], testCaseIds: [uuid], droppedDrafts: 0, droppedCodes: [] };
    expect(generationResultSchema.safeParse(result).success).toBe(true);
    expect(generationResultSchema.safeParse({ ...result, versionIds: undefined }).success).toBe(false);
    expect(generationResultSchema.safeParse({ drafts: 2 }).success).toBe(false);
  });

  it('generationOutputSchema(3) rejects 4 drafts and a draft with no steps or no cited code', () => {
    const schema = generationOutputSchema(3);
    expect(schema.safeParse({ drafts: [draft, draft, draft] }).success).toBe(true);
    for (const drafts of [[draft, draft, draft, draft], [], [{ ...draft, steps: [] }], [{ ...draft, criteria: [] }]]) {
      expect(schema.safeParse({ drafts }).success).toBe(false);
    }
  });

  it('every job error code has a fixed message and none contains a placeholder for provider text', () => {
    for (const code of JOB_ERROR_CODES) {
      expect(JOB_ERROR_MESSAGES[code]).toMatch(/\.$/);
      expect(JOB_ERROR_MESSAGES[code]).not.toMatch(/[{}$%]/);
    }
  });
});
