import type { ReactNode } from 'react';
import { ApiError } from '../api/client';

export function EmptyState({ message, action }: { message: string; action?: ReactNode }) {
  return (
    <div className="state empty" role="status">
      <p>{message}</p>
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const message = error instanceof ApiError ? error.message : 'Something went wrong';
  return (
    <div className="state error" role="alert">
      <p>{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

interface DataViewProps<T> {
  isLoading: boolean;
  error: unknown;
  data: T | undefined;
  isEmpty: (data: T) => boolean;
  emptyMessage: string;
  emptyAction?: ReactNode;
  onRetry?: () => void;
  children: (data: T) => ReactNode;
}

/** Loading, error, empty and content states in one place (SDD section 5, IR-UI-003). */
export function DataView<T>({ isLoading, error, data, isEmpty, emptyMessage, emptyAction, onRetry, children }: DataViewProps<T>) {
  if (isLoading) return <div className="state loading" aria-busy="true" role="status">Loading…</div>;
  if (error) return <ErrorState error={error} onRetry={onRetry} />;
  if (data === undefined) return null;
  if (isEmpty(data)) return <EmptyState message={emptyMessage} action={emptyAction} />;
  return <>{children(data)}</>;
}
