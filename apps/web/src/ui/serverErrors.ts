import type { FieldPath, FieldValues, UseFormSetError } from 'react-hook-form';
import { ApiError } from '../api/client';

/**
 * Maps a server 400 onto form fields. Returns the messages that belong to no field, for the summary.
 * Anything that is not a 400 with field errors goes to the summary whole.
 */
export function applyServerErrors<T extends FieldValues>(err: unknown, setError: UseFormSetError<T>, fields: readonly string[]): string[] {
  if (!(err instanceof ApiError)) return ['Something went wrong'];
  if (err.errors.length === 0) return [err.message];
  const rest: string[] = [];
  for (const e of err.errors) {
    const root = e.path.split('.')[0];
    if (fields.includes(root)) setError(root as FieldPath<T>, { type: 'server', message: e.message });
    else rest.push(e.message);
  }
  return rest;
}
