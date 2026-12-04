import { addDays, localDate, startOfLocalDay } from './time.ts';

/** Parameters from rules.md §1. The server owns the values; these are the defaults. */
export interface MonitorParams {
  readonly maxOpen: number; // P-MAX
  readonly advanceMinDays: number; // P-ADVANCE lower bound
  readonly advanceMaxDays: number; // P-ADVANCE upper bound
  readonly intervalMs: number; // P-INTERVAL
  readonly dropMinPercent: number; // P-DROP range
  readonly dropMaxPercent: number;
  readonly targetMinPercent: number; // P-TARGET-MIN, of the start price
}

export const DEFAULT_MONITOR_PARAMS: MonitorParams = {
  maxOpen: 10,
  advanceMinDays: 1,
  advanceMaxDays: 330,
  intervalMs: 6 * 3_600_000,
  dropMinPercent: 1,
  dropMaxPercent: 50,
  targetMinPercent: 50,
};

export const CONDITION_TYPES = ['target', 'drop', 'any'] as const;
export type ConditionType = (typeof CONDITION_TYPES)[number];

/** A-01: one condition per monitor. Target is in minor units of the monitor's currency. */
export type ConditionInput =
  | { readonly type: 'target'; readonly targetMinor: number }
  | { readonly type: 'drop'; readonly dropPercent: number }
  | { readonly type: 'any' };

export type ConditionProblem = 'target_invalid' | 'target_too_low' | 'drop_invalid';

/** P-TARGET-MIN: the lowest target allowed once the monitor has a start price, rounded up to a whole minor unit. */
export const minTarget = (startMinor: number, params = DEFAULT_MONITOR_PARAMS) => Math.ceil((startMinor * params.targetMinPercent) / 100);

/** A-01. `startMinor` is the monitor's start price; without one (a new monitor) P-TARGET-MIN is not checked. */
export function validateCondition(c: ConditionInput, params = DEFAULT_MONITOR_PARAMS, startMinor: number | null = null): ConditionProblem[] {
  if (c.type === 'target') {
    if (!Number.isSafeInteger(c.targetMinor) || c.targetMinor <= 0) return ['target_invalid'];
    return startMinor !== null && c.targetMinor < minTarget(startMinor, params) ? ['target_too_low'] : [];
  }
  if (c.type === 'drop') {
    const ok = Number.isInteger(c.dropPercent) && c.dropPercent >= params.dropMinPercent && c.dropPercent <= params.dropMaxPercent;
    return ok ? [] : ['drop_invalid'];
  }
  return [];
}

export type WindowProblem = 'depart_too_soon' | 'depart_too_far' | 'return_too_far';

/** First and last departure dates the user may pick today, in the origin's local calendar (P-ADVANCE, T-06). */
export function departWindow(nowMs: number, originTimeZone: string, params = DEFAULT_MONITOR_PARAMS) {
  const today = localDate(nowMs, originTimeZone);
  return { earliest: addDays(today, params.advanceMinDays), latest: addDays(today, params.advanceMaxDays) };
}

/** M-04: a monitor expires at the start of the departure day at the origin airport. */
export const expiresAt = (departDate: string, originTimeZone: string) => startOfLocalDay(departDate, originTimeZone);

/**
 * P-ADVANCE: tomorrow to 330 days ahead, and at least one P-INTERVAL before expiry so the
 * monitor gets at least one scheduled query.
 */
export function checkWindow(
  departDate: string,
  returnDate: string | null,
  originTimeZone: string,
  nowMs: number,
  params = DEFAULT_MONITOR_PARAMS,
): WindowProblem[] {
  const { earliest, latest } = departWindow(nowMs, originTimeZone, params);
  const problems: WindowProblem[] = [];
  if (departDate < earliest || expiresAt(departDate, originTimeZone) - nowMs < params.intervalMs) problems.push('depart_too_soon');
  else if (departDate > latest) problems.push('depart_too_far');
  if (returnDate !== null && returnDate > latest) problems.push('return_too_far');
  return problems;
}
