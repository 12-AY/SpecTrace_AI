import { ExecutionContext, createParamDecorator } from '@nestjs/common';
import type { RequestWithId } from '../../core/logging/request-id.middleware';

/** The authenticated user's id, set by SessionGuard. */
export const CurrentUserId = createParamDecorator((_data: unknown, context: ExecutionContext): string => {
  const req = context.switchToHttp().getRequest<RequestWithId>();
  return req.ctx?.userId as string;
});
