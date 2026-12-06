import { Controller, Delete, Get, Patch, Post } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { Action } from '@spectrace/shared';
import { SessionService } from '../../src/auth/session.service';
import { Authorize, Ctx } from '../../src/authz/decorators/authorize';
import { AppLogger } from '../../src/core/logging/app-logger';
import type { ProjectContext } from '../../src/authz/request-context';
import { Factory } from '../factories';
import { connect, truncateAll } from '../setup/db';
import { api, raw } from '../setup/http';
import { createProbeApp } from '../setup/test-app';

const echo = (ctx: ProjectContext) => ({ userId: ctx.userId, projectId: ctx.projectId, roles: ctx.roles });

@Controller('probe')
class AccessProbe {
  @Get('projects/:projectId') @Authorize(Action.PROJECT_READ, { resource: 'project', param: 'projectId' })
  projectRead(@Ctx() c: ProjectContext) { return echo(c); }
  @Patch('projects/:projectId') @Authorize(Action.PROJECT_UPDATE, { resource: 'project', param: 'projectId' })
  projectUpdate(@Ctx() c: ProjectContext) { return echo(c); }
  @Get('requirements/:id') @Authorize(Action.REQUIREMENT_READ, { resource: 'requirement', param: 'id' })
  requirementRead(@Ctx() c: ProjectContext) { return echo(c); }
  @Post('requirements/:id/edit') @Authorize(Action.REQUIREMENT_EDIT, { resource: 'requirement', param: 'id' })
  requirementEdit(@Ctx() c: ProjectContext) { return echo(c); }
  @Get('requirement-versions/:id') @Authorize(Action.REQUIREMENT_READ, { resource: 'requirementVersion', param: 'id' })
  requirementVersionRead(@Ctx() c: ProjectContext) { return echo(c); }
  @Get('test-cases/:id') @Authorize(Action.TEST_CASE_READ, { resource: 'testCase', param: 'id' })
  testCaseRead(@Ctx() c: ProjectContext) { return echo(c); }
  @Post('test-cases/:id/edit') @Authorize(Action.TEST_CASE_EDIT, { resource: 'testCase', param: 'id' })
  testCaseEdit(@Ctx() c: ProjectContext) { return echo(c); }
  @Get('test-case-versions/:id') @Authorize(Action.TEST_CASE_READ, { resource: 'testCaseVersion', param: 'id' })
  testCaseVersionRead(@Ctx() c: ProjectContext) { return echo(c); }
  @Post('test-case-versions/:id/review') @Authorize(Action.REVIEW_CREATE, { resource: 'testCaseVersion', param: 'id' })
  review(@Ctx() c: ProjectContext) { return echo(c); }
  @Get('impact-flags/:id') @Authorize(Action.FLAG_READ, { resource: 'impactFlag', param: 'id' })
  flagRead(@Ctx() c: ProjectContext) { return echo(c); }
  @Post('impact-flags/:id/resolve') @Authorize(Action.FLAG_RESOLVE, { resource: 'impactFlag', param: 'id' })
  flagResolve(@Ctx() c: ProjectContext) { return echo(c); }
  @Get('ai-jobs/:id') @Authorize(Action.AI_JOB_READ, { resource: 'aiJob', param: 'id' })
  aiJobRead(@Ctx() c: ProjectContext) { return echo(c); }
  @Delete('projects/:projectId/members/:userId')
  @Authorize(({ userId, params }) => (params.userId === userId ? Action.MEMBER_LEAVE : Action.MEMBER_REMOVE), { resource: 'project', param: 'projectId' })
  memberDelete(@Ctx() c: ProjectContext) { return echo(c); }
  @Get('unmarked') unmarked() { return { ok: true }; }
}

type Persona = 'owner' | 're' | 'qa' | 'reviewer' | 'ownerReviewer' | 'outsider';
const PERSONAS: Persona[] = ['owner', 're', 'qa', 'reviewer', 'ownerReviewer', 'outsider'];
const MEMBERS: Persona[] = ['owner', 're', 'qa', 'reviewer', 'ownerReviewer'];
const ALL_MEMBERS = MEMBERS;

describe('ProjectAccessGuard (FR-X-002..009, PERM section 2)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let pg: Awaited<ReturnType<typeof connect>>;
  let factory: Factory;
  let sessions: SessionService;
  const user: Record<string, { id: string }> = {};
  const ids: Record<string, string> = {};
  let otherProjectId: string;
  let otherRequirementId: string;

  const cookie = (p: Persona) => `st_session=${sessions.issue(user[p].id)}`;

  beforeAll(async () => {
    pg = await connect();
    prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
    factory = new Factory(prisma);
    app = await createProbeApp([AccessProbe]);
    sessions = app.get(SessionService);
  });
  afterAll(async () => { await app.close(); await prisma.$disconnect(); await pg.end(); });

  beforeEach(async () => {
    await truncateAll(pg);
    for (const p of PERSONAS) user[p] = await factory.user({ email: `${p.toLowerCase()}@example.test` });
    const { project } = await factory.project({ ownerId: user.owner.id });
    ids.project = project.id;
    await factory.membership(project.id, user.re.id, ['requirements_engineer']);
    await factory.membership(project.id, user.qa.id, ['qa_engineer']);
    await factory.membership(project.id, user.reviewer.id, ['reviewer']);
    await factory.membership(project.id, user.ownerReviewer.id, ['owner', 'reviewer']);
    const { requirement, version: rv } = await factory.requirement({ projectId: project.id, createdById: user.owner.id });
    ids.requirement = requirement.id;
    ids.requirementVersion = rv.id;
    await prisma.requirementVersion.create({ data: { projectId: project.id, requirementId: requirement.id, versionNumber: 2, title: 't', statement: 's', createdById: user.owner.id } });
    const { testCase, version: tv } = await factory.testCase({ projectId: project.id, createdById: user.qa.id });
    ids.testCase = testCase.id;
    ids.testCaseVersion = tv.id;
    const flag = await prisma.impactFlag.create({ data: { projectId: project.id, testCaseId: testCase.id, testCaseVersionId: tv.id, requirementId: requirement.id, fromRequirementVersion: 1, toRequirementVersion: 2 } });
    ids.flag = flag.id;
    const job = await prisma.aiJob.create({ data: { projectId: project.id, requirementId: requirement.id, targetRequirementVersionId: rv.id, requestedById: user.owner.id, type: 'analysis' } });
    ids.aiJob = job.id;
    // a second project the outsider owns, with its own requirement
    const other = await factory.project({ ownerId: user.outsider.id });
    otherProjectId = other.project.id;
    otherRequirementId = (await factory.requirement({ projectId: other.project.id, createdById: user.outsider.id })).requirement.id;
  });

  // Hand-written from docs/PLATFORM_PERMISSIONS.md section 2. Deliberately independent of PERMISSIONS in packages/shared.
  const MATRIX: { name: string; method: 'get' | 'post' | 'patch'; url: () => string; allowed: Persona[]; success: number; resource: string }[] = [
    { name: 'project read', method: 'get', url: () => `/api/probe/projects/${ids.project}`, allowed: ALL_MEMBERS, success: 200, resource: 'project' },
    { name: 'project update', method: 'patch', url: () => `/api/probe/projects/${ids.project}`, allowed: ['owner', 'ownerReviewer'], success: 200, resource: 'project' },
    { name: 'requirement read', method: 'get', url: () => `/api/probe/requirements/${ids.requirement}`, allowed: ALL_MEMBERS, success: 200, resource: 'requirement' },
    { name: 'requirement edit', method: 'post', url: () => `/api/probe/requirements/${ids.requirement}/edit`, allowed: ['owner', 're', 'ownerReviewer'], success: 201, resource: 'requirement' },
    { name: 'requirement version read', method: 'get', url: () => `/api/probe/requirement-versions/${ids.requirementVersion}`, allowed: ALL_MEMBERS, success: 200, resource: 'requirementVersion' },
    { name: 'test case read', method: 'get', url: () => `/api/probe/test-cases/${ids.testCase}`, allowed: ALL_MEMBERS, success: 200, resource: 'testCase' },
    { name: 'test case edit', method: 'post', url: () => `/api/probe/test-cases/${ids.testCase}/edit`, allowed: ['owner', 'qa', 'ownerReviewer'], success: 201, resource: 'testCase' },
    { name: 'test case version read', method: 'get', url: () => `/api/probe/test-case-versions/${ids.testCaseVersion}`, allowed: ALL_MEMBERS, success: 200, resource: 'testCaseVersion' },
    { name: 'review (Owner alone cannot)', method: 'post', url: () => `/api/probe/test-case-versions/${ids.testCaseVersion}/review`, allowed: ['reviewer', 'ownerReviewer'], success: 201, resource: 'testCaseVersion' },
    { name: 'flag read', method: 'get', url: () => `/api/probe/impact-flags/${ids.flag}`, allowed: ALL_MEMBERS, success: 200, resource: 'impactFlag' },
    { name: 'flag resolve (Reviewer only)', method: 'post', url: () => `/api/probe/impact-flags/${ids.flag}/resolve`, allowed: ['reviewer', 'ownerReviewer'], success: 201, resource: 'impactFlag' },
    { name: 'ai job read', method: 'get', url: () => `/api/probe/ai-jobs/${ids.aiJob}`, allowed: ALL_MEMBERS, success: 200, resource: 'aiJob' },
  ];

  describe.each(MATRIX)('$name', (route) => {
    it.each(PERSONAS)('persona %s', async (persona) => {
      const res = await api(app, cookie(persona))[route.method](route.url());
      if (route.allowed.includes(persona)) {
        expect(res.status).toBe(route.success);
        expect(res.body.projectId).toBe(ids.project);
        expect(res.body.userId).toBe(user[persona].id);
      } else if (persona === 'outsider') {
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('NOT_MEMBER');
      } else {
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('FORBIDDEN_ROLE');
      }
    });
    it('anonymous gets 401, and a mutating request without the CSRF header gets 403 first', async () => {
      const anon = await api(app)[route.method](route.url());
      expect(anon.status).toBe(401);
      if (route.method !== 'get') {
        const noHeader = await raw(app)[route.method](route.url());
        expect(noHeader.status).toBe(403);
        expect(noHeader.body.code).toBe('CSRF_HEADER_MISSING');
      }
    });
  });

  it('exposes the resolved project and the caller roles (from the database) to the handler', async () => {
    const res = await api(app, cookie('ownerReviewer')).get(`/api/probe/projects/${ids.project}`).expect(200);
    expect(res.body.roles.sort()).toEqual(['owner', 'reviewer']);
  });

  describe('ids (FR-X-003, FR-X-004)', () => {
    it.each(['abc', '123', 'not-a-uuid', '00000000-0000-4000-8000-00000000000', '00000000-0000-4000-8000-0000000000000', "1'; DROP TABLE project;--"])(
      'malformed id %j gives 404, never 500',
      async (bad) => {
        const res = await api(app, cookie('owner')).get(`/api/probe/projects/${encodeURIComponent(bad)}`);
        expect(res.status).toBe(404);
        expect(res.body.code).toBe('NOT_FOUND');
      },
    );
    it('an unknown but well-formed id gives 404, for every resource kind', async () => {
      const unknown = '99999999-9999-4999-8999-999999999999';
      for (const path of ['projects', 'requirements', 'requirement-versions', 'test-cases', 'test-case-versions', 'impact-flags', 'ai-jobs']) {
        const res = await api(app, cookie('owner')).get(`/api/probe/${path}/${unknown}`);
        expect([path, res.status, res.body.code]).toEqual([path, 404, 'NOT_FOUND']);
      }
    });
    it('a resource in someone else\'s project gives 403 NOT_MEMBER, not 404 and not data', async () => {
      const res = await api(app, cookie('owner')).get(`/api/probe/requirements/${otherRequirementId}`).expect(403);
      expect(res.body.code).toBe('NOT_MEMBER');
      expect(JSON.stringify(res.body)).not.toContain(otherProjectId);
    });
    it('a member of project B cannot reach project A even with a valid id for each kind', async () => {
      for (const [path, id] of [['projects', ids.project], ['requirements', ids.requirement], ['test-cases', ids.testCase], ['test-case-versions', ids.testCaseVersion], ['impact-flags', ids.flag], ['ai-jobs', ids.aiJob]]) {
        const res = await api(app, cookie('outsider')).get(`/api/probe/${path}/${id}`);
        expect([path, res.status, res.body.code]).toEqual([path, 403, 'NOT_MEMBER']);
      }
    });
  });

  describe('roles are read from the database on every request (FR-X-007)', () => {
    it('losing the Reviewer role takes effect on the next request with the same cookie', async () => {
      const c = cookie('reviewer');
      await api(app, c).post(`/api/probe/test-case-versions/${ids.testCaseVersion}/review`).expect(201);
      await prisma.membership.update({ where: { projectId_userId: { projectId: ids.project, userId: user.reviewer.id } }, data: { roles: ['qa_engineer'] } });
      const res = await api(app, c).post(`/api/probe/test-case-versions/${ids.testCaseVersion}/review`).expect(403);
      expect(res.body.code).toBe('FORBIDDEN_ROLE');
    });
    it('being removed from the project gives NOT_MEMBER on the next request', async () => {
      const c = cookie('qa');
      await api(app, c).get(`/api/probe/projects/${ids.project}`).expect(200);
      await prisma.membership.delete({ where: { projectId_userId: { projectId: ids.project, userId: user.qa.id } } });
      const res = await api(app, c).get(`/api/probe/projects/${ids.project}`).expect(403);
      expect(res.body.code).toBe('NOT_MEMBER');
    });
    it('gaining a role is also immediate', async () => {
      const c = cookie('qa');
      await api(app, c).post(`/api/probe/requirements/${ids.requirement}/edit`).expect(403);
      await prisma.membership.update({ where: { projectId_userId: { projectId: ids.project, userId: user.qa.id } }, data: { roles: ['qa_engineer', 'requirements_engineer'] } });
      await api(app, c).post(`/api/probe/requirements/${ids.requirement}/edit`).expect(201);
    });
  });

  describe('action selector: leaving yourself vs removing someone else (route 14)', () => {
    const del = (as: Persona, target: Persona) => api(app, cookie(as)).delete(`/api/probe/projects/${ids.project}/members/${user[target].id}`);
    it('any member may remove themselves (MEMBER_LEAVE)', async () => {
      for (const p of ALL_MEMBERS) expect((await del(p, p)).status).toBe(200);
    });
    it('only the Owner may remove someone else (MEMBER_REMOVE)', async () => {
      expect((await del('owner', 'qa')).status).toBe(200);
      expect((await del('ownerReviewer', 're')).status).toBe(200);
      for (const p of ['re', 'qa', 'reviewer'] as Persona[]) {
        const res = await del(p, 'owner');
        expect([p, res.status, res.body.code]).toEqual([p, 403, 'FORBIDDEN_ROLE']);
      }
    });
    it('an outsider cannot leave a project they are not in', async () => {
      const res = await del('outsider', 'outsider');
      expect(res.body.code).toBe('NOT_MEMBER');
    });
  });

  describe('default deny (FR-X-009)', () => {
    it('a route with no marker is denied with 403 FORBIDDEN_ROLE even with a valid session', async () => {
      const warn = jest.spyOn(app.get(AppLogger), 'warn');
      const res = await api(app, cookie('owner')).get('/api/probe/unmarked').expect(403);
      expect(res.body.code).toBe('FORBIDDEN_ROLE');
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('no authorization marker'), expect.objectContaining({ route: '/api/probe/unmarked' }));
      warn.mockRestore();
    });
    it('and 401 without a session', async () => {
      await api(app).get('/api/probe/unmarked').expect(401);
    });
  });

  it('a denied request writes nothing (FR-X-010)', async () => {
    const counts = async () => (await pg.query(`SELECT (SELECT count(*) FROM review) r, (SELECT count(*) FROM audit_event) a, (SELECT count(*) FROM membership) m`)).rows[0];
    const before = await counts();
    await api(app, cookie('qa')).post(`/api/probe/test-case-versions/${ids.testCaseVersion}/review`).expect(403);
    await api(app, cookie('outsider')).post(`/api/probe/test-case-versions/${ids.testCaseVersion}/review`).expect(403);
    expect(await counts()).toEqual(before);
  });
});
