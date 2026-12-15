import { z } from 'zod';

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');

/** Environment schema (SDD section 2 "Config"). Fails fast at boot with a readable list of problems. */
export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    DATABASE_URL: z.string().min(1),
    SESSION_SECRET: z.string().min(16),
    WEB_ORIGIN: z.string().url().default('http://localhost:5173'),
    COOKIE_SECURE: bool.default('false'),
    /** Register and login: requests allowed per client address in each window (FR-AUTH-013/014). */
    AUTH_RATE_LIMIT: z.coerce.number().int().min(1).default(10),
    AUTH_RATE_LIMIT_TTL_MS: z.coerce.number().int().min(1).default(60_000),
    /** Behind one reverse proxy, so the client address comes from X-Forwarded-For. */
    TRUST_PROXY: bool.default('false'),
    /** Folder of the built web app. When set, the API serves it too, so one service holds the whole site. */
    WEB_DIST_DIR: z.string().min(1).optional(),
    LLM_PROVIDER: z.enum(['mock', 'openai-compatible']).default('mock'),
    LLM_BASE_URL: z.string().url().optional(),
    LLM_MODEL: z.string().optional(),
    LLM_API_KEY: z.string().optional(),
    /** One provider call is aborted after this long (FR-AI-012). */
    LLM_TIMEOUT_MS: z.coerce.number().int().min(1).max(60_000).default(60_000),
    /** Cap on one reply. Reasoning models count their thinking against it; the free tier also limits tokens per minute. */
    LLM_MAX_TOKENS: z.coerce.number().int().min(256).max(32_768).default(4096),
    LLM_RESPONSE_FORMAT: z.enum(['json_schema', 'json_object']).default('json_schema'),
    /** So progress is visible in a demo. */
    LLM_MOCK_DELAY_MS: z.coerce.number().int().min(0).default(1500),
    /** manual is for tests: jobs run only when the test says so. */
    AI_RUNNER: z.enum(['in-process', 'bullmq', 'manual']).default('in-process'),
    AI_CONCURRENCY: z.coerce.number().int().min(1).default(2),
    /** Wait before the second attempt; it doubles for the third. */
    AI_RETRY_BASE_MS: z.coerce.number().int().min(0).default(2000),
    REDIS_URL: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'development' && env.SESSION_SECRET.length < 32) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['SESSION_SECRET'], message: 'must be at least 32 characters outside development' });
    }
    // Secure cookies are how "Secure when served over HTTPS" is enforced (NFR-SEC-006).
    if (env.NODE_ENV === 'production' && !env.COOKIE_SECURE) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['COOKIE_SECURE'], message: 'must be true in production' });
    }
    const need = (ok: unknown, name: string, message: string) => {
      if (!ok) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [name], message });
    };
    if (env.LLM_PROVIDER === 'openai-compatible') {
      need(env.LLM_BASE_URL, 'LLM_BASE_URL', 'is required when LLM_PROVIDER=openai-compatible');
      need(env.LLM_MODEL, 'LLM_MODEL', 'is required when LLM_PROVIDER=openai-compatible');
      // Elsewhere a missing key falls back to the mock; in production that would silently serve fake output.
      need(env.LLM_API_KEY || env.NODE_ENV !== 'production', 'LLM_API_KEY', 'is required in production when LLM_PROVIDER=openai-compatible');
    }
    need(env.AI_RUNNER !== 'bullmq' || env.REDIS_URL, 'REDIS_URL', 'is required when AI_RUNNER=bullmq');
    need(env.AI_RUNNER !== 'manual' || env.NODE_ENV === 'test', 'AI_RUNNER', 'manual is only for tests');
  });

export type AppConfig = z.infer<typeof envSchema>;

export const CONFIG = Symbol('APP_CONFIG');

/** Never echoes values: only variable names and what is wrong with them. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.') || '(env)'}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  return parsed.data;
}
