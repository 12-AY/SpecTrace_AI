/** Latency targets in milliseconds at the 95th percentile (NFR-PERF-001..003). */
export const TARGET = { list: 300, dashboard: 500, mutation: 500 } as const;

export interface Result {
  name: string;
  target: number;
  n: number;
  p50: number;
  p95: number;
  max: number;
  ok: boolean;
}

/** The value at ceil(0.95 * n) - 1 of the sorted samples. */
export const percentile = (sorted: number[], p: number) => sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)];

export function summarise(name: string, target: number, samples: number[]): Result {
  const sorted = [...samples].sort((a, b) => a - b);
  const p95 = percentile(sorted, 0.95);
  return { name, target, n: samples.length, p50: percentile(sorted, 0.5), p95, max: sorted[sorted.length - 1], ok: p95 <= target };
}
