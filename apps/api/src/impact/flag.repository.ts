import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { type ChangedCriterion, changedCriterionSchema } from '@spectrace/shared';
import type { Tx } from '../core/prisma/prisma.service';

export interface Candidate {
  testCaseId: string;
  testCaseVersionId: string;
  /** Criterion codes this version links to for the requirement; null is a whole-requirement link. */
  codes: (string | null)[];
}

export interface OpenFlag {
  id: string;
  toRequirementVersion: number;
  changedCriteria: ChangedCriterion[];
}

/** Raw SQL for the impact flag table: row locks and conditional updates live here, as the SDD layering rule says. */
@Injectable()
export class FlagRepository {
  /**
   * Current versions of active test cases that link to the requirement, with their linked codes.
   * No row locks: the requirement row lock held by the edit already serialises the writers that matter (P1 plan 2.1).
   * The status of the version does not matter (C-15), and older versions are never candidates.
   */
  async findCandidates(tx: Tx, projectId: string, requirementId: string): Promise<Candidate[]> {
    const rows = await tx.$queryRaw<{ testCaseId: string; tcvId: string; code: string | null }[]>`
      SELECT tc.id::text AS "testCaseId", v.id::text AS "tcvId", l.criterion_code AS code
        FROM test_case tc
        JOIN test_case_version v ON v.test_case_id = tc.id AND v.version_number = tc.current_version_number
        JOIN test_link l ON l.test_case_version_id = v.id
       WHERE tc.project_id = ${projectId}::uuid AND tc.lifecycle = 'active' AND l.requirement_id = ${requirementId}::uuid
       ORDER BY v.id`;
    const byVersion = new Map<string, Candidate>();
    for (const r of rows) {
      const entry = byVersion.get(r.tcvId) ?? { testCaseId: r.testCaseId, testCaseVersionId: r.tcvId, codes: [] };
      entry.codes.push(r.code);
      byVersion.set(r.tcvId, entry);
    }
    return [...byVersion.values()];
  }

  /** The open flag for this version and requirement, locked for the rest of the transaction. */
  async lockOpenFlag(tx: Tx, testCaseVersionId: string, requirementId: string): Promise<OpenFlag | null> {
    const rows = await tx.$queryRaw<{ id: string; to: number; changed: unknown }[]>`
      SELECT id::text AS id, to_requirement_version AS "to", changed_criteria AS changed
        FROM impact_flag
       WHERE test_case_version_id = ${testCaseVersionId}::uuid AND requirement_id = ${requirementId}::uuid AND status = 'open'
         FOR UPDATE`;
    if (rows.length === 0) return null;
    return { id: rows[0].id, toRequirementVersion: rows[0].to, changedCriteria: changedCriterionSchema.array().parse(rows[0].changed) };
  }

  async insertFlag(
    tx: Tx,
    row: { projectId: string; testCaseId: string; testCaseVersionId: string; requirementId: string; from: number; to: number; changedCriteria: ChangedCriterion[] },
  ): Promise<string> {
    const created = await tx.impactFlag.create({
      data: {
        projectId: row.projectId,
        testCaseId: row.testCaseId,
        testCaseVersionId: row.testCaseVersionId,
        requirementId: row.requirementId,
        fromRequirementVersion: row.from,
        toRequirementVersion: row.to,
        changedCriteria: row.changedCriteria as unknown as Prisma.InputJsonValue,
      },
      select: { id: true },
    });
    return created.id;
  }

  /** Moves an open flag's `to` and replaces its changes. `from` is never touched. Returns the rows changed (0 or 1). */
  async mergeFlag(tx: Tx, id: string, to: number, changedCriteria: ChangedCriterion[]): Promise<number> {
    return tx.$executeRaw`
      UPDATE impact_flag
         SET to_requirement_version = ${to}::int, changed_criteria = ${JSON.stringify(changedCriteria)}::jsonb, updated_at = now()
       WHERE id = ${id}::uuid AND status = 'open'`;
  }
}
