import type { AuditEntityType, Prisma, PrismaClient, ProjectRole } from '@prisma/client';
import { AUDIT_ACTION_ENTITY, JOB_ERROR_MESSAGES, isAuditAction, titleKey } from '@spectrace/shared';
import { hash } from '@node-rs/argon2';
import type { DemoVariant } from './demo-variant';

/**
 * Demo dataset (ERD section 15, DR-004/005). Deterministic: fixed ids and timestamps, so
 * sort order and paging are stable. Rows are inserted in the order the integrity triggers
 * expect (draft version, then review, then status change).
 */

export const DEMO_EMAIL_DOMAIN = 'spectrace.test';
const DEV_ONLY_PASSWORD = 'Demo!pass-dev-only-1';
const BASE = Date.UTC(2026, 0, 5, 9, 0, 0);

/** Fixed v4-shaped id: 00000000-0000-4000-8000-0000000000NN. */
export const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const SEED_IDS = {
  users: { owner: id(1), re: id(2), qa: id(3), reviewer: id(4), qarev: id(5), outsider: id(6) },
  projects: { a: id(100), b: id(101), c: id(102) },
  req: (n: number) => id(1000 + n), // project A requirements 1..25
  reqB: (n: number) => id(1100 + n),
  tc: (n: number) => id(3000 + n), // test cases TC1..TC7
  jobs: { analysis: id(4001), generation: id(4002), failed: id(4003) },
} as const;

export class SeedRefusedError extends Error {}

export interface SeedSummary {
  users: number;
  projects: number;
  requirements: number;
  testCases: number;
  aiJobs: number;
  auditEvents: number;
}

export interface SeedOptions {
  nodeEnv?: string;
  password?: string;
  /** Only the demo seed script sets this, and it insists on a password of its own. */
  allowProduction?: boolean;
  /** Different requirement titles, statuses and dates for each run. Without it the data is fixed. */
  variant?: DemoVariant;
}

export async function runSeed(prisma: PrismaClient, opts: SeedOptions = {}): Promise<SeedSummary> {
  if ((opts.nodeEnv ?? process.env.NODE_ENV) === 'production' && !opts.allowProduction) {
    throw new SeedRefusedError('Refusing to seed: NODE_ENV is production.');
  }
  if (opts.allowProduction && !opts.password) throw new SeedRefusedError('Refusing to seed production data without an explicit password.');
  const base = opts.variant?.baseTime ?? BASE;
  const at = (minutes: number): Date => new Date(base + minutes * 60_000);
  const passwordHash = await hash(opts.password ?? process.env.SEED_DEMO_PASSWORD ?? DEV_ONLY_PASSWORD);

  await prisma.$transaction(async (tx) => {
    const S = SEED_IDS;
    const U = S.users;
    let auditSeq = 0;
    const audit = async (
      projectId: string,
      actorId: string | null,
      action: keyof typeof AUDIT_ACTION_ENTITY,
      entityId: string,
      minute: number,
      data: Prisma.InputJsonObject = {},
    ) => {
      if (!isAuditAction(action)) throw new Error(`unknown audit action ${action}`);
      await tx.auditEvent.create({
        data: { id: id(9000 + ++auditSeq), projectId, actorId, entityType: AUDIT_ACTION_ENTITY[action] as AuditEntityType, entityId, action, data, createdAt: at(minute) },
      });
    };

    // ---- users ----
    const users: [string, string, string][] = [
      [U.owner, 'owner', 'Olivia Owner'],
      [U.re, 're', 'Rami Requirements'],
      [U.qa, 'qa', 'Quinn QA'],
      [U.reviewer, 'reviewer', 'Rhea Reviewer'],
      [U.qarev, 'qarev', 'Qadir QA-Reviewer'],
      [U.outsider, 'outsider', 'Omar Outsider'],
    ];
    for (const [uid, local, displayName] of users) {
      await tx.user.create({ data: { id: uid, email: `${local}@${DEMO_EMAIL_DOMAIN}`, passwordHash, displayName, createdAt: at(0), updatedAt: at(0) } });
    }

    // ---- projects and memberships ----
    const mk = async (pid: string, name: string, description: string, createdById: string, minute: number, archived = false) => {
      await tx.project.create({
        data: { id: pid, name, description, createdById, status: archived ? 'archived' : 'active', archivedAt: archived ? at(minute + 500) : null, createdAt: at(minute), updatedAt: at(minute) },
      });
      await audit(pid, createdById, 'project.created', pid, minute);
    };
    const member = async (pid: string, uid: string, roles: ProjectRole[], addedById: string | null, minute: number) => {
      await tx.membership.create({ data: { projectId: pid, userId: uid, roles, addedById, createdAt: at(minute), updatedAt: at(minute) } });
      if (addedById) await audit(pid, addedById, 'membership.added', uid, minute, { roles });
    };
    await mk(S.projects.a, 'Online Banking Portal', 'Retail web banking: login, transfers, statements.', U.owner, 1);
    await member(S.projects.a, U.owner, ['owner', 'reviewer'], null, 1);
    await member(S.projects.a, U.re, ['requirements_engineer'], U.owner, 2);
    await member(S.projects.a, U.qa, ['qa_engineer'], U.owner, 3);
    await member(S.projects.a, U.reviewer, ['reviewer'], U.owner, 4);
    await member(S.projects.a, U.qarev, ['qa_engineer', 'reviewer'], U.owner, 5);

    await mk(S.projects.b, 'Outsider Project', 'Belongs to the outsider; used for the 403 journey.', U.outsider, 10);
    await member(S.projects.b, U.outsider, ['owner'], null, 10);

    await mk(S.projects.c, 'Legacy Archive', 'Archived project, used for PROJECT_ARCHIVED.', U.owner, 11, true);
    await member(S.projects.c, U.owner, ['owner'], null, 11);
    await audit(S.projects.c, U.owner, 'project.archived', S.projects.c, 511);

    // ---- requirements ----
    interface Ver { title?: string; statement: string; criteria: [number, string][]; note?: string }
    const reqVersionIds = new Map<string, string>(); // `${requirementId}:${n}` -> id
    let versionSeq = 0;
    const requirement = async (
      projectId: string,
      rid: string,
      title: string,
      status: 'draft' | 'active' | 'archived',
      versions: Ver[],
      authorId: string,
      minute: number,
    ) => {
      const maxNumber = Math.max(...versions.flatMap((v) => v.criteria.map(([n]) => n)), 0);
      await tx.requirement.create({
        data: {
          id: rid, projectId, title, titleKey: titleKey(title), status,
          statusBeforeArchive: status === 'archived' ? 'active' : null,
          archivedAt: status === 'archived' ? at(minute + 400) : null,
          currentVersionNumber: versions.length, nextCriterionNumber: maxNumber + 1,
          createdById: authorId, createdAt: at(minute), updatedAt: at(minute + versions.length),
        },
      });
      await audit(projectId, authorId, 'requirement.created', rid, minute);
      for (const [i, v] of versions.entries()) {
        const vid = id(2000 + ++versionSeq);
        reqVersionIds.set(`${rid}:${i + 1}`, vid);
        await tx.requirementVersion.create({
          data: { id: vid, projectId, requirementId: rid, versionNumber: i + 1, title: v.title ?? title, statement: v.statement, changeNote: v.note ?? null, createdById: authorId, createdAt: at(minute + i) },
        });
        for (const [pos, [n, text]] of v.criteria.entries()) {
          await tx.acceptanceCriterion.create({
            data: { requirementVersionId: vid, number: n, code: `AC-${String(n).padStart(2, '0')}`, text, position: pos + 1, createdAt: at(minute + i) },
          });
        }
        if (i > 0) await audit(projectId, authorId, 'requirement.version_created', rid, minute + i, { versionNumber: i + 1 });
      }
      if (status === 'archived') await audit(projectId, authorId, 'requirement.archived', rid, minute + 400);
    };
    const simple = (statement: string): Ver[] => [{ statement, criteria: [[1, `${statement} succeeds for a valid request`], [2, `${statement} fails with a clear message for invalid input`]] }];

    // 1 Login lockout: 3 versions (AC-02 reworded in v2, removed in v3 where AC-04 appears).
    await requirement(S.projects.a, SEED_IDS.req(1), 'Login lockout', 'active', [
      { statement: 'The system locks an account after repeated failed logins.', criteria: [[1, 'Five failed attempts lock the account'], [2, 'A locked account shows a lockout message'], [3, 'The lock expires after 15 minutes']] },
      { statement: 'The system locks an account after repeated failed logins.', note: 'Reworded AC-02', criteria: [[1, 'Five failed attempts lock the account'], [2, 'A locked account shows the unlock time'], [3, 'The lock expires after 15 minutes']] },
      { statement: 'The system locks an account after repeated failed logins.', note: 'Removed AC-02, added AC-04', criteria: [[1, 'Five failed attempts lock the account'], [3, 'The lock expires after 15 minutes'], [4, 'An administrator can unlock an account']] },
    ], U.re, 20);
    // 2 Password reset: 2 versions.
    await requirement(S.projects.a, SEED_IDS.req(2), 'Password reset', 'active', [
      { statement: 'A user can reset a forgotten password by email.', criteria: [[1, 'A reset link is emailed'], [2, 'The link expires after 1 hour']] },
      { statement: 'A user can reset a forgotten password by email.', note: 'Added one-time use', criteria: [[1, 'A reset link is emailed'], [2, 'The link expires after 1 hour'], [3, 'The link works only once']] },
    ], U.re, 30);

    // 3..25: 16 more active, 5 draft, 2 archived (total 18 / 5 / 2).
    const titles = opts.variant?.titles ?? [
      'Account balance view', 'Transfer between own accounts', 'Transfer to another customer', 'Statement export', 'Transaction search',
      'Card freeze', 'Beneficiary management', 'Standing orders', 'Bill payment', 'Notification preferences',
      'Session timeout', 'Two-factor authentication', 'Profile update', 'Branch locator', 'Currency converter', 'Secure messaging',
      'Spending insights', 'Savings goals', 'Loan calculator', 'Cheque deposit', 'Accessibility mode', 'Dark theme', 'Statement archive',
    ];
    const statuses: ('active' | 'draft' | 'archived')[] = opts.variant?.statuses ?? [
      ...Array<'active'>(16).fill('active'), ...Array<'draft'>(5).fill('draft'), 'archived', 'archived',
    ];
    for (const [i, t] of titles.entries()) {
      await requirement(S.projects.a, SEED_IDS.req(i + 3), t, statuses[i], simple(t), i % 2 ? U.re : U.owner, 40 + i * 5);
    }
    // Project B.
    await requirement(S.projects.b, SEED_IDS.reqB(1), 'Outsider requirement one', 'active', simple('Outsider one'), U.outsider, 60);
    await requirement(S.projects.b, SEED_IDS.reqB(2), 'Outsider requirement two', 'draft', simple('Outsider two'), U.outsider, 65);

    // ---- AI jobs ----
    const R1 = SEED_IDS.req(1);
    const R2 = SEED_IDS.req(2);
    const R2v2 = reqVersionIds.get(`${R2}:2`)!;
    const R1v3 = reqVersionIds.get(`${R1}:3`)!;
    const job = (jid: string, over: Prisma.AiJobUncheckedCreateInput) => tx.aiJob.create({ data: { id: jid, ...over } });
    await job(S.jobs.analysis, {
      projectId: S.projects.a, requirementId: R1, targetRequirementVersionId: R1v3, requestedById: U.qarev, type: 'analysis',
      status: 'completed', attempts: 1, provider: 'mock', model: 'mock-1', activeMarker: null,
      result: { findings: [{ criterion: 'AC-04', issue: 'No test covers administrator unlock' }], droppedCodes: [] },
      queuedAt: at(200), startedAt: at(201), finishedAt: at(202), createdAt: at(200), updatedAt: at(202),
    });
    await job(S.jobs.generation, {
      projectId: S.projects.a, requirementId: R2, targetRequirementVersionId: R2v2, requestedById: U.qarev, type: 'generation',
      requestedCount: 2, status: 'processing', attempts: 1, provider: 'mock', model: 'mock-1', activeMarker: true,
      queuedAt: at(210), startedAt: at(211), createdAt: at(210), updatedAt: at(211),
    });
    await job(S.jobs.failed, {
      projectId: S.projects.a, requirementId: R1, targetRequirementVersionId: R1v3, requestedById: U.qarev, type: 'generation',
      requestedCount: 3, status: 'failed', attempts: 3, maxAttempts: 3, errorCode: 'PROVIDER_TIMEOUT', errorMessage: JOB_ERROR_MESSAGES.PROVIDER_TIMEOUT,
      provider: 'mock', model: 'mock-1', activeMarker: null, queuedAt: at(220), startedAt: at(221), finishedAt: at(230), createdAt: at(220), updatedAt: at(230),
    });
    await audit(S.projects.a, U.qarev, 'ai_job.requested', S.jobs.analysis, 200);
    await audit(S.projects.a, U.qarev, 'ai_job.completed', S.jobs.analysis, 202);
    await audit(S.projects.a, U.qarev, 'ai_job.requested', S.jobs.generation, 210);
    await audit(S.projects.a, U.qarev, 'ai_job.completed', S.jobs.generation, 213);
    await audit(S.projects.a, U.qarev, 'ai_job.requested', S.jobs.failed, 220);
    await audit(S.projects.a, U.qarev, 'ai_job.failed', S.jobs.failed, 230, { errorCode: 'PROVIDER_TIMEOUT' });

    // ---- test cases ----
    let tcvSeq = 0;
    let linkSeq = 0;
    const tcvIds = new Map<string, string>(); // `TCn:v` -> id
    const steps = (t: string) => [{ action: `Perform: ${t}`, expected: 'The system responds as specified' }];
    const testCase = async (n: number, title: string, authorId: string, minute: number, currentVersion: number, lifecycle: 'active' | 'archived' = 'active', auditData: Prisma.InputJsonObject = {}) => {
      await tx.testCase.create({
        data: { id: SEED_IDS.tc(n), projectId: S.projects.a, title, lifecycle, archivedAt: lifecycle === 'archived' ? at(minute + 300) : null, currentVersionNumber: currentVersion, createdById: authorId, createdAt: at(minute), updatedAt: at(minute) },
      });
      await audit(S.projects.a, authorId, 'test_case.created', SEED_IDS.tc(n), minute, auditData);
    };
    const tcVersion = async (n: number, v: number, title: string, authorId: string, minute: number, extra: { source?: 'ai'; aiJobId?: string } = {}) => {
      const vid = id(5000 + ++tcvSeq);
      tcvIds.set(`TC${n}:${v}`, vid);
      await tx.testCaseVersion.create({
        data: {
          id: vid, projectId: S.projects.a, testCaseId: SEED_IDS.tc(n), versionNumber: v, title, steps: steps(title), expectedResult: 'Behaviour matches the criterion',
          source: extra.source ?? 'manual', aiJobId: extra.aiJobId ?? null, createdById: authorId, createdAt: at(minute),
        },
      });
      if (v > 1) await audit(S.projects.a, authorId, 'test_case.version_created', SEED_IDS.tc(n), minute, { versionNumber: v });
      return vid;
    };
    const link = async (vid: string, requirementId: string, code: string | null, linkedAt: number, minute: number) => {
      await tx.testLink.create({ data: { id: id(6000 + ++linkSeq), projectId: S.projects.a, testCaseVersionId: vid, requirementId, criterionCode: code, linkedAtRequirementVersion: linkedAt, createdAt: at(minute) } });
    };
    /** Draft already inserted. Review first, then the status change (G2 order). */
    const review = async (vid: string, tcNumber: number, reviewerId: string, decision: 'approved' | 'rejected', minute: number, feedback?: string) => {
      await tx.review.create({ data: { id: id(7000 + tcNumber * 10 + (decision === 'approved' ? 1 : 2)), projectId: S.projects.a, testCaseVersionId: vid, reviewerId, decision, feedback: feedback ?? null, createdAt: at(minute) } });
      await tx.testCaseVersion.update({ where: { id: vid }, data: { status: decision } });
      await audit(S.projects.a, reviewerId, 'test_case_version.reviewed', vid, minute, { decision });
    };
    const flag = async (fid: number, tcNumber: number, vid: string, requirementId: string, from: number, to: number, changed: Prisma.InputJsonValue, minute: number) => {
      await tx.impactFlag.create({
        data: { id: id(8000 + fid), projectId: S.projects.a, testCaseId: SEED_IDS.tc(tcNumber), testCaseVersionId: vid, requirementId, fromRequirementVersion: from, toRequirementVersion: to, changedCriteria: changed, createdAt: at(minute), updatedAt: at(minute) },
      });
      // Opened by the requirements engineer who edited the requirement, as the API records it.
      await audit(S.projects.a, U.re, 'impact_flag.opened', id(8000 + fid), minute);
    };
    const resolveFlag = async (fid: number, by: string, decision: 'still_valid' | 'needs_update' | 'obsolete', note: string | null, minute: number) => {
      await tx.impactFlag.update({ where: { id: id(8000 + fid) }, data: { status: 'resolved', openMarker: null, decision, note, resolvedById: by, resolvedAt: at(minute), updatedAt: at(minute) } });
      await audit(S.projects.a, by, 'impact_flag.resolved', id(8000 + fid), minute, { decision });
    };

    // TC1: approved, linked to Login lockout AC-02 at v2, open flag v2 -> v3.
    await testCase(1, 'Locked account shows unlock time', U.qa, 240, 1);
    const tc1 = await tcVersion(1, 1, 'Locked account shows unlock time', U.qa, 240);
    await link(tc1, R1, 'AC-02', 2, 240);
    await review(tc1, 1, U.reviewer, 'approved', 245);
    // A criterion link sees only removed or reworded changes to its own code, so AC-04 added is not listed (FR-IMP-004).
    await flag(1, 1, tc1, R1, 2, 3, [{ code: 'AC-02', change: 'removed' }], 250);

    // TC2: v1 rejected with feedback, v2 draft awaiting review.
    await testCase(2, 'Reset link expires after one hour', U.qa, 260, 2);
    const tc2v1 = await tcVersion(2, 1, 'Reset link expires', U.qa, 260);
    await link(tc2v1, R2, 'AC-02', 2, 260);
    await review(tc2v1, 2, U.reviewer, 'rejected', 262, 'The expiry boundary is not tested. Add a step at 59 and 61 minutes.');
    const tc2v2 = await tcVersion(2, 2, 'Reset link expires after one hour', U.qa, 265);
    await link(tc2v2, R2, 'AC-02', 2, 265);

    // TC3: draft by the Owner, who cannot approve it (SELF_REVIEW); reviewer@ can.
    await testCase(3, 'Statement export contains all transactions', U.owner, 270, 1);
    const tc3 = await tcVersion(3, 1, 'Statement export contains all transactions', U.owner, 270);
    await link(tc3, SEED_IDS.req(6), 'AC-01', 1, 270);

    // TC4: approved, flag resolved still_valid, link advanced to v3.
    await testCase(4, 'Five failed attempts lock the account', U.qa, 280, 1);
    const tc4 = await tcVersion(4, 1, 'Five failed attempts lock the account', U.qa, 280);
    // A whole-requirement link: it sees every change from v1 to v3 (AC-02 reworded then removed = removed, AC-04 added).
    await link(tc4, R1, null, 1, 280);
    await review(tc4, 4, U.reviewer, 'approved', 285);
    await flag(2, 4, tc4, R1, 1, 3, [{ code: 'AC-02', change: 'removed' }, { code: 'AC-04', change: 'added' }], 290);
    await resolveFlag(2, U.reviewer, 'still_valid', null, 295);
    const tc4Link = await tx.testLink.findFirstOrThrow({ where: { testCaseVersionId: tc4, requirementId: R1 } });
    await tx.testLink.update({ where: { id: tc4Link.id }, data: { linkedAtRequirementVersion: 3 } });
    await audit(S.projects.a, U.reviewer, 'test_link.advanced', tc4Link.id, 295, { flagId: id(8002), from: 1, to: 3 });

    // TC5: archived through an obsolete resolution.
    await testCase(5, 'Lockout message wording', U.qa, 300, 1, 'archived');
    const tc5 = await tcVersion(5, 1, 'Lockout message wording', U.qa, 300);
    await link(tc5, R1, 'AC-02', 2, 300);
    await review(tc5, 5, U.reviewer, 'approved', 305);
    await flag(3, 5, tc5, R1, 2, 3, [{ code: 'AC-02', change: 'removed' }], 310);
    await resolveFlag(3, U.reviewer, 'obsolete', 'The criterion was removed in v3.', 315);
    await audit(S.projects.a, U.reviewer, 'test_case.archived', SEED_IDS.tc(5), 316);

    // TC6, TC7: AI drafts from the completed generation job requested by qarev@.
    // Their times fall inside the job's run, and the job completes after them, as the worker does it.
    const aiVersionIds: string[] = [];
    for (const n of [6, 7]) {
      const minute = 205 + n;
      await testCase(n, `AI draft ${n - 5}: reset link behaviour`, U.qarev, minute, 1, 'active', { aiJobId: S.jobs.generation });
      const v = await tcVersion(n, 1, `AI draft ${n - 5}: reset link behaviour`, U.qarev, minute, { source: 'ai', aiJobId: S.jobs.generation });
      await link(v, R2, n === 6 ? 'AC-01' : 'AC-03', 2, minute);
      aiVersionIds.push(v);
    }
    await tx.aiJob.update({
      where: { id: S.jobs.generation },
      data: {
        status: 'completed', activeMarker: null, finishedAt: at(213), updatedAt: at(213),
        result: { requested: 2, versionIds: aiVersionIds, testCaseIds: [SEED_IDS.tc(6), SEED_IDS.tc(7)], droppedDrafts: 0, droppedCodes: [] },
      },
    });
  }, { timeout: 120_000, maxWait: 30_000 });

  const [users, projects, requirements, testCases, aiJobs, auditEvents] = await Promise.all([
    prisma.user.count(), prisma.project.count(), prisma.requirement.count(), prisma.testCase.count(), prisma.aiJob.count(), prisma.auditEvent.count(),
  ]);
  return { users, projects, requirements, testCases, aiJobs, auditEvents };
}
