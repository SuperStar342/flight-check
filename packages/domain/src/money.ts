export interface Money {
  readonly minor: number;
  readonly currency: string;
}

const ZERO = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']);
const THREE = new Set(['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']);

export function minorDigits(currency: string): number {
  if (ZERO.has(currency)) return 0;
  if (THREE.has(currency)) return 3;
  return 2;
}

export function money(amount: number, currency: string): Money {
  return { minor: Math.round(amount * 10 ** minorDigits(currency)), currency };
}

export function majorAmount(m: Money): number {
  return m.minor / 10 ** minorDigits(m.currency);
}

// 整数金额不带小数；有零头时必须显示，否则「看起来等于目标价」会误导。
export function formatMoney(m: Money, locale = 'zh-CN'): string {
  const digits = minorDigits(m.currency);
  const fraction = m.minor % 10 ** digits === 0 ? 0 : digits;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: m.currency,
    minimumFractionDigits: fraction,
    maximumFractionDigits: fraction,
  }).format(majorAmount(m));
}
