import type { AuditEntityType } from './enums';

/**
 * Audit actions (FR-AUD-002). Dot notation `entity.verb_past`. Stored as text,
 * validated against this list in AuditWriter, so new actions need no migration.
 * The mapped value is the entity type the event is recorded against.
 */
export const AUDIT_ACTION_ENTITY = {
  'project.created': 'project',
  'project.updated': 'project',
  'project.archived': 'project',
  'project.restored': 'project',
  'membership.added': 'membership',
  'membership.roles_changed': 'membership',
  'membership.removed': 'membership',
  'requirement.created': 'requirement',
  'requirement.version_created': 'requirement',
  'requirement.activated': 'requirement',
  'requirement.archived': 'requirement',
  'requirement.restored': 'requirement',
  'test_case.created': 'test_case',
  'test_case.version_created': 'test_case',
  'test_case.archived': 'test_case',
  'test_case.restored': 'test_case',
  'test_case_version.reviewed': 'test_case_version',
  'test_link.advanced': 'test_link',
  'impact_flag.opened': 'impact_flag',
  'impact_flag.merged': 'impact_flag',
  'impact_flag.resolved': 'impact_flag',
  'ai_job.requested': 'ai_job',
  'ai_job.completed': 'ai_job',
  'ai_job.failed': 'ai_job',
} as const satisfies Record<string, AuditEntityType>;

export type AuditAction = keyof typeof AUDIT_ACTION_ENTITY;
export const AUDIT_ACTIONS = Object.keys(AUDIT_ACTION_ENTITY) as AuditAction[];

export function isAuditAction(value: string): value is AuditAction {
  return Object.prototype.hasOwnProperty.call(AUDIT_ACTION_ENTITY, value);
}
