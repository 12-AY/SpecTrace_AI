import { AppConfig } from '../../src/core/config/env';
import { PasswordService } from '../../src/auth/password.service';
import { SESSION_TTL_SECONDS, SessionService } from '../../src/auth/session.service';

const config = { SESSION_SECRET: 'unit-test-secret-with-at-least-32-characters' } as AppConfig;
const USER = '11111111-1111-4111-8111-111111111111';

describe('SessionService', () => {
  let now = 1_800_000_000_000;
  const sessions = new SessionService(config, () => now);
  const other = new SessionService({ SESSION_SECRET: 'a-different-secret-that-is-32-chars!!' } as AppConfig, () => now);
  beforeEach(() => { now = 1_800_000_000_000; });

  it('issues a v1 token that verifies back to the user id', () => {
    const token = sessions.issue(USER);
    expect(token.split('.')).toHaveLength(3);
    expect(token.startsWith('v1.')).toBe(true);
    expect(sessions.verify(token)).toBe(USER);
  });
  it('carries only the user id and times, never roles', () => {
    const payload = JSON.parse(Buffer.from(sessions.issue(USER).split('.')[1], 'base64url').toString());
    expect(Object.keys(payload).sort()).toEqual(['exp', 'iat', 'sub']);
    expect(payload.exp - payload.iat).toBe(SESSION_TTL_SECONDS);
    expect(SESSION_TTL_SECONDS).toBe(28_800);
  });
  it('is valid just before 8 hours and invalid at 8 hours (absolute expiry)', () => {
    const token = sessions.issue(USER);
    now += (SESSION_TTL_SECONDS - 1) * 1000;
    expect(sessions.verify(token)).toBe(USER);
    now += 1000;
    expect(sessions.verify(token)).toBeNull();
  });
  it('rejects a token signed with another secret', () => {
    expect(sessions.verify(other.issue(USER))).toBeNull();
  });
  it('rejects a tampered payload, a tampered signature and a swapped user id', () => {
    const [v, payload, sig] = sessions.issue(USER).split('.');
    const forged = Buffer.from(JSON.stringify({ sub: '22222222-2222-4222-8222-222222222222', iat: 0, exp: 9_999_999_999 })).toString('base64url');
    expect(sessions.verify(`${v}.${forged}.${sig}`)).toBeNull();
    expect(sessions.verify(`${v}.${payload}.${sig.slice(0, -2)}AA`)).toBeNull();
    expect(sessions.verify(`${v}.${payload}.`)).toBeNull();
  });
  it.each([undefined, '', 'garbage', 'v1.only', 'v2.a.b', 'v1.a.b.c', '....'])('rejects malformed token %j', (t) => {
    expect(sessions.verify(t as string | undefined)).toBeNull();
  });
  it('rejects a correctly signed payload that is not a session', () => {
    const payload = Buffer.from(JSON.stringify({ hello: 'world' })).toString('base64url');
    const sig = (sessions as unknown as { sign(p: string): string }).sign(payload);
    expect(sessions.verify(`v1.${payload}.${sig}`)).toBeNull();
  });
});

describe('PasswordService', () => {
  const passwords = new PasswordService();
  it('hashes with argon2id and verifies', async () => {
    const hash = await passwords.hash('Str0ng!pass');
    expect(hash).toMatch(/^\$argon2id\$/);
    expect(await passwords.verify(hash, 'Str0ng!pass')).toBe(true);
    expect(await passwords.verify(hash, 'wrong')).toBe(false);
  });
  it('salts: the same password hashes differently each time', async () => {
    expect(await passwords.hash('Same!pass1')).not.toBe(await passwords.hash('Same!pass1'));
  });
  it('treats a malformed stored hash as a failed login, not an error', async () => {
    expect(await passwords.verify('not-a-hash', 'x')).toBe(false);
    expect(await passwords.verify('', 'x')).toBe(false);
  });
  it('verifyDummy completes without throwing', async () => {
    await expect(passwords.verifyDummy('anything')).resolves.toBeUndefined();
  });
});
