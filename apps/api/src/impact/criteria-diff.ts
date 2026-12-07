import type { ChangedCriterion } from '@spectrace/shared';

export interface CriterionText {
  code: string;
  text: string;
}

const numberOf = (code: string) => Number(code.slice(3));
const bySequence = (a: ChangedCriterion, b: ChangedCriterion) => numberOf(a.code) - numberOf(b.code);

/**
 * What changed between two versions of a requirement's criteria (FR-IMP-002, P1 plan section 4).
 * Texts were trimmed when they were written, so "reworded" is plain inequality; a change of case or inner spacing counts.
 * Order is not compared: moving a criterion is not a change.
 */
export function diffCriteria(previous: CriterionText[], next: CriterionText[]): ChangedCriterion[] {
  const before = new Map(previous.map((c) => [c.code, c.text]));
  const after = new Map(next.map((c) => [c.code, c.text]));
  const changes: ChangedCriterion[] = [];
  for (const [code, text] of after) {
    if (!before.has(code)) changes.push({ code, change: 'added' });
    else if (before.get(code) !== text) changes.push({ code, change: 'reworded' });
  }
  for (const code of before.keys()) if (!after.has(code)) changes.push({ code, change: 'removed' });
  return changes.sort(bySequence);
}

/**
 * The part of a diff that matters to one test-case version, given the criterion codes it links to
 * (null stands for a link to the whole requirement).
 * - A whole-requirement link sees every change, including added codes (FR-IMP-003); when a version has both kinds, that rule wins.
 * - A criterion link sees only removed or reworded changes to its own codes; an added code is never relevant (FR-IMP-004).
 */
export function relevantChanges(diff: ChangedCriterion[], linkCodes: (string | null)[]): ChangedCriterion[] {
  if (linkCodes.some((c) => c === null)) return diff;
  const linked = new Set(linkCodes);
  return diff.filter((d) => linked.has(d.code) && d.change !== 'added');
}

/**
 * Merges the changes of a later edit into the open flag's changes; `from` stays where it was, so the result is read against it.
 * Per code, existing + new:
 *   (none) + x           = x
 *   added + reworded     = added    (the code did not exist at `from`)
 *   added + removed      = dropped
 *   reworded + reworded  = reworded
 *   reworded + removed   = removed
 *   removed + removed    = removed
 * Any other pair cannot happen (codes are never reused) and throws, because it means a bug upstream.
 */
export function mergeChanges(existing: ChangedCriterion[], next: ChangedCriterion[]): ChangedCriterion[] {
  const merged = new Map(existing.map((c) => [c.code, c.change]));
  for (const { code, change } of next) {
    const before = merged.get(code);
    if (before === undefined) {
      merged.set(code, change);
    } else if (before === 'added' && change === 'reworded') {
      // stays added
    } else if (before === 'added' && change === 'removed') {
      merged.delete(code);
    } else if (before === 'reworded' && change === 'reworded') {
      // stays reworded
    } else if (before === 'reworded' && change === 'removed') {
      merged.set(code, 'removed');
    } else if (before === 'removed' && change === 'removed') {
      // stays removed
    } else {
      throw new Error(`impossible flag merge for ${code}: ${before} then ${change}`);
    }
  }
  return [...merged].map(([code, change]) => ({ code, change })).sort(bySequence);
}

/** The {added, reworded, removed} shape the requirement.version_created audit event has always carried. */
export function groupChanges(diff: ChangedCriterion[]): { added: string[]; reworded: string[]; removed: string[] } {
  const pick = (kind: ChangedCriterion['change']) => diff.filter((d) => d.change === kind).map((d) => d.code);
  return { added: pick('added'), reworded: pick('reworded'), removed: pick('removed') };
}
