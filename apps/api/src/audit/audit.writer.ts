import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { AUDIT_ACTION_ENTITY, type AuditAction, type AuditEntityType, isAuditAction } from '@spectrace/shared';
import type { Tx } from '../core/prisma/prisma.service';

export interface AuditRecord {
  projectId: string;
  /** null for a system event with no user. AI worker events use the person who requested the job. */
  actorId: string | null;
  entityType: AuditEntityType;
  entityId: string;
  action: AuditAction;
  data?: Prisma.InputJsonValue;
}

/**
 * The only insert path into audit_event (FR-AUD-001/002/004). Always called with the
 * caller's transaction client so the event commits or rolls back with the change.
 * Misuse is a programming error and throws a plain Error, not a DomainError.
 */
@Injectable()
export class AuditWriter {
  async record(tx: Tx, event: AuditRecord): Promise<void> {
    if (!isAuditAction(event.action)) {
      throw new Error(`Unknown audit action "${String(event.action)}"`);
    }
    if (AUDIT_ACTION_ENTITY[event.action] !== event.entityType) {
      throw new Error(`Audit action "${event.action}" is recorded against "${AUDIT_ACTION_ENTITY[event.action]}", not "${event.entityType}"`);
    }
    await tx.auditEvent.create({
      data: {
        projectId: event.projectId,
        actorId: event.actorId,
        entityType: event.entityType,
        entityId: event.entityId,
        action: event.action,
        data: event.data ?? {},
      },
    });
  }
}
