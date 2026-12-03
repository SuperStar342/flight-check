import type { Cabin, ConditionType } from '@flightcheck/domain';
import { useSyncExternalStore } from 'react';
import type { Airport } from './monitors';
import { prefs } from './prefs';

// M-08：草稿只存本机、只保留一份；提交成功后清除。
const KEY = 'monitor.draft';

export interface Draft {
  readonly trip: 'oneway' | 'round';
  readonly from: Airport | null;
  readonly to: Airport | null;
  readonly departDate: string | null;
  readonly returnDate: string | null;
  readonly cabin: Cabin;
  readonly adults: number;
  readonly condition: ConditionType;
  /** Text as typed, in major units of the default currency. */
  readonly target: string;
  readonly drop: string;
  /** Idempotency key of a submission whose outcome is still unknown (M-09). */
  readonly submitKey: string | null;
}

export const EMPTY_DRAFT: Draft = {
  trip: 'oneway',
  from: null,
  to: null,
  departDate: null,
  returnDate: null,
  cabin: 'economy',
  adults: 1,
  condition: 'target',
  target: '',
  drop: '10',
  submitKey: null,
};

function read(): Draft {
  try {
    const raw = prefs.get(KEY);
    return raw ? { ...EMPTY_DRAFT, ...(JSON.parse(raw) as Partial<Draft>) } : EMPTY_DRAFT;
  } catch {
    return EMPTY_DRAFT;
  }
}

let current: Draft | null = null;
const listeners = new Set<() => void>();
const get = () => (current ??= read());

/** Anything the user filled in, as opposed to an untouched form. */
export const hasContent = (d: Draft) =>
  d.from !== null || d.to !== null || d.departDate !== null || d.target !== '' || d.adults !== 1 || d.cabin !== 'economy';

export const draftStore = {
  get,
  /** Changing the form forgets a pending submit key: a different body needs a new key. */
  update(patch: Partial<Draft>) {
    const next = { ...get(), ...(Object.keys(patch).every((k) => k === 'submitKey') ? {} : { submitKey: null }), ...patch };
    current = next;
    if (hasContent(next)) prefs.set(KEY, JSON.stringify(next));
    else prefs.remove(KEY);
    for (const l of listeners) l();
  },
  clear() {
    current = EMPTY_DRAFT;
    prefs.remove(KEY);
    for (const l of listeners) l();
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export const useDraft = () => useSyncExternalStore(draftStore.subscribe, draftStore.get, draftStore.get);
