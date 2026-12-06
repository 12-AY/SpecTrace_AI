import { Injectable } from '@nestjs/common';
import type { Project } from '@prisma/client';
import { DomainError } from '../core/errors/domain-error';
import type { Tx } from '../core/prisma/prisma.service';

@Injectable()
export class ProjectRepository {
  /**
   * Takes a shared row lock on the project and returns its status. Concurrent archiving needs an
   * exclusive lock, so a mutation that holds this lock cannot race an archive. Services call this
   * first in every mutating transaction (FR-X-011).
   */
  async lockForShare(tx: Tx, projectId: string): Promise<{ status: 'active' | 'archived' }> {
    const rows = await tx.$queryRaw<{ status: 'active' | 'archived' }[]>`SELECT status FROM project WHERE id = ${projectId}::uuid FOR SHARE`;
    if (rows.length === 0) throw new DomainError('NOT_FOUND');
    return rows[0];
  }

  /** The shared "is this project open for changes" check. Throws 409 PROJECT_ARCHIVED. */
  async requireActive(tx: Tx, projectId: string): Promise<void> {
    const { status } = await this.lockForShare(tx, projectId);
    if (status === 'archived') throw new DomainError('PROJECT_ARCHIVED');
  }

  findById(tx: Tx, id: string): Promise<Project | null> {
    return tx.project.findUnique({ where: { id } });
  }
}
