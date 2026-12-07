import { diffCriteria, groupChanges, mergeChanges, relevantChanges } from '../../src/impact/criteria-diff';

const c = (code: string, text: string) => ({ code, text });
const ch = (code: string, change: 'added' | 'removed' | 'reworded') => ({ code, change });

describe('diffCriteria (FR-IMP-002, P1 plan section 4)', () => {
  it('finds no change when codes and texts are equal', () => {
    expect(diffCriteria([c('AC-01', 'a'), c('AC-02', 'b')], [c('AC-01', 'a'), c('AC-02', 'b')])).toEqual([]);
  });
  it('treats reordering as no change', () => {
    expect(diffCriteria([c('AC-01', 'a'), c('AC-02', 'b')], [c('AC-02', 'b'), c('AC-01', 'a')])).toEqual([]);
  });
  it('treats a change of case or inner spacing as reworded', () => {
    expect(diffCriteria([c('AC-01', 'Locks after 5')], [c('AC-01', 'locks after 5')])).toEqual([ch('AC-01', 'reworded')]);
    expect(diffCriteria([c('AC-01', 'Locks after 5')], [c('AC-01', 'Locks  after 5')])).toEqual([ch('AC-01', 'reworded')]);
  });
  it('marks a new code added and a missing code removed', () => {
    expect(diffCriteria([c('AC-01', 'a'), c('AC-02', 'b')], [c('AC-01', 'a'), c('AC-03', 'c')])).toEqual([ch('AC-02', 'removed'), ch('AC-03', 'added')]);
  });
  it('sorts by criterion number, not by text or by change kind', () => {
    const out = diffCriteria([c('AC-10', 'x'), c('AC-02', 'y'), c('AC-03', 'z')], [c('AC-10', 'X'), c('AC-04', 'w'), c('AC-03', 'Z')]);
    expect(out.map((x) => x.code)).toEqual(['AC-02', 'AC-03', 'AC-04', 'AC-10']);
  });
});

describe('relevantChanges (FR-IMP-003, FR-IMP-004)', () => {
  const diff = [ch('AC-01', 'reworded'), ch('AC-02', 'removed'), ch('AC-04', 'added')];
  it('gives a whole-requirement link every change, including added', () => {
    expect(relevantChanges(diff, [null])).toEqual(diff);
  });
  it('gives a criterion link only its own removed or reworded codes', () => {
    expect(relevantChanges(diff, ['AC-01'])).toEqual([ch('AC-01', 'reworded')]);
    expect(relevantChanges(diff, ['AC-02', 'AC-03'])).toEqual([ch('AC-02', 'removed')]);
  });
  it('ignores an added code for a criterion link, even a code that is now linked', () => {
    expect(relevantChanges(diff, ['AC-04'])).toEqual([]);
  });
  it('lets the whole-requirement link win when a version has both kinds', () => {
    expect(relevantChanges(diff, ['AC-01', null])).toEqual(diff);
  });
  it('is empty for a link to an unchanged criterion', () => {
    expect(relevantChanges(diff, ['AC-03'])).toEqual([]);
  });
});

describe('mergeChanges (ERD G4 as amended, P1 plan C-10)', () => {
  it('added then reworded stays added', () => {
    expect(mergeChanges([ch('AC-04', 'added')], [ch('AC-04', 'reworded')])).toEqual([ch('AC-04', 'added')]);
  });
  it('added then removed is dropped', () => {
    expect(mergeChanges([ch('AC-04', 'added')], [ch('AC-04', 'removed')])).toEqual([]);
  });
  it('reworded then removed is removed', () => {
    expect(mergeChanges([ch('AC-01', 'reworded')], [ch('AC-01', 'removed')])).toEqual([ch('AC-01', 'removed')]);
  });
  it('reworded then reworded is reworded', () => {
    expect(mergeChanges([ch('AC-01', 'reworded')], [ch('AC-01', 'reworded')])).toEqual([ch('AC-01', 'reworded')]);
  });
  it('keeps untouched codes, adds new ones, and sorts the result', () => {
    expect(mergeChanges([ch('AC-05', 'removed'), ch('AC-01', 'reworded')], [ch('AC-03', 'added')])).toEqual([ch('AC-01', 'reworded'), ch('AC-03', 'added'), ch('AC-05', 'removed')]);
  });
  it('treats an empty existing list and an empty new list as identity', () => {
    expect(mergeChanges([], [ch('AC-01', 'added')])).toEqual([ch('AC-01', 'added')]);
    expect(mergeChanges([ch('AC-01', 'added')], [])).toEqual([ch('AC-01', 'added')]);
  });
  it('throws on a pair that cannot happen, such as removed then reworded', () => {
    expect(() => mergeChanges([ch('AC-01', 'removed')], [ch('AC-01', 'reworded')])).toThrow(/impossible/);
    expect(() => mergeChanges([ch('AC-01', 'reworded')], [ch('AC-01', 'added')])).toThrow(/impossible/);
    expect(() => mergeChanges([ch('AC-01', 'added')], [ch('AC-01', 'added')])).toThrow(/impossible/);
  });
});

describe('groupChanges', () => {
  it('keeps the audit shape {added, reworded, removed}', () => {
    expect(groupChanges([ch('AC-01', 'reworded'), ch('AC-02', 'removed'), ch('AC-04', 'added')])).toEqual({ added: ['AC-04'], reworded: ['AC-01'], removed: ['AC-02'] });
  });
});
