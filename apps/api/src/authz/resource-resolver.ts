import { Injectable } from '@nestjs/common';
import { PrismaService } from '../core/prisma/prisma.service';
import type { ResourceKind } from './decorators/authorize';

type Lookup = (id: string) => Promise<string | null>;

/**
 * Maps a resource id to the project that owns it with one indexed single-row query
 * (PLATFORM_PERMISSIONS.md section 3.2). Every version, flag and job row carries a
 * denormalised project_id, so no resolver needs a join. Returns null when the id is unknown.
 */
@Injectable()
export class ResourceResolver {
  private readonly lookups: Record<ResourceKind, Lookup>;

  constructor(prisma: PrismaService) {
    const pick = async <T extends { projectId: string } | null>(row: Promise<T>) => (await row)?.projectId ?? null;
    const select = { projectId: true } as const;
    this.lookups = {
      project: async (id) => ((await prisma.project.findUnique({ where: { id }, select: { id: true } }))?.id ?? null),
      requirement: (id) => pick(prisma.requirement.findUnique({ where: { id }, select })),
      requirementVersion: (id) => pick(prisma.requirementVersion.findUnique({ where: { id }, select })),
      testCase: (id) => pick(prisma.testCase.findUnique({ where: { id }, select })),
      testCaseVersion: (id) => pick(prisma.testCaseVersion.findUnique({ where: { id }, select })),
      impactFlag: (id) => pick(prisma.impactFlag.findUnique({ where: { id }, select })),
      aiJob: (id) => pick(prisma.aiJob.findUnique({ where: { id }, select })),
    };
  }

  projectIdOf(kind: ResourceKind, id: string): Promise<string | null> {
    return this.lookups[kind](id);
  }
}
