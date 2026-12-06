/**
 * Normalised key used to enforce unique requirement titles per project
 * (PLATFORM_ERD.md section 6): collapse ASCII whitespace runs to one space,
 * strip leading/trailing space, lowercase. No NFKC.
 */
export function titleKey(title: string): string {
  return title
    .replace(/[ \t\n\r\f\v]+/g, ' ')
    .replace(/^ | $/g, '')
    .toLowerCase();
}

/** Escape LIKE/ILIKE wildcards in a user-supplied search term. */
export function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (c) => `\\${c}`);
}
