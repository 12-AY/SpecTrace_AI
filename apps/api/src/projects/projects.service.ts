import { Injectable } from '@nestjs/common';
import type { Project } from '@prisma/client';
import { type CreateProjectInput, type Page, type PaginationQuery, type ProjectDto, Role, type UpdateProjectInput, offsetOf } from '@spectrace/shared';
import { AuditWriter } from '../audit/audit.writer';
import { DomainError } from '../core/errors/domain-error';
import { PrismaService } from '../core/prisma/prisma.service';
import { ProjectRepository } from './project.repository';
import { sortRoles } from './role-utils';

export const toProjectDto = (project: Project, myRoles: Role[]): ProjectDto => ({
  id: project.id,
  name: project.name,
  description: project.description,
  status: project.status,
  createdAt: project.createdAt.toISOString(),
  updatedAt: project.updatedAt.toISOString(),
  archivedAt: project.archivedAt?.toISOString() ?? null,
  myRoles: sortRoles(myRoles),
});

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectRepository,
    private readonly audit: AuditWriter,
  ) {}

  /** FR-PRJ-001/002: the project, the creator's Owner membership and the audit event commit together. */
  create(userId: string, input: CreateProjectInput): Promise<ProjectDto> {
    return this.prisma.transaction(async (tx) => {
      const project = await tx.project.create({ data: { name: input.name, description: input.description || null, createdById: userId } });
      await tx.membership.create({ data: { projectId: project.id, userId, roles: [Role.OWNER], addedById: null } });
      await this.audit.record(tx, {
        projectId: project.id,
        actorId: userId,
        entityType: 'project',
        entityId: project.id,
        action: 'project.created',
        data: { name: project.name },
      });
      return toProjectDto(project, [Role.OWNER]);
    });
  }

  /** FR-PRJ-004: only projects where the caller holds a membership, newest first. */
  async listMine(userId: string, query: PaginationQuery): Promise<Page<ProjectDto>> {
    const where = { memberships: { some: { userId } } };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.project.count({ where }),
      this.prisma.project.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: offsetOf(query),
        take: query.pageSize,
        include: { memberships: { where: { userId }, select: { roles: true } } },
      }),
    ]);
    return {
      items: rows.map((p) => toProjectDto(p, p.memberships[0].roles as unknown as Role[])),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  async get(projectId: string, roles: Role[]): Promise<ProjectDto> {
    const project = await this.projects.findById(this.prisma, projectId);
    if (!project) throw new DomainError('NOT_FOUND');
    return toProjectDto(project, roles);
  }

  update(projectId: string, userId: string, roles: Role[], input: UpdateProjectInput): Promise<ProjectDto> {
    return this.prisma.transaction(async (tx) => {
      await this.projects.requireActive(tx, projectId);
      const data: { name?: string; description?: string | null } = {};
      if (input.name !== undefined) data.name = input.name;
      if (input.description !== undefined) data.description = input.description || null;
      const project = await tx.project.update({ where: { id: projectId }, data });
      await this.audit.record(tx, {
        projectId,
        actorId: userId,
        entityType: 'project',
        entityId: projectId,
        action: 'project.updated',
        data: { changed: Object.keys(data) },
      });
      return toProjectDto(project, roles);
    });
  }

  /**
   * Route 9 (FR-PRJ-015). It does not call requireActive: archiving an archived project is ALREADY_ARCHIVED, not
   * PROJECT_ARCHIVED (P1 plan C-1). The conditional update takes the row exclusively, so it waits for every
   * in-flight mutation that holds the project FOR SHARE, and later mutations see 'archived'.
   */
  archive(projectId: string, userId: string, roles: Role[]): Promise<ProjectDto> {
    return this.prisma.transaction(async (tx) => {
      const { count } = await tx.project.updateMany({ where: { id: projectId, status: 'active' }, data: { status: 'archived', archivedAt: new Date() } });
      if (count === 0) throw new DomainError('ALREADY_ARCHIVED');
      await this.audit.record(tx, { projectId, actorId: userId, entityType: 'project', entityId: projectId, action: 'project.archived', data: {} });
      return toProjectDto(await tx.project.findUniqueOrThrow({ where: { id: projectId } }), roles);
    });
  }

  /** Route 10 (FR-PRJ-016): the only mutation an archived project accepts. */
  restore(projectId: string, userId: string, roles: Role[]): Promise<ProjectDto> {
    return this.prisma.transaction(async (tx) => {
      const { count } = await tx.project.updateMany({ where: { id: projectId, status: 'archived' }, data: { status: 'active', archivedAt: null } });
      if (count === 0) throw new DomainError('NOT_ARCHIVED');
      await this.audit.record(tx, { projectId, actorId: userId, entityType: 'project', entityId: projectId, action: 'project.restored', data: {} });
      return toProjectDto(await tx.project.findUniqueOrThrow({ where: { id: projectId } }), roles);
    });
  }
}
