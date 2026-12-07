import { Injectable } from '@nestjs/common';
import type { ChangedCriterion, WarningCode } from '@spectrace/shared';
import { AuditWriter } from '../audit/audit.writer';
import type { Tx } from '../core/prisma/prisma.service';
import { type CriterionText, diffCriteria, mergeChanges, relevantChanges } from './criteria-diff';
import { FlagRepository } from './flag.repository';

export interface ApplyDiffInput {
  projectId: string;
  actorId: string;
  requirementId: string;
  from: number;
  to: number;
  previous: CriterionText[];
  next: CriterionText[];
}

export interface ApplyDiffResult {
  flaggedCount: number;
  warnings: WarningCode[];
  diff: ChangedCriterion[];
}

/**
 * Runs inside the requirement edit transaction, after the new version and its criteria are inserted (the flag's foreign key
 * needs the row). It opens a flag, or merges into the open one, for each active test case whose current version links to
 * a criterion that was removed or reworded (FR-IMP-002..008).
 */
@Injectable()
export class ImpactDiffService {
  constructor(
    private readonly flags: FlagRepository,
    private readonly audit: AuditWriter,
  ) {}

  async apply(tx: Tx, input: ApplyDiffInput): Promise<ApplyDiffResult> {
    const diff = diffCriteria(input.previous, input.next);
    if (diff.length === 0) return { flaggedCount: 0, warnings: ['NO_CRITERIA_CHANGE'], diff };

    let flaggedCount = 0;
    // Candidates come back ordered by version id, so concurrent edits take flag locks in one order.
    for (const candidate of await this.flags.findCandidates(tx, input.projectId, input.requirementId)) {
      const relevant = relevantChanges(diff, candidate.codes);
      if (relevant.length === 0) continue;

      const open = await this.flags.lockOpenFlag(tx, candidate.testCaseVersionId, input.requirementId);
      if (open) {
        const merged = mergeChanges(open.changedCriteria, relevant);
        const changed = await this.flags.mergeFlag(tx, open.id, input.to, merged);
        // The requirement row lock makes this impossible; a plain Error is a logged 500, not a user error (P1 plan C-3).
        if (changed !== 1) throw new Error(`open impact flag ${open.id} could not be merged`);
        await this.audit.record(tx, {
          projectId: input.projectId,
          actorId: input.actorId,
          entityType: 'impact_flag',
          entityId: open.id,
          action: 'impact_flag.merged',
          data: { to: input.to, previousTo: open.toRequirementVersion, added: relevant, changedCriteria: merged },
        });
      } else {
        const id = await this.flags.insertFlag(tx, {
          projectId: input.projectId,
          testCaseId: candidate.testCaseId,
          testCaseVersionId: candidate.testCaseVersionId,
          requirementId: input.requirementId,
          from: input.from,
          to: input.to,
          changedCriteria: relevant,
        });
        await this.audit.record(tx, {
          projectId: input.projectId,
          actorId: input.actorId,
          entityType: 'impact_flag',
          entityId: id,
          action: 'impact_flag.opened',
          data: {
            requirementId: input.requirementId,
            testCaseId: candidate.testCaseId,
            testCaseVersionId: candidate.testCaseVersionId,
            from: input.from,
            to: input.to,
            changedCriteria: relevant,
          },
        });
      }
      flaggedCount++;
    }
    return { flaggedCount, warnings: [], diff };
  }
}
