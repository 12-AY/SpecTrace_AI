import { Action, PERMISSIONS, Role, can, escapeLike, titleKey } from '../src';

describe('titleKey', () => {
  it('trims, collapses whitespace and lowercases', () => {
    expect(titleKey('  Login \t Lockout\n')).toBe('login lockout');
  });
  it('treats differently-cased/spaced titles as equal', () => {
    expect(titleKey('Login  LOCKOUT')).toBe(titleKey(' login lockout '));
  });
});

describe('escapeLike', () => {
  it('escapes wildcards', () => {
    expect(escapeLike('50%_off\\')).toBe('50\\%\\_off\\\\');
  });
});

describe('permissions', () => {
  it('has a rule for every action', () => {
    for (const a of Object.values(Action)) expect(PERMISSIONS[a].length).toBeGreaterThan(0);
  });
  it('Owner alone cannot review or resolve flags', () => {
    expect(can([Role.OWNER], Action.REVIEW_CREATE)).toBe(false);
    expect(can([Role.OWNER], Action.FLAG_RESOLVE)).toBe(false);
  });
  it('Owner + Reviewer can review', () => {
    expect(can([Role.OWNER, Role.REVIEWER], Action.REVIEW_CREATE)).toBe(true);
  });
  it('QA and Requirements Engineer cannot review', () => {
    expect(can([Role.QA_ENGINEER], Action.REVIEW_CREATE)).toBe(false);
    expect(can([Role.REQUIREMENTS_ENGINEER], Action.REVIEW_CREATE)).toBe(false);
  });
  it('requirement writes: Owner and RE only', () => {
    expect(can([Role.REQUIREMENTS_ENGINEER], Action.REQUIREMENT_CREATE)).toBe(true);
    expect(can([Role.QA_ENGINEER], Action.REQUIREMENT_CREATE)).toBe(false);
    expect(can([Role.REVIEWER], Action.REQUIREMENT_CREATE)).toBe(false);
  });
  it('AI generation: Owner and QA only; analysis adds RE', () => {
    expect(can([Role.REQUIREMENTS_ENGINEER], Action.AI_GENERATE)).toBe(false);
    expect(can([Role.REQUIREMENTS_ENGINEER], Action.AI_ANALYZE)).toBe(true);
    expect(can([Role.REVIEWER], Action.AI_ANALYZE)).toBe(false);
  });
});
