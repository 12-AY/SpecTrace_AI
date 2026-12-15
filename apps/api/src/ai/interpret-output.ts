import { analysisOutputSchema, generationOutputSchema, type AnalysisResult, type GeneratedDraft } from '@spectrace/shared';
import type { z } from 'zod';
import { JobFailure } from './job-failure';

/** A generated draft with only the criterion codes that exist. */
export type KeptDraft = Omit<GeneratedDraft, 'criteria'> & { codes: string[] };

export interface GenerationPlan {
  drafts: KeptDraft[];
  droppedDrafts: number;
  droppedCodes: string[];
}

function parse<T extends z.ZodTypeAny>(schema: T, json: unknown): z.output<T> {
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new JobFailure('INVALID_OUTPUT', true, undefined, parsed.error.issues.map((i) => i.path.join('.')).join(', '));
  }
  return parsed.data;
}

/** Validates an analysis reply (FR-AI-007/008) and drops findings about criteria the version does not have (FR-AI-010). */
export function interpretAnalysis(json: unknown, codes: Set<string>): AnalysisResult {
  const { findings } = parse(analysisOutputSchema, json);
  const unknown = findings.map((f) => f.criterion).filter((c) => !codes.has(c));
  return { findings: findings.filter((f) => codes.has(f.criterion)), droppedCodes: [...new Set(unknown)] };
}

/** The same for a generation reply: a draft left with no real code is dropped, and none left fails the job (FR-AI-011). */
export function interpretGeneration(json: unknown, codes: Set<string>, count: number): GenerationPlan {
  const output = parse(generationOutputSchema(count), json);
  const dropped = new Set<string>();
  const drafts: KeptDraft[] = [];
  for (const { criteria, ...draft } of output.drafts) {
    const cited = [...new Set(criteria)];
    cited.filter((c) => !codes.has(c)).forEach((c) => dropped.add(c));
    const kept = cited.filter((c) => codes.has(c));
    if (kept.length > 0) drafts.push({ ...draft, codes: kept });
  }
  if (drafts.length === 0) throw new JobFailure('NO_VALID_CRITERIA', false);
  return { drafts, droppedDrafts: output.drafts.length - drafts.length, droppedCodes: [...dropped] };
}
