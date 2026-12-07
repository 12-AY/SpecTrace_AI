import { loadConfig } from '../../src/core/config/env';

const base = { DATABASE_URL: 'postgresql://u:p@localhost:5432/db', SESSION_SECRET: 'x'.repeat(32) };

describe('loadConfig', () => {
  it('applies defaults', () => {
    const c = loadConfig({ ...base });
    expect(c).toMatchObject({ NODE_ENV: 'development', PORT: 3000, COOKIE_SECURE: false, LLM_PROVIDER: 'mock', WEB_ORIGIN: 'http://localhost:5173' });
  });
  it('coerces PORT and COOKIE_SECURE', () => {
    expect(loadConfig({ ...base, PORT: '4000', COOKIE_SECURE: 'true' })).toMatchObject({ PORT: 4000, COOKIE_SECURE: true });
  });
  it('requires DATABASE_URL and SESSION_SECRET', () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({ DATABASE_URL: 'x' })).toThrow(/SESSION_SECRET/);
  });
  it('allows a 16-character secret only in development', () => {
    const short = 'y'.repeat(16);
    expect(loadConfig({ ...base, SESSION_SECRET: short })).toBeTruthy();
    expect(() => loadConfig({ ...base, SESSION_SECRET: short, NODE_ENV: 'production' })).toThrow(/32 characters/);
    expect(() => loadConfig({ ...base, SESSION_SECRET: short, NODE_ENV: 'test' })).toThrow(/32 characters/);
  });
  it('error text names variables but never echoes secret values', () => {
    try {
      loadConfig({ DATABASE_URL: 'postgresql://u:topsecretpw@h/db', SESSION_SECRET: 'tooshort', NODE_ENV: 'production' });
      throw new Error('should have thrown');
    } catch (e) {
      const msg = (e as Error).message;
      expect(msg).toContain('SESSION_SECRET');
      expect(msg).not.toContain('topsecretpw');
      expect(msg).not.toContain('tooshort');
    }
  });
  it('has the rate-limit defaults and rejects a limit below 1 (P1-5a)', () => {
    expect(loadConfig({ ...base })).toMatchObject({ AUTH_RATE_LIMIT: 10, AUTH_RATE_LIMIT_TTL_MS: 60000, TRUST_PROXY: false });
    expect(loadConfig({ ...base, AUTH_RATE_LIMIT: '25', TRUST_PROXY: 'true' })).toMatchObject({ AUTH_RATE_LIMIT: 25, TRUST_PROXY: true });
    expect(() => loadConfig({ ...base, AUTH_RATE_LIMIT: '0' })).toThrow(/AUTH_RATE_LIMIT/);
    expect(() => loadConfig({ ...base, AUTH_RATE_LIMIT_TTL_MS: '0' })).toThrow(/AUTH_RATE_LIMIT_TTL_MS/);
  });
  it('requires COOKIE_SECURE=true in production and nowhere else (NFR-SEC-006)', () => {
    const prod = { ...base, NODE_ENV: 'production' };
    expect(() => loadConfig(prod)).toThrow(/COOKIE_SECURE/);
    expect(() => loadConfig({ ...prod, COOKIE_SECURE: 'false' })).toThrow(/COOKIE_SECURE/);
    expect(loadConfig({ ...prod, COOKIE_SECURE: 'true' }).COOKIE_SECURE).toBe(true);
    expect(loadConfig({ ...base, NODE_ENV: 'development' }).COOKIE_SECURE).toBe(false);
  });
  it('rejects an unknown provider', () => {
    expect(() => loadConfig({ ...base, LLM_PROVIDER: 'skynet' })).toThrow(/LLM_PROVIDER/);
  });
});
