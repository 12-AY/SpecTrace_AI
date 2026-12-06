import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { Role } from '@spectrace/shared';
import type { Tx } from '../core/prisma/prisma.service';

export interface LockedMembership {
  userId: string;
  roles: Role[];
}

@Injectable()
export class MembershipRepository {
  /**
   * Locks every membership row of the project in user_id order and returns them. A fixed lock order
   * avoids deadlocks, and the exclusive lock serialises concurrent role changes so the last-owner
   * rule is checked against committed state (PLATFORM_ERD.md section 10).
   */
  async lockAllForUpdate(tx: Tx, projectId: string): Promise<LockedMembership[]> {
    const rows = await tx.$queryRaw<{ user_id: string; roles: Role[] }[]>`
      SELECT user_id, roles::text[] AS roles FROM membership WHERE project_id = ${projectId}::uuid ORDER BY user_id FOR UPDATE`;
    return rows.map((r) => ({ userId: r.user_id, roles: r.roles }));
  }

  create(tx: Tx, data: Prisma.MembershipUncheckedCreateInput) {
    return tx.membership.create({ data, include: { user: true } });
  }

  async updateRoles(tx: Tx, projectId: string, userId: string, roles: Role[]) {
    return tx.membership.update({ where: { projectId_userId: { projectId, userId } }, data: { roles }, include: { user: true } });
  }

  remove(tx: Tx, projectId: string, userId: string) {
    return tx.membership.delete({ where: { projectId_userId: { projectId, userId } } });
  }
}
