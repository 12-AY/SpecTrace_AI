import { forwardRef, useEffect, useRef, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { ApiError } from '../api/client';

interface FieldShell {
  id: string;
  label: string;
  error?: string;
  hint?: string;
}

const describedBy = (id: string, error?: string, hint?: string) => [error ? `${id}-error` : '', hint ? `${id}-hint` : ''].filter(Boolean).join(' ') || undefined;

/** Label + input + linked error/hint (IR-UI-004). */
export const TextField = forwardRef<HTMLInputElement, FieldShell & Omit<InputHTMLAttributes<HTMLInputElement>, 'id'>>(function TextField(
  { id, label, error, hint, ...rest },
  ref,
) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} ref={ref} aria-invalid={error ? true : undefined} aria-describedby={describedBy(id, error, hint)} {...rest} />
      {hint && <p id={`${id}-hint`} className="hint">{hint}</p>}
      {error && <p id={`${id}-error`} className="field-error">{error}</p>}
    </div>
  );
});

export const TextArea = forwardRef<HTMLTextAreaElement, FieldShell & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'>>(function TextArea(
  { id, label, error, hint, ...rest },
  ref,
) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <textarea id={id} ref={ref} aria-invalid={error ? true : undefined} aria-describedby={describedBy(id, error, hint)} {...rest} />
      {hint && <p id={`${id}-hint`} className="hint">{hint}</p>}
      {error && <p id={`${id}-error`} className="field-error">{error}</p>}
    </div>
  );
});

/** Form-level errors. Takes focus when it appears so keyboard and screen-reader users land on it. */
export function ErrorSummary({ messages, error }: { messages?: string[]; error?: unknown }) {
  const ref = useRef<HTMLDivElement>(null);
  const list = messages ?? (error ? [error instanceof ApiError ? error.message : 'Something went wrong'] : []);
  const signature = list.join('|');
  useEffect(() => {
    if (signature) ref.current?.focus();
  }, [signature]);
  if (list.length === 0) return null;
  return (
    <div ref={ref} className="error-summary" role="alert" tabIndex={-1}>
      <ul>
        {list.map((m) => (
          <li key={m}>{m}</li>
        ))}
      </ul>
    </div>
  );
}

export function SubmitButton({ pending, children }: { pending: boolean; children: ReactNode }) {
  return (
    <button type="submit" disabled={pending} aria-busy={pending || undefined}>
      {pending ? 'Working…' : children}
    </button>
  );
}
