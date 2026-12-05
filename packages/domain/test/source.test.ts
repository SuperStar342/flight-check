import { describe, expect, it } from 'vitest';
import { licenceProblems, sourceVerdict, type SourceDeclaration } from '../src/index.ts';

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

describe('sourceVerdict (F-11, P-SOURCE-DOWN)', () => {
  it('is down only when every request failed, with at least 3 requests over at least 2 routes', () => {
    expect(sourceVerdict({ requests: 3, failures: 3, keys: 2 })).toBe('down');
    expect(sourceVerdict({ requests: 9, failures: 9, keys: 1 })).toBe('unchanged'); // one broken route is not the source
    expect(sourceVerdict({ requests: 2, failures: 2, keys: 2 })).toBe('unchanged');
  });

  it('is up as soon as one request did not fail, and keeps the old verdict with no requests', () => {
    expect(sourceVerdict({ requests: 10, failures: 9, keys: 5 })).toBe('up');
    expect(sourceVerdict({ requests: 0, failures: 0, keys: 0 })).toBe('unchanged');
  });
});
