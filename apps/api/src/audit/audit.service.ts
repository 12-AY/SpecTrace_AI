import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { type AuditEventDto, type AuditEventListQuery, type Page, offsetOf } from '@spectrace/shared';
import { PrismaService } from '../core/prisma/prisma.service';

/** Read side of the audit log. There is no write route (FR-AUD-004): events are written only inside the mutating transactions. */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /** Route 43. Newest first, the id breaks ties; the project always comes from the path, never from the client's filters. */
  async list(projectId: string, query: AuditEventListQuery): Promise<Page<AuditEventDto>> {
    const where: Prisma.AuditEventWhereInput = {
      projectId,
      ...(query.entityType ? { entityType: query.entityType } : {}),
      ...(query.entityId ? { entityId: query.entityId } : {}),
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.auditEvent.count({ where }),
      this.prisma.auditEvent.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: offsetOf(query),
        take: query.pageSize,
        include: { actor: { select: { displayName: true } } },
      }),
    ]);
    return {
      items: rows.map((e) => ({
        id: e.id,
        entityType: e.entityType,
        entityId: e.entityId,
        action: e.action,
        actorId: e.actorId,
        actorName: e.actor?.displayName ?? null,
        data: e.data,
        createdAt: e.createdAt.toISOString(),
      })),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }
}
