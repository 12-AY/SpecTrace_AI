import type { ReactNode } from 'react';
import { useMediaQuery } from './useMediaQuery';

export interface Column<T> {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  /** The card's title line. Exactly one column should set this. */
  primary?: boolean;
}

interface Props<T> {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  caption: string;
}

/** A table from 768 px up, a list of cards below. Only one is in the DOM (SDD section 5). */
export function ResponsiveList<T>({ rows, columns, rowKey, caption }: Props<T>) {
  const wide = useMediaQuery('(min-width: 768px)');
  if (wide) {
    return (
      <table className="table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col">
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)}>
              {columns.map((c) => (
                <td key={c.key}>{c.render(row)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  const primary = columns.find((c) => c.primary) ?? columns[0];
  return (
    <ul className="cards" aria-label={caption}>
      {rows.map((row) => (
        <li key={rowKey(row)} className="card">
          <div className="card-title">{primary.render(row)}</div>
          <dl>
            {columns
              .filter((c) => c !== primary)
              .map((c) => (
                <div key={c.key} className="card-row">
                  <dt>{c.header}</dt>
                  <dd>{c.render(row)}</dd>
                </div>
              ))}
          </dl>
        </li>
      ))}
    </ul>
  );
}
