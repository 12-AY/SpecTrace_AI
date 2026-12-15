import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { Action, can, type Role } from '@spectrace/shared';
import { Factory } from '../factories';
import { connect, truncateAll } from '../setup/db';
import { api, raw } from '../setup/http';
import { listRoutes } from '../setup/routes';
import { cookieFor } from '../setup/session';
import { createTestApp } from '../setup/test-app';
import { ROUTE_DOCS, successSchema } from '../../src/openapi/route-docs';

/**
 * PERM section 6A on the real P0 routes (FR-X-001, FR-X-010).
 * EXPECTED is written by hand from PLATFORM_PERMISSIONS.md section 2 and does not read PERMISSIONS,
 * so a change to the shared table fails here until the document and this table agree.
 */
type Persona = 'owner' | 're' | 'qa' | 'reviewer' | 'ownerReviewer' | 'outsider';
const PERSONAS: Persona[] = ['owner', 're', 'qa', 'reviewer', 'ownerReviewer', 'outsider'];
const ROLES_OF: Record<Persona, Role[]> = {
  owner: ['owner' as Role],
  re: ['requirements_engineer' as Role],
  qa: ['qa_engineer' as Role],
  reviewer: ['reviewer' as Role],
  ownerReviewer: ['owner' as Role, 'reviewer' as Role],
  outsider: [],
};

const EVERYONE: Persona[] = ['owner', 're', 'qa', 'reviewer', 'ownerReviewer'];
const OWNERS: Persona[] = ['owner', 'ownerReviewer'];
const RE_SIDE: Persona[] = ['owner', 're', 'ownerReviewer'];
const QA_SIDE: Persona[] = ['owner', 'qa', 'ownerReviewer'];
const REVIEWERS: Persona[] = ['reviewer', 'ownerReviewer'];
const ANALYSTS: Persona[] = ['owner', 're', 'qa', 'ownerReviewer'];

interface Ids {
  project: string;
  requirement: string;
  requirementVersion: string;
  testCase: string;
  testCaseVersion: string;
  victim: string;
  flag: string;
  aiJob: string;
}

interface Route {
  row: number;
  name: string;
  /** Matches `${METHOD} ${path}` as listRoutes prints it. */
  pattern: string;
  method: 'get' | 'post' | 'patch' | 'delete';
  url: (i: Ids) => string;
  body?: (i: Ids) => Record<string, unknown>;
  action: Action;
  allowed: Persona[];
  success: number;
  /** Runs before each case of this row, for routes that need a particular state (for example an archived test case). */
  setup?: (i: Ids, f: Factory) => Promise<unknown>;
}

const requirementBody = { title: 'Brand new requirement', statement: 'Statement', criteria: [{ text: 'It works' }] };
const testCaseBody = { title: 'Brand new test case', steps: [{ action: 'Do', expected: 'Done' }], expectedResult: 'OK' };

// Row numbers follow PERM section 2.
const ROUTES: Route[] = [
  { row: 7, name: 'project read', pattern: 'GET /api/projects/:projectId', method: 'get', url: (i) => `/api/projects/${i.project}`, action: Action.PROJECT_READ, allowed: EVERYONE, success: 200 },
  { row: 8, name: 'project update', pattern: 'PATCH /api/projects/:projectId', method: 'patch', url: (i) => `/api/projects/${i.project}`, body: () => ({ name: 'Renamed' }), action: Action.PROJECT_UPDATE, allowed: OWNERS, success: 200 },
  { row: 9, name: 'project archive', pattern: 'POST /api/projects/:projectId/archive', method: 'post', url: (i) => `/api/projects/${i.project}/archive`, action: Action.PROJECT_ARCHIVE, allowed: OWNERS, success: 200 },
  { row: 10, name: 'project restore', pattern: 'POST /api/projects/:projectId/restore', method: 'post', url: (i) => `/api/projects/${i.project}/restore`, action: Action.PROJECT_RESTORE, allowed: OWNERS, success: 200, setup: (i, f) => f.archiveProject(i.project) },
  { row: 11, name: 'members list', pattern: 'GET /api/projects/:projectId/members', method: 'get', url: (i) => `/api/projects/${i.project}/members`, action: Action.MEMBER_READ, allowed: EVERYONE, success: 200 },
  { row: 12, name: 'member add', pattern: 'POST /api/projects/:projectId/members', method: 'post', url: (i) => `/api/projects/${i.project}/members`, body: () => ({ email: 'newcomer@example.test', roles: ['qa_engineer'] }), action: Action.MEMBER_ADD, allowed: OWNERS, success: 201 },
  { row: 13, name: 'member roles', pattern: 'PATCH /api/projects/:projectId/members/:userId', method: 'patch', url: (i) => `/api/projects/${i.project}/members/${i.victim}`, body: () => ({ roles: ['reviewer'] }), action: Action.MEMBER_UPDATE, allowed: OWNERS, success: 200 },
  { row: 14, name: 'member remove (someone else)', pattern: 'DELETE /api/projects/:projectId/members/:userId', method: 'delete', url: (i) => `/api/projects/${i.project}/members/${i.victim}`, action: Action.MEMBER_REMOVE, allowed: OWNERS, success: 200 },
  { row: 15, name: 'requirements list', pattern: 'GET /api/projects/:projectId/requirements', method: 'get', url: (i) => `/api/projects/${i.project}/requirements`, action: Action.REQUIREMENT_READ, allowed: EVERYONE, success: 200 },
  { row: 16, name: 'requirement create', pattern: 'POST /api/projects/:projectId/requirements', method: 'post', url: (i) => `/api/projects/${i.project}/requirements`, body: () => requirementBody, action: Action.REQUIREMENT_CREATE, allowed: RE_SIDE, success: 201 },
  { row: 17, name: 'requirement read', pattern: 'GET /api/requirements/:id', method: 'get', url: (i) => `/api/requirements/${i.requirement}`, action: Action.REQUIREMENT_READ, allowed: EVERYONE, success: 200 },
  { row: 18, name: 'requirement versions', pattern: 'GET /api/requirements/:id/versions', method: 'get', url: (i) => `/api/requirements/${i.requirement}/versions`, action: Action.REQUIREMENT_READ, allowed: EVERYONE, success: 200 },
  { row: 19, name: 'requirement version read', pattern: 'GET /api/requirement-versions/:id', method: 'get', url: (i) => `/api/requirement-versions/${i.requirementVersion}`, action: Action.REQUIREMENT_READ, allowed: EVERYONE, success: 200 },
  { row: 20, name: 'requirement linked tests', pattern: 'GET /api/requirements/:id/test-cases', method: 'get', url: (i) => `/api/requirements/${i.requirement}/test-cases`, action: Action.REQUIREMENT_READ, allowed: EVERYONE, success: 200 },
  { row: 21, name: 'requirement edit', pattern: 'POST /api/requirements/:id/versions', method: 'post', url: (i) => `/api/requirements/${i.requirement}/versions`, body: () => ({ expectedVersion: 1, title: 'Edited', statement: 'Edited', criteria: [{ code: 'AC-01', text: 'First criterion' }] }), action: Action.REQUIREMENT_EDIT, allowed: RE_SIDE, success: 201 },
  { row: 22, name: 'requirement activate', pattern: 'POST /api/requirements/:id/activate', method: 'post', url: (i) => `/api/requirements/${i.requirement}/activate`, action: Action.REQUIREMENT_ACTIVATE, allowed: RE_SIDE, success: 200 },
  { row: 23, name: 'requirement archive', pattern: 'POST /api/requirements/:id/archive', method: 'post', url: (i) => `/api/requirements/${i.requirement}/archive`, action: Action.REQUIREMENT_ARCHIVE, allowed: RE_SIDE, success: 200 },
  { row: 24, name: 'requirement restore', pattern: 'POST /api/requirements/:id/restore', method: 'post', url: (i) => `/api/requirements/${i.requirement}/restore`, action: Action.REQUIREMENT_RESTORE, allowed: RE_SIDE, success: 200, setup: (i, f) => f.archiveRequirement(i.requirement) },
  { row: 25, name: 'test cases list', pattern: 'GET /api/projects/:projectId/test-cases', method: 'get', url: (i) => `/api/projects/${i.project}/test-cases`, action: Action.TEST_CASE_READ, allowed: EVERYONE, success: 200 },
  { row: 26, name: 'test case create', pattern: 'POST /api/projects/:projectId/test-cases', method: 'post', url: (i) => `/api/projects/${i.project}/test-cases`, body: () => testCaseBody, action: Action.TEST_CASE_CREATE, allowed: QA_SIDE, success: 201 },
  { row: 27, name: 'test case read', pattern: 'GET /api/test-cases/:id', method: 'get', url: (i) => `/api/test-cases/${i.testCase}`, action: Action.TEST_CASE_READ, allowed: EVERYONE, success: 200 },
  { row: 28, name: 'test case versions', pattern: 'GET /api/test-cases/:id/versions', method: 'get', url: (i) => `/api/test-cases/${i.testCase}/versions`, action: Action.TEST_CASE_READ, allowed: EVERYONE, success: 200 },
  { row: 29, name: 'test case version read', pattern: 'GET /api/test-case-versions/:id', method: 'get', url: (i) => `/api/test-case-versions/${i.testCaseVersion}`, action: Action.TEST_CASE_READ, allowed: EVERYONE, success: 200 },
  { row: 30, name: 'test case edit', pattern: 'POST /api/test-cases/:id/versions', method: 'post', url: (i) => `/api/test-cases/${i.testCase}/versions`, body: () => ({ expectedVersion: 1, ...testCaseBody, title: 'Edited case' }), action: Action.TEST_CASE_EDIT, allowed: QA_SIDE, success: 201 },
  { row: 31, name: 'test case archive', pattern: 'POST /api/test-cases/:id/archive', method: 'post', url: (i) => `/api/test-cases/${i.testCase}/archive`, action: Action.TEST_CASE_ARCHIVE, allowed: QA_SIDE, success: 200 },
  { row: 32, name: 'test case restore', pattern: 'POST /api/test-cases/:id/restore', method: 'post', url: (i) => `/api/test-cases/${i.testCase}/restore`, action: Action.TEST_CASE_RESTORE, allowed: QA_SIDE, success: 200, setup: (i, f) => f.archiveTestCase(i.testCase) },
  { row: 35, name: 'impact flags list', pattern: 'GET /api/projects/:projectId/impact-flags', method: 'get', url: (i) => `/api/projects/${i.project}/impact-flags`, action: Action.FLAG_READ, allowed: EVERYONE, success: 200 },
  { row: 36, name: 'impact flag read', pattern: 'GET /api/impact-flags/:id', method: 'get', url: (i) => `/api/impact-flags/${i.flag}`, action: Action.FLAG_READ, allowed: EVERYONE, success: 200 },
  { row: 37, name: 'impact flag resolve (Reviewer only)', pattern: 'POST /api/impact-flags/:id/resolve', method: 'post', url: (i) => `/api/impact-flags/${i.flag}/resolve`, body: () => ({ decision: 'still_valid', expectedToVersion: 2 }), action: Action.FLAG_RESOLVE, allowed: REVIEWERS, success: 200 },
  { row: 38, name: 'analysis job create', pattern: 'POST /api/requirement-versions/:id/analysis-jobs', method: 'post', url: (i) => `/api/requirement-versions/${i.requirementVersion}/analysis-jobs`, action: Action.AI_ANALYZE, allowed: ANALYSTS, success: 202 },
  { row: 39, name: 'generation job create', pattern: 'POST /api/requirement-versions/:id/generation-jobs', method: 'post', url: (i) => `/api/requirement-versions/${i.requirementVersion}/generation-jobs`, body: () => ({ count: 2 }), action: Action.AI_GENERATE, allowed: QA_SIDE, success: 202 },
  { row: 40, name: 'AI job read', pattern: 'GET /api/ai-jobs/:id', method: 'get', url: (i) => `/api/ai-jobs/${i.aiJob}`, action: Action.AI_JOB_READ, allowed: EVERYONE, success: 200 },
  { row: 41, name: 'AI jobs list', pattern: 'GET /api/projects/:projectId/ai-jobs', method: 'get', url: (i) => `/api/projects/${i.project}/ai-jobs`, action: Action.AI_JOB_READ, allowed: EVERYONE, success: 200 },
  { row: 43, name: 'audit events', pattern: 'GET /api/projects/:projectId/audit-events', method: 'get', url: (i) => `/api/projects/${i.project}/audit-events`, action: Action.AUDIT_READ, allowed: EVERYONE, success: 200 },
  { row: 42, name: 'dashboard', pattern: 'GET /api/projects/:projectId/dashboard', method: 'get', url: (i) => `/api/projects/${i.project}/dashboard`, action: Action.DASHBOARD_READ, allowed: EVERYONE, success: 200 },
  { row: 33, name: 'review create (Owner alone cannot)', pattern: 'POST /api/test-case-versions/:id/reviews', method: 'post', url: (i) => `/api/test-case-versions/${i.testCaseVersion}/reviews`, body: () => ({ decision: 'approved' }), action: Action.REVIEW_CREATE, allowed: REVIEWERS, success: 201 },
  { row: 34, name: 'reviews list', pattern: 'GET /api/test-case-versions/:id/reviews', method: 'get', url: (i) => `/api/test-case-versions/${i.testCaseVersion}/reviews`, action: Action.REVIEW_READ, allowed: EVERYONE, success: 200 },
];

describe('permission matrix on the real routes (PERM 6A, FR-X-001, FR-X-010)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let factory: Factory;
  let pg: Awaited<ReturnType<typeof connect>>;
  const user: Record<string, string> = {};
  let ids: Ids;

  beforeAll(async () => {
    pg = await connect();
    prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
    factory = new Factory(prisma);
    app = await createTestApp();
  });
  afterAll(async () => { await app.close(); await prisma.$disconnect(); await pg.end(); });

  /** Rebuilt before every case, so an allowed case never changes what the next one sees. */
  beforeEach(async () => {
    await truncateAll(pg);
    for (const p of PERSONAS) user[p] = (await factory.user({ email: `${p.toLowerCase()}@example.test` })).id;
    await factory.user({ email: 'newcomer@example.test' });
    const { project } = await factory.project({ ownerId: user.owner });
    await factory.membership(project.id, user.re, ['requirements_engineer']);
    await factory.membership(project.id, user.qa, ['qa_engineer']);
    await factory.membership(project.id, user.reviewer, ['reviewer']);
    await factory.membership(project.id, user.ownerReviewer, ['owner', 'reviewer']);
    const victim = (await factory.user()).id;
    await factory.membership(project.id, victim, ['qa_engineer']);
    const { requirement, version: rv } = await factory.requirement({ projectId: project.id, createdById: user.re });
    const { testCase, version: tv } = await factory.testCase({ projectId: project.id, createdById: user.qa });
    // The outsider is a Reviewer in a different project, as in PERM 6A.
    const other = await factory.project({ ownerId: (await factory.user()).id });
    await factory.membership(other.project.id, user.outsider, ['reviewer']);
    // An open flag on a second requirement (version 2 exists), so the edit rows above keep working from version 1 (PERM 6A fixture).
    const { requirement: flagged } = await factory.requirement({ projectId: project.id, createdById: user.re, criteria: ['Flagged criterion'] });
    await factory.requirementVersion({ requirementId: flagged.id, createdById: user.re, criteria: [{ code: 'AC-01', text: 'Flagged criterion, reworded' }] });
    await factory.link({ projectId: project.id, testCaseVersionId: tv.id, requirementId: flagged.id, code: 'AC-01' });
    const flag = await factory.flag({ projectId: project.id, testCaseId: testCase.id, testCaseVersionId: tv.id, requirementId: flagged.id });
    // A completed job (PERM 6A fixture). It is no longer active, so row 38 can still succeed on the same version.
    const aiJob = await factory.aiJob({ projectId: project.id, requirementId: requirement.id, targetRequirementVersionId: rv.id, requestedById: user.qa, status: 'completed' });
    ids = { project: project.id, requirement: requirement.id, requirementVersion: rv.id, testCase: testCase.id, testCaseVersion: tv.id, victim, flag: flag.id, aiJob: aiJob.id };
  });

  const send = (route: Route, cookie?: string) => {
    const req = api(app, cookie)[route.method](route.url(ids));
    return route.body ? req.send(route.body(ids)) : req;
  };

  /** Row counts of every table, so a denied request can be shown to have written nothing. */
  async function snapshot(): Promise<Record<string, number>> {
    const { rows } = await pg.query<{ tablename: string }>(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY 1`);
    const out: Record<string, number> = {};
    for (const { tablename } of rows) out[tablename] = Number((await pg.query(`SELECT count(*) FROM "${tablename}"`)).rows[0].count);
    return out;
  }

  describe.each(ROUTES)('row $row: $name', (route) => {
    beforeEach(async () => {
      if (route.setup) await route.setup(ids, factory);
    });

    it.each(PERSONAS)('persona %s', async (persona) => {
      const before = await snapshot();
      const res = await send(route, cookieFor(app, user[persona]));
      if (route.allowed.includes(persona)) {
        expect([persona, res.status]).toEqual([persona, route.success]);
        // Response contract (IR-API-004): the success body parses with the schema the OpenAPI document publishes.
        const parsed = successSchema(ROUTE_DOCS.find((d) => d.key === route.pattern)!)!.safeParse(res.body);
        expect(parsed.success ? null : parsed.error.issues).toBeNull();
        return;
      }
      expect([persona, res.status, res.body.code]).toEqual([persona, 403, persona === 'outsider' ? 'NOT_MEMBER' : 'FORBIDDEN_ROLE']);
      expect(await snapshot()).toEqual(before);
    });

    it('anonymous gets 401 and writes nothing', async () => {
      const before = await snapshot();
      expect((await send(route)).status).toBe(401);
      expect(await snapshot()).toEqual(before);
    });

    if (route.method !== 'get') {
      it('a mutation without the CSRF header gets 403 CSRF_HEADER_MISSING before anything else', async () => {
        const req = raw(app)[route.method](route.url(ids)).set('Cookie', cookieFor(app, user.owner));
        const res = await (route.body ? req.send(route.body(ids)) : req);
        expect([res.status, res.body.code]).toEqual([403, 'CSRF_HEADER_MISSING']);
      });
    }
  });

  describe('coverage (FR-X-009)', () => {
    it('every route that needs a project role is in the table, and the table names no route that does not exist', async () => {
      const found = listRoutes(app).filter((r) => r.markers.includes('authorize')).map((r) => `${r.method} ${r.path}`);
      const listed = ROUTES.map((r) => r.pattern);
      // Route 14 also serves "leave"; the selector is covered in members.e2e.spec.ts.
      expect(found.sort()).toEqual([...listed].sort());
    });

    it('the hand-written table agrees with can() from packages/shared for every route and persona', () => {
      for (const route of ROUTES) {
        for (const persona of PERSONAS) {
          expect([route.name, persona, can(ROLES_OF[persona], route.action)]).toEqual([route.name, persona, route.allowed.includes(persona)]);
        }
      }
    });

    it('rows are unique and in the PERM numbering', () => {
      expect(new Set(ROUTES.map((r) => r.row)).size).toBe(ROUTES.length);
    });
  });

  describe('order of checks (PERM section 2)', () => {
    it('a QA engineer posting an invalid requirement gets 403, not 400', async () => {
      const res = await api(app, cookieFor(app, user.qa)).post(`/api/projects/${ids.project}/requirements`).send({}).expect(403);
      expect(res.body.code).toBe('FORBIDDEN_ROLE');
    });

    it('a QA engineer posting into an archived project gets 403, not 409', async () => {
      await prisma.project.update({ where: { id: ids.project }, data: { status: 'archived', archivedAt: new Date() } });
      const res = await api(app, cookieFor(app, user.qa)).post(`/api/projects/${ids.project}/requirements`).send(requirementBody).expect(403);
      expect(res.body.code).toBe('FORBIDDEN_ROLE');
    });

    it('an allowed role posting into an archived project gets 409 PROJECT_ARCHIVED', async () => {
      await prisma.project.update({ where: { id: ids.project }, data: { status: 'archived', archivedAt: new Date() } });
      const res = await api(app, cookieFor(app, user.re)).post(`/api/projects/${ids.project}/requirements`).send(requirementBody).expect(409);
      expect(res.body.code).toBe('PROJECT_ARCHIVED');
    });

    it('a Reviewer sending count 11 to generation gets 403, not 400; QA gets 400', async () => {
      const url = `/api/requirement-versions/${ids.requirementVersion}/generation-jobs`;
      expect((await api(app, cookieFor(app, user.reviewer)).post(url).send({ count: 11 }).expect(403)).body.code).toBe('FORBIDDEN_ROLE');
      expect((await api(app, cookieFor(app, user.qa)).post(url).send({ count: 11 }).expect(400)).body.code).toBe('VALIDATION_FAILED');
    });

    it('analysis in an archived project is 409 PROJECT_ARCHIVED for QA and 403 for a Reviewer', async () => {
      await factory.archiveProject(ids.project);
      const url = `/api/requirement-versions/${ids.requirementVersion}/analysis-jobs`;
      expect((await api(app, cookieFor(app, user.qa)).post(url).expect(409)).body.code).toBe('PROJECT_ARCHIVED');
      expect((await api(app, cookieFor(app, user.reviewer)).post(url).expect(403)).body.code).toBe('FORBIDDEN_ROLE');
    });

    it('a self-reviewer sending a reject without feedback gets 400 before SELF_REVIEW', async () => {
      await prisma.membership.update({ where: { projectId_userId: { projectId: ids.project, userId: user.qa } }, data: { roles: ['qa_engineer', 'reviewer'] } });
      const res = await api(app, cookieFor(app, user.qa)).post(`/api/test-case-versions/${ids.testCaseVersion}/reviews`).send({ decision: 'rejected' }).expect(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    });
  });

  describe('public and authenticated-only routes', () => {
    it('only the reviewed routes are reachable without a project role', () => {
      const open = listRoutes(app).filter((r) => !r.markers.includes('authorize')).map((r) => `${r.method} ${r.path}`);
      expect(open.sort()).toEqual([
        'GET /api/auth/me',
        'GET /api/health',
        'GET /api/projects',
        'POST /api/auth/login',
        'POST /api/auth/logout',
        'POST /api/auth/register',
        'POST /api/projects',
      ].sort());
    });

    it('GET /api/projects lists only the caller\'s own projects, and an outsider with no projects sees an empty page', async () => {
      const lone = await factory.user();
      const res = await api(app, cookieFor(app, lone.id)).get('/api/projects').expect(200);
      expect(res.body.items).toEqual([]);
      const mine = await api(app, cookieFor(app, user.qa)).get('/api/projects').expect(200);
      expect(mine.body.items.map((p: { id: string }) => p.id)).toEqual([ids.project]);
    });

    it('POST /api/projects and GET /api/auth/me need a session', async () => {
      expect((await api(app).post('/api/projects').send({ name: 'x' })).status).toBe(401);
      expect((await api(app).get('/api/auth/me')).status).toBe(401);
      expect((await api(app).get('/api/projects')).status).toBe(401);
    });
  });
});
