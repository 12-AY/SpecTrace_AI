import { Injectable, PipeTransform } from '@nestjs/common';
import { pickErrorCode, toFieldErrors } from '@spectrace/shared';
import type { ZodTypeAny, z } from 'zod';
import { DomainError } from '../errors/domain-error';

/** Validates with a shared Zod schema and returns the parsed (trimmed, coerced) value. */
@Injectable()
export class ZodValidationPipe<S extends ZodTypeAny> implements PipeTransform<unknown, z.infer<S>> {
  constructor(private readonly schema: S) {}

  transform(value: unknown): z.infer<S> {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    throw new DomainError(pickErrorCode(result.error), undefined, toFieldErrors(result.error));
  }
}
