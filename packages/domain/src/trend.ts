import type { Money } from './money.ts';

export const FLAT_THRESHOLD = 0.01;

export type TrendDirection = 'down' | 'up' | 'flat' | 'new';

export function priceDelta(current: Money, previous: Money | null): number | null {
  if (!previous || previous.currency !== current.currency || previous.minor <= 0) return null;
  return (current.minor - previous.minor) / previous.minor;
}

export function trendDirection(delta: number | null, threshold = FLAT_THRESHOLD): TrendDirection {
  if (delta === null) return 'new';
  if (Math.abs(delta) < threshold) return 'flat';
  return delta < 0 ? 'down' : 'up';
}

export function formatPercent(delta: number): string {
  return `${(Math.abs(delta) * 100).toFixed(1)}%`;
}
