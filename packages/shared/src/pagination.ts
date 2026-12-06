import { z } from 'zod';
import { LIMITS } from './limits';
import { customIssueParams } from './validation';

/** Query parameters of every list route (FR-X-012). pageSize outside 1..100 returns INVALID_PAGE_SIZE. */
export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(LIMITS.page.min).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .superRefine((value, ctx) => {
      if (value < LIMITS.pageSize.min || value > LIMITS.pageSize.max) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `pageSize must be between ${LIMITS.pageSize.min} and ${LIMITS.pageSize.max}`,
          params: customIssueParams('INVALID_PAGE_SIZE'),
        });
      }
    })
    .default(LIMITS.pageSize.default),
});
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

/** Response envelope of every list route. */
export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export function offsetOf(query: PaginationQuery): number {
  return (query.page - 1) * query.pageSize;
}
