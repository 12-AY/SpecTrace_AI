/** The part of the demo data that changes from run to run, so each deployment gets its own sample. */
export interface DemoVariant {
  /** Titles of the 23 requirements after "Login lockout" and "Password reset". */
  titles: string[];
  /** Status of each of those 23: always 16 active, 5 draft, 2 archived, in a new order. */
  statuses: ('active' | 'draft' | 'archived')[];
  /** Where the seeded timeline starts, in ms since 1970. */
  baseTime: number;
}

const POOL = [
  'Account balance view', 'Transfer between own accounts', 'Transfer to another customer', 'Statement export', 'Transaction search',
  'Card freeze', 'Beneficiary management', 'Standing orders', 'Bill payment', 'Notification preferences',
  'Session timeout', 'Two-factor authentication', 'Profile update', 'Branch locator', 'Currency converter', 'Secure messaging',
  'Spending insights', 'Savings goals', 'Loan calculator', 'Cheque deposit', 'Accessibility mode', 'Dark theme', 'Statement archive',
  'Joint account access', 'Overdraft alerts', 'Direct debit setup', 'Card PIN change', 'Lost card report', 'International transfer',
  'Exchange rate alerts', 'Mortgage overview', 'Scheduled transfers', 'Payee verification', 'Login history', 'Device management',
  'Spending categories', 'Monthly budget', 'Tax certificate download', 'Interest rate notice', 'Customer support chat',
];

/** A shuffle that a test can make repeatable by passing its own random function. */
function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function makeDemoVariant(random: () => number = Math.random, now = Date.now()): DemoVariant {
  const statuses: DemoVariant['statuses'] = [...Array<'active'>(16).fill('active'), ...Array<'draft'>(5).fill('draft'), 'archived', 'archived'];
  // Back to a recent morning, so the dashboard and lists show dates close to the day of the demo.
  const day = 86_400_000;
  const baseTime = Math.floor((now - 21 * day) / day) * day + 9 * 3_600_000;
  return { titles: shuffle(POOL, random).slice(0, 23), statuses: shuffle(statuses, random), baseTime };
}
