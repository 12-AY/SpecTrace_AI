/** Status is always text, never colour alone (IR-UI-005). */
export function StatusBadge({ value }: { value: string }) {
  return <span className={`badge badge-${value}`}>{value.replace(/_/g, ' ')}</span>;
}
