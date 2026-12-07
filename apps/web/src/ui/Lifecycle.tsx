import { useState } from 'react';
import { ApiError } from '../api/client';
import { ErrorSummary } from './forms';

/** One archive or restore button; shows the server's message if it refuses. */
export function LifecycleButton({ archived, noun, run, pending }: { archived: boolean; noun: string; run: (action: 'archive' | 'restore') => Promise<unknown>; pending: boolean }) {
  const [message, setMessage] = useState<string[]>([]);
  const action = archived ? 'restore' : 'archive';
  return (
    <>
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (action === 'archive' && !window.confirm(`Archive this ${noun}?`)) return;
          setMessage([]);
          run(action).catch((e) => setMessage([e instanceof ApiError ? e.message : 'Something went wrong']));
        }}
      >
        {archived ? 'Restore' : 'Archive'}
      </button>
      <ErrorSummary messages={message} />
    </>
  );
}
