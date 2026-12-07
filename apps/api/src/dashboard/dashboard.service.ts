import { Injectable } from '@nestjs/common';
import type { DashboardDto } from '@spectrace/shared';
import { PrismaService } from '../core/prisma/prisma.service';
import { DashboardRepository } from './dashboard.repository';

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repo: DashboardRepository,
  ) {}

  /**
   * Route 42 (FR-DSH-001..008). Computed live on every request, never cached, from one REPEATABLE READ snapshot,
   * so the figures always agree with each other and with what the lists show.
   */
  get(projectId: string): Promise<DashboardDto> {
    return this.prisma.readSnapshot(async (tx) => ({
      requirementsByStatus: await this.repo.requirementsByStatus(tx, projectId),
      pendingReviews: await this.repo.pendingReviews(tx, projectId),
      staleTests: await this.repo.staleTests(tx, projectId),
      failedJobs: await this.repo.failedJobs(tx, projectId),
      uncoveredCriteria: await this.repo.uncoveredCriteria(tx, projectId),
      noEligibleReviewer: await this.repo.noEligibleReviewer(tx, projectId),
      draftsWithoutEligibleReviewer: await this.repo.draftsWithoutEligibleReviewer(tx, projectId),
      generatedAt: new Date().toISOString(),
    }));
  }
}
