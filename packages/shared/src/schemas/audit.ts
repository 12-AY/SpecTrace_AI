import { z } from 'zod';
import { AUDIT_ENTITY_TYPES } from '../enums';
import { paginationQuerySchema } from '../pagination';
import { uuidSchema } from './common';

/** Route 43: read-only audit list of one project. */
export const auditEventListQuerySchema = paginationQuerySchema.extend({
  entityType: z.enum(AUDIT_ENTITY_TYPES).optional(),
  entityId: uuidSchema.optional(),
});
export type AuditEventListQuery = z.infer<typeof auditEventListQuerySchema>;
