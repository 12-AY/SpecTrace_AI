const SENSITIVE = /^(password|passwordhash|password_hash|cookie|set-cookie|authorization|token|secret|api[_-]?key|session[_-]?secret|llm[_-]?api[_-]?key)$/i;
const MAX_DEPTH = 6;

/** Returns a copy with sensitive keys replaced by "[redacted]". Never mutates the input. */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) return '[truncated]';
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (value && typeof value === 'object') {
    if (value instanceof Error) return { name: value.name, message: value.message };
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE.test(k) ? '[redacted]' : redact(v, depth + 1);
    }
    return out;
  }
  return value;
}
