import { Injectable } from '@nestjs/common';
import type { FailedJobSummaryDto } from '@spectrace/shared';
import type { Tx } from '../core/prisma/prisma.service';

/** The ERD section 12 queries, as counts. Every statement is scoped by the project and runs on one snapshot. */
@Injectable()
export class DashboardRepository {
  async requirementsByStatus(tx: Tx, projectId: string): Promise<{ draft: number; active: number; archived: number }> {
    const rows = await tx.$queryRaw<{ status: 'draft' | 'active' | 'archived'; n: number }[]>`
      SELECT status::text AS status, count(*)::int AS n FROM requirement WHERE project_id = ${projectId}::uuid GROUP BY status`;
    const out = { draft: 0, active: 0, archived: 0 };
    for (const r of rows) out[r.status] = r.n;
    return out;
  }

  /**
   * Current drafts of active test cases in an active project. A draft is left out only when every one of its links points at
   * an archived requirement; a draft with no links still counts (ERD section 12, SRS G-14).
   */
  async pendingReviews(tx: Tx, projectId: string): Promise<number> {
    const [row] = await tx.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n
        FROM test_case_version v
        JOIN test_case tc ON tc.id = v.test_case_id AND v.version_number = tc.current_version_number
        JOIN project p ON p.id = v.project_id
       WHERE v.project_id = ${projectId}::uuid AND v.status = 'draft' AND tc.lifecycle = 'active' AND p.status = 'active'
         AND NOT (EXISTS (SELECT 1 FROM test_link l WHERE l.test_case_version_id = v.id)
                  AND NOT EXISTS (SELECT 1 FROM test_link l JOIN requirement r ON r.id = l.requirement_id
                                   WHERE l.test_case_version_id = v.id AND r.status <> 'archived'))`;
    return row.n;
  }

  /** Active test cases with any open flag, once each (P1 plan Q-5: archived test cases are not counted). */
  async staleTests(tx: Tx, projectId: string): Promise<number> {
    const [row] = await tx.$queryRaw<{ n: number }[]>`
      SELECT count(DISTINCT f.test_case_id)::int AS n
        FROM impact_flag f JOIN test_case tc ON tc.id = f.test_case_id
       WHERE f.project_id = ${projectId}::uuid AND f.status = 'open' AND tc.lifecycle = 'active'`;
    return row.n;
  }

  async failedJobs(tx: Tx, projectId: string): Promise<{ count7d: number; latest: FailedJobSummaryDto[] }> {
    const [count] = await tx.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM ai_job
       WHERE project_id = ${projectId}::uuid AND status = 'failed' AND finished_at > now() - interval '7 days'`;
    const rows = await tx.$queryRaw<{ id: string; type: FailedJobSummaryDto['type']; errorCode: string | null; finishedAt: Date | null; requirementId: string; requirementTitle: string }[]>`
      SELECT j.id::text AS id, j.type::text AS type, j.error_code AS "errorCode", j.finished_at AS "finishedAt",
             j.requirement_id::text AS "requirementId", r.title AS "requirementTitle"
        FROM ai_job j JOIN requirement r ON r.id = j.requirement_id
       WHERE j.project_id = ${projectId}::uuid AND j.status = 'failed' AND j.finished_at > now() - interval '7 days'
       ORDER BY j.finished_at DESC, j.id DESC
       LIMIT 5`;
    return { count7d: count.n, latest: rows.map((r) => ({ ...r, finishedAt: r.finishedAt?.toISOString() ?? null })) };
  }

  /**
   * Criteria of the current version of every non-archived requirement that no active test case covers with a criterion-level
   * link on its current, non-rejected version. A whole-requirement link does not cover (otherwise nothing would be uncovered).
   */
  async uncoveredCriteria(tx: Tx, projectId: string): Promise<number> {
    const [row] = await tx.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n
        FROM requirement r
        JOIN requirement_version rv ON rv.requirement_id = r.id AND rv.version_number = r.current_version_number
        JOIN acceptance_criterion ac ON ac.requirement_version_id = rv.id
       WHERE r.project_id = ${projectId}::uuid AND r.status <> 'archived'
         AND NOT EXISTS (
           SELECT 1 FROM test_link l
             JOIN test_case_version v ON v.id = l.test_case_version_id
             JOIN test_case tc ON tc.id = v.test_case_id AND v.version_number = tc.current_version_number
            WHERE l.requirement_id = r.id AND l.criterion_code = ac.code
              AND tc.lifecycle = 'active' AND v.status <> 'rejected')`;
    return row.n;
  }

  /** Only the reviewer role can review; an Owner alone does not count (FR-DSH-006). */
  async noEligibleReviewer(tx: Tx, projectId: string): Promise<boolean> {
    const [row] = await tx.$queryRaw<{ none: boolean }[]>`
      SELECT NOT EXISTS (SELECT 1 FROM membership m WHERE m.project_id = ${projectId}::uuid AND 'reviewer' = ANY (m.roles)) AS none`;
    return row.none;
  }

  /** Pending reviews that no reviewer other than their author can take. AI drafts use the requester as author. */
  async draftsWithoutEligibleReviewer(tx: Tx, projectId: string): Promise<number> {
    const [row] = await tx.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n
        FROM test_case_version v
        JOIN test_case tc ON tc.id = v.test_case_id AND v.version_number = tc.current_version_number
        JOIN project p ON p.id = v.project_id
       WHERE v.project_id = ${projectId}::uuid AND v.status = 'draft' AND tc.lifecycle = 'active' AND p.status = 'active'
         AND NOT (EXISTS (SELECT 1 FROM test_link l WHERE l.test_case_version_id = v.id)
                  AND NOT EXISTS (SELECT 1 FROM test_link l JOIN requirement r ON r.id = l.requirement_id
                                   WHERE l.test_case_version_id = v.id AND r.status <> 'archived'))
         AND NOT EXISTS (SELECT 1 FROM membership m WHERE m.project_id = ${projectId}::uuid
                          AND 'reviewer' = ANY (m.roles) AND m.user_id <> v.created_by_id)`;
    return row.n;
  }
}
