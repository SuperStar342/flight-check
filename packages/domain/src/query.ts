export const CABINS = ['economy', 'premium', 'business', 'first'] as const;
export type Cabin = (typeof CABINS)[number];

export interface RouteQuery {
  readonly origin: string;
  readonly destination: string;
  readonly departDate: string;
  readonly returnDate: string | null;
  readonly cabin: Cabin;
  readonly adults: number;
  readonly currency: string;
}

export type QueryProblem =
  | 'origin_invalid'
  | 'destination_invalid'
  | 'same_airport'
  | 'depart_invalid'
  | 'return_invalid'
  | 'return_before_depart'
  | 'cabin_invalid'
  | 'adults_invalid'
  | 'currency_invalid';

const CODE = /^[A-Z]{3}$/;

export function isCalendarDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

export function validateQuery(q: RouteQuery): QueryProblem[] {
  const problems: QueryProblem[] = [];
  if (!CODE.test(q.origin)) problems.push('origin_invalid');
  if (!CODE.test(q.destination)) problems.push('destination_invalid');
  if (q.origin === q.destination) problems.push('same_airport');
  const departOk = isCalendarDate(q.departDate);
  if (!departOk) problems.push('depart_invalid');
  if (q.returnDate !== null) {
    if (!isCalendarDate(q.returnDate)) problems.push('return_invalid');
    else if (departOk && q.returnDate < q.departDate) problems.push('return_before_depart');
  }
  if (!CABINS.includes(q.cabin)) problems.push('cabin_invalid');
  if (!Number.isInteger(q.adults) || q.adults < 1 || q.adults > 9) problems.push('adults_invalid');
  if (!CODE.test(q.currency)) problems.push('currency_invalid');
  return problems;
}

export function queryKey(q: RouteQuery): string {
  return [q.origin, q.destination, q.departDate, q.returnDate ?? '', q.cabin, q.adults, q.currency].join('|');
}
