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
    LLM_PROVIDER: z.enum(['mock', 'openai-compatible']).default('mock'),
    LLM_BASE_URL: z.string().url().optional(),
    LLM_MODEL: z.string().optional(),
    LLM_API_KEY: z.string().optional(),
    REDIS_URL: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'development' && env.SESSION_SECRET.length < 32) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['SESSION_SECRET'], message: 'must be at least 32 characters outside development' });
    }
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
