import { Injectable } from '@nestjs/common';
import type { Membership, User } from '@prisma/client';
import { type AddMemberInput, type MemberChangeResult, type MemberDto, type Page, type PaginationQuery, Role, type WarningCode, offsetOf } from '@spectrace/shared';
import { AuditWriter } from '../audit/audit.writer';
import { DomainError } from '../core/errors/domain-error';
import { PrismaService, type Tx } from '../core/prisma/prisma.service';
import { type LockedMembership, MembershipRepository } from './membership.repository';
import { ProjectRepository } from './project.repository';
import { hasRole, sortRoles } from './role-utils';

export const toMemberDto = (m: Membership & { user: User }): MemberDto => ({
  userId: m.userId,
  email: m.user.email,
  displayName: m.user.displayName,
  roles: sortRoles(m.roles as unknown as Role[]),
  addedAt: m.createdAt.toISOString(),
});

type After = LockedMembership[];

@Injectable()
export class MembersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectRepository,
    private readonly memberships: MembershipRepository,
    private readonly audit: AuditWriter,
  ) {}

  async list(projectId: string, query: PaginationQuery): Promise<Page<MemberDto>> {
    const where = { projectId };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.membership.count({ where }),
      this.prisma.membership.findMany({
        where,
        orderBy: [{ createdAt: 'asc' }, { userId: 'asc' }],
        skip: offsetOf(query),
        take: query.pageSize,
        include: { user: true },
      }),
    ]);
    return { items: rows.map(toMemberDto), page: query.page, pageSize: query.pageSize, total };
  }

  /**
   * FR-PRJ-005..009. Unknown emails get the same 404 body whatever the reason (no account enumeration beyond
   * what the Owner already needs). A duplicate raises a unique violation, mapped by the filter to ALREADY_MEMBER.
   */
  add(projectId: string, actorId: string, input: AddMemberInput): Promise<MemberDto> {
    return this.prisma.transaction(async (tx) => {
      await this.projects.requireActive(tx, projectId);
      const user = await tx.user.findUnique({ where: { email: input.email } });
      if (!user) throw new DomainError('USER_NOT_FOUND');
      const roles = sortRoles(input.roles);
      const member = await this.memberships.create(tx, { projectId, userId: user.id, roles, addedById: actorId });
      await this.audit.record(tx, {
        projectId,
        actorId,
        entityType: 'membership',
        entityId: user.id,
        action: 'membership.added',
        data: { roles },
      });
      return toMemberDto(member);
    });
  }

  /** FR-PRJ-008/011/012: runs under the all-memberships lock so concurrent demotions are serialised. */
  changeRoles(projectId: string, actorId: string, targetUserId: string, newRoles: Role[]): Promise<MemberChangeResult> {
    return this.prisma.transaction(async (tx) => {
      const current = await this.lockedState(tx, projectId, targetUserId);
      const roles = sortRoles(newRoles);
      const after: After = current.all.map((m) => (m.userId === targetUserId ? { userId: m.userId, roles } : m));
      this.assertOwnerRemains(after);

      const member = await this.memberships.updateRoles(tx, projectId, targetUserId, roles);
      await this.audit.record(tx, {
        projectId,
        actorId,
        entityType: 'membership',
        entityId: targetUserId,
        action: 'membership.roles_changed',
        data: { before: sortRoles(current.target.roles), after: roles },
      });
      return { member: toMemberDto(member), warnings: this.warningsFor(after) };
    });
  }

  /** Removal and leaving share one path; the guard already decided who may do which (route 14). */
  remove(projectId: string, actorId: string, targetUserId: string): Promise<MemberChangeResult> {
    return this.prisma.transaction(async (tx) => {
      const current = await this.lockedState(tx, projectId, targetUserId);
      const after: After = current.all.filter((m) => m.userId !== targetUserId);
      this.assertOwnerRemains(after);

      await this.memberships.remove(tx, projectId, targetUserId);
      await this.audit.record(tx, {
        projectId,
        actorId,
        entityType: 'membership',
        entityId: targetUserId,
        action: 'membership.removed',
        data: { roles: sortRoles(current.target.roles), self: actorId === targetUserId },
      });
      return { member: null, warnings: this.warningsFor(after) };
    });
  }

  /** Archived check, then lock all memberships in a fixed order, then find the target (404 if not a member: PERM 3.5). */
  private async lockedState(tx: Tx, projectId: string, targetUserId: string) {
    await this.projects.requireActive(tx, projectId);
    const all = await this.memberships.lockAllForUpdate(tx, projectId);
    const target = all.find((m) => m.userId === targetUserId);
    if (!target) throw new DomainError('NOT_FOUND');
    return { all, target };
  }

  private assertOwnerRemains(after: After): void {
    if (!after.some((m) => hasRole(m.roles, Role.OWNER))) throw new DomainError('LAST_OWNER');
  }

  /** NO_REVIEWER: nobody left who can review, so drafts could never be approved (PERM 5.2). Allowed but flagged. */
  private warningsFor(after: After): WarningCode[] {
    return after.some((m) => hasRole(m.roles, Role.REVIEWER)) ? [] : ['NO_REVIEWER'];
  }
}
