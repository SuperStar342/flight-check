// 提醒判断（rules.md 第 4、7 节；计划书 7.4、7.5）。纯函数，服务端和模拟检验共用。
import type { ConditionInput } from './monitor.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;

export interface QuietHours {
  /** Minutes after local midnight; the window may cross midnight (22:00–08:00). */
  readonly startMinute: number;
  readonly endMinute: number;
}

export interface AlertParams {
  /** P-REDROP, in whole percent. */
  readonly redropPercent: number;
  /** P-COOLDOWN */
  readonly cooldownMs: number;
  /** P-FLAT, in whole percent. */
  readonly flatPercent: number;
  /** P-QUIET default */
  readonly quiet: QuietHours;
  /** P-FIRST-ACK */
  readonly firstAckMs: number;
  /** P-OUTAGE */
  readonly outageMs: number;
  /** P-PUSH-TTL */
  readonly pushTtlMs: number;
}

export const DEFAULT_ALERT_PARAMS: AlertParams = {
  redropPercent: 3,
  cooldownMs: 24 * HOUR,
  flatPercent: 1,
  quiet: { startMinute: 22 * 60, endMinute: 8 * 60 },
  firstAckMs: 60_000,
  outageMs: 24 * HOUR,
  pushTtlMs: 6 * HOUR,
};

/** The state of one condition version: `armed` and the last alert that counted (A-02, A-05). */
export interface ConditionState {
  readonly armed: boolean;
  readonly last: { readonly priceMinor: number; readonly at: number } | null;
}

export const INITIAL_CONDITION_STATE: ConditionState = { armed: true, last: null };

export type Verdict =
  | { readonly kind: 'none'; readonly state: ConditionState }
  | { readonly kind: 'alert'; readonly state: ConditionState }
  | { readonly kind: 'suppressed'; readonly reason: 'not_rearmed' | 'cooldown'; readonly state: ConditionState };

/** p ≤ last × (1 − P-REDROP), in integers. */
const deeper = (priceMinor: number, last: ConditionState['last'], p: AlertParams) =>
  last !== null && priceMinor * 100 <= last.priceMinor * (100 - p.redropPercent);

/** A-01 for target and drop. A drop condition without a start price cannot be met yet. */
export function meetsThreshold(cond: ConditionInput, priceMinor: number, startMinor: number | null): boolean {
  if (cond.type === 'target') return priceMinor <= cond.targetMinor;
  if (cond.type === 'drop') return startMinor !== null && priceMinor * 100 <= startMinor * (100 - cond.dropPercent);
  return false;
}

/**
 * Section 7 of rules.md, exactly. `priceMinor` must be a valid, fresh price (F-04, F-06, I-04);
 * the caller has already checked that the monitor is active and not expired (I-02).
 */
export function judge(
  cond: ConditionInput,
  s: ConditionState,
  priceMinor: number,
  at: number,
  startMinor: number | null,
  p: AlertParams = DEFAULT_ALERT_PARAMS,
): Verdict {
  if (cond.type === 'any') {
    const ref = s.last?.priceMinor ?? startMinor;
    if (ref === null) return { kind: 'none', state: s };
    if (Math.abs(priceMinor - ref) * 100 < ref * p.flatPercent) return { kind: 'none', state: s };
    const cooled = s.last === null || at - s.last.at >= p.cooldownMs;
    if (cooled || deeper(priceMinor, s.last, p)) return { kind: 'alert', state: { armed: false, last: { priceMinor, at } } };
    return { kind: 'suppressed', reason: 'cooldown', state: s };
  }
  if (!meetsThreshold(cond, priceMinor, startMinor)) return { kind: 'none', state: { ...s, armed: true } };
  const first = s.last === null;
  const rearmed = s.armed && s.last !== null && at - s.last.at >= p.cooldownMs;
  if (first || deeper(priceMinor, s.last, p) || rearmed) return { kind: 'alert', state: { armed: false, last: { priceMinor, at } } };
  return { kind: 'suppressed', reason: s.armed ? 'cooldown' : 'not_rearmed', state: s };
}

/**
 * A-05: at the end of quiet hours, judge again from the state before the trigger, with the latest
 * valid price at the moment of delivery. Stale prices never alert (I-04). On push, the delivered
 * price becomes the last alert.
 */
export function recheck(
  cond: ConditionInput,
  before: ConditionState,
  latest: { readonly priceMinor: number; readonly priceTime: number } | null,
  at: number,
  startMinor: number | null,
  staleAfterMs: number,
  p: AlertParams = DEFAULT_ALERT_PARAMS,
): { readonly push: true; readonly priceMinor: number; readonly state: ConditionState } | { readonly push: false } {
  if (!latest || at - latest.priceTime > staleAfterMs) return { push: false };
  const v = judge(cond, before, latest.priceMinor, at, startMinor, p);
  return v.kind === 'alert' ? { push: true, priceMinor: latest.priceMinor, state: v.state } : { push: false };
}

/**
 * A-14: an alert cancelled on recheck that reached no device and was never opened does not count.
 * The condition goes back to its state before the trigger, and is armed if the price left the
 * condition while the alert was held.
 */
export function restoreAfterCancel(before: ConditionState, leftWhileHeld: boolean): ConditionState {
  return { ...before, armed: before.armed || leftWhileHeld };
}

/** A-13: a new condition version that the latest fresh price already meets counts as alerted once. */
export function stateForNewCondition(
  cond: ConditionInput,
  latest: { readonly priceMinor: number } | null,
  at: number,
  startMinor: number | null,
): { readonly state: ConditionState; readonly met: boolean } {
  // "Any change" is met when the price already moved P-FLAT from the start price, its reference without a last alert.
  const met =
    latest !== null &&
    (cond.type === 'any'
      ? startMinor !== null && Math.abs(latest.priceMinor - startMinor) * 100 >= startMinor * DEFAULT_ALERT_PARAMS.flatPercent
      : meetsThreshold(cond, latest.priceMinor, startMinor));
  return met && latest ? { state: { armed: false, last: { priceMinor: latest.priceMinor, at } }, met } : { state: INITIAL_CONDITION_STATE, met: false };
}

// ---------- quiet hours (A-04, T-04, I-06) ----------

const minuteFormats = new Map<string, Intl.DateTimeFormat>();

/** Minutes after local midnight of an instant in a time zone. */
export function localMinute(ms: number, timeZone: string): number {
  let f = minuteFormats.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    minuteFormats.set(timeZone, f);
  }
  const [h, m] = f.format(ms).split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export function inQuiet(ms: number, timeZone: string, q: QuietHours | null): boolean {
  if (!q || q.startMinute === q.endMinute) return false;
  const m = localMinute(ms, timeZone);
  return q.startMinute < q.endMinute ? m >= q.startMinute && m < q.endMinute : m >= q.startMinute || m < q.endMinute;
}

/**
 * The first instant at or after `ms` that is outside quiet hours. Found by stepping a minute at a
 * time from a close guess, so DST jumps cannot land the result inside the window.
 */
export function quietEndsAt(ms: number, timeZone: string, q: QuietHours | null): number {
  if (!inQuiet(ms, timeZone, q) || !q) return ms;
  const now = localMinute(ms, timeZone);
  const wait = (q.endMinute - now + 1440) % 1440;
  let t = Math.floor(ms / MIN) * MIN + Math.max(0, wait - 90) * MIN;
  for (let i = 0; i < 24 * 60 && inQuiet(t, timeZone, q); i++) t += MIN;
  return Math.max(t, ms);
}
