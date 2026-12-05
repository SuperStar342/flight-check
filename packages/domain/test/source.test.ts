import { describe, expect, it } from 'vitest';
import { licenceProblems, type SourceDeclaration } from '../src/index.ts';

const declaration = (over: Partial<SourceDeclaration> = {}): SourceDeclaration => ({
  id: 'x',
  name: 'X',
  kind: 'cached',
  currencies: ['CNY'],
  cabins: ['economy'],
  cityCodes: false,
  roundTrip: true,
  maxAdvanceDays: 330,
  limits: { perMinute: 60, perMonth: null },
  allows: { schedule: true, storeHistory: true, display: true, notify: true, link: false },
  terms: { reference: 'reply of 2027-01-05', confirmedOn: '2027-01-05' },
  ...over,
});

describe('licenceProblems (G0)', () => {
  it('passes a source with written terms that allows scheduled checks, history, display and alerts; links are optional', () => {
    expect(licenceProblems(declaration())).toEqual([]);
  });

  it('names every missing permission, and a missing terms record', () => {
    expect(licenceProblems(declaration({ terms: null, allows: { schedule: false, storeHistory: true, display: true, notify: false, link: true } }))).toEqual([
      'no_terms',
      'schedule',
      'notify',
    ]);
  });
});
