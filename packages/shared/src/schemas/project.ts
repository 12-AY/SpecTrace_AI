import { z } from 'zod';
import { LIMITS } from '../limits';
import { Role } from '../permissions';
import { emailSchema } from './auth';
import { optionalText, requiredText } from './common';

export const createProjectSchema = z.object({
  name: requiredText(LIMITS.projectName.max),
  description: optionalText(LIMITS.projectDescription.max),
});
export type CreateProjectInput = z.infer<typeof createProjectSchema>;

export const updateProjectSchema = z
  .object({
    name: requiredText(LIMITS.projectName.max).optional(),
    description: optionalText(LIMITS.projectDescription.max),
  })
  .refine((v) => v.name !== undefined || v.description !== undefined, { message: 'Nothing to update' });
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;

const roleValues = Object.values(Role) as [Role, ...Role[]];

/** 1..4 distinct roles (FR-PRJ-008/009). Duplicates are rejected, not silently merged. */
export const rolesSchema = z
  .array(z.enum(roleValues))
  .min(1, 'Choose at least one role')
  .max(roleValues.length)
  .refine((roles) => new Set(roles).size === roles.length, { message: 'Roles must be distinct' });

export const addMemberSchema = z.object({ email: emailSchema, roles: rolesSchema });
export type AddMemberInput = z.infer<typeof addMemberSchema>;

export const updateMemberRolesSchema = z.object({ roles: rolesSchema });
export type UpdateMemberRolesInput = z.infer<typeof updateMemberRolesSchema>;
