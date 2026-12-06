import { ArgumentsHost, Catch, ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';
import { AppLogger } from '../logging/app-logger';
import type { RequestWithId } from '../logging/request-id.middleware';
import { toErrorResponse } from './to-error-response';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger: AppLogger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<RequestWithId>();
    const res = http.getResponse<Response>();
    const { status, body, isServerFault } = toErrorResponse(exception);

    if (isServerFault) {
      const err = exception instanceof Error ? exception : new Error(String(exception));
      this.logger.error('unhandled error', {
        requestId: req.id,
        method: req.method,
        route: req.originalUrl?.split('?')[0],
        status,
        error: err.message,
        stack: err.stack,
      });
    }
    res.status(status).json(body);
  }
}
