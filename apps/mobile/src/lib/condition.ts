// 提醒条件的输入与换算：新建（C1）和改条件（D19）共用。
import { t } from '@flightcheck/design';
import { DEFAULT_MONITOR_PARAMS, minTarget, minorDigits, money, type ConditionInput, type ConditionType } from '@flightcheck/domain';
import { price } from './format';

export function parseTarget(text: string, currency: string): number | null {
  const s = text.trim();
  const digits = minorDigits(currency);
  const pattern = digits ? new RegExp(`^\\d+(\\.\\d{1,${digits}})?$`) : /^\d+$/;
  if (!pattern.test(s)) return null;
  const { minor } = money(Number(s), currency);
  return minor > 0 ? minor : null;
}

export function parseDrop(text: string): number | null {
  const drop = Number(text);
  return text.trim() !== '' && Number.isInteger(drop) && drop >= DEFAULT_MONITOR_PARAMS.dropMinPercent && drop <= DEFAULT_MONITOR_PARAMS.dropMaxPercent ? drop : null;
}

export interface ConditionForm {
  readonly type: ConditionType;
  readonly target: string;
  readonly drop: string;
}

/** "Target too low" text when `condition` is a target under P-TARGET-MIN of a known start price, else null. */
export function targetTooLow(condition: ConditionInput, startMinor: number | null, currency: string): string | null {
  if (condition.type !== 'target' || startMinor === null) return null;
  const floor = minTarget(startMinor);
  return condition.targetMinor < floor ? t('c8.targetLow', { price: price(floor, currency) }) : null;
}

/** The condition, or the field error to show (C8). `startMinor` (D19) adds the P-TARGET-MIN check. */
export function readCondition(
  f: ConditionForm,
  currency: string,
  startMinor: number | null = null,
): { condition: ConditionInput } | { error: { field: 'target' | 'drop'; text: string } } {
  if (f.type === 'target') {
    const targetMinor = parseTarget(f.target, currency);
    if (targetMinor === null) return { error: { field: 'target', text: t('c8.target') } };
    const condition: ConditionInput = { type: 'target', targetMinor };
    const low = targetTooLow(condition, startMinor, currency);
    return low ? { error: { field: 'target', text: low } } : { condition };
  }
  if (f.type === 'drop') {
    const dropPercent = parseDrop(f.drop);
    return dropPercent === null ? { error: { field: 'drop', text: t('c8.drop') } } : { condition: { type: 'drop', dropPercent } };
  }
  return { condition: { type: 'any' } };
}

export function formOf(c: ConditionInput, currency: string): ConditionForm {
  return {
    type: c.type,
    target: c.type === 'target' ? String(c.targetMinor / 10 ** minorDigits(currency)) : '',
    drop: c.type === 'drop' ? String(c.dropPercent) : '',
  };
}

/** D19: the price a drop condition fires at, from the start price (integer math as in the rules). */
export const dropPrice = (startMinor: number, percent: number) => Math.floor((startMinor * (100 - percent)) / 100);

/** "¥1,800", "跌幅 10%", "任何变动": the short name used in C9. */
export function conditionShort(c: ConditionInput, currency: string): string {
  if (c.type === 'target') return price(c.targetMinor, currency);
  if (c.type === 'drop') return `${t('c.cond.drop')} ${c.dropPercent}%`;
  return t('c.cond.any');
}

export const sameCondition = (a: ConditionInput, b: ConditionInput) => JSON.stringify(a) === JSON.stringify(b);
