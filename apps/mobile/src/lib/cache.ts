// B6、D7、E5：最近一次成功的数据存在本机，没有网络时照常显示，并写明保存时间。
import { ApiError } from './api';
import { prefs } from './prefs';

const PREFIX = 'cache.';
const DETAILS = 'cache.details';
const MAX_DETAILS = 20;

interface Entry<T> {
  readonly account: string;
  readonly savedAt: number;
  readonly data: T;
}

function load<T>(name: string, account: string): Entry<T> | undefined {
  try {
    const raw = prefs.get(PREFIX + name);
    const entry = raw === null ? undefined : (JSON.parse(raw) as Entry<T>);
    return entry?.account === account ? entry : undefined;
  } catch {
    return undefined;
  }
}

function save(name: string, account: string, data: unknown) {
  try {
    prefs.set(PREFIX + name, JSON.stringify({ account, savedAt: Date.now(), data }));
    if (!name.startsWith('monitor.')) return;
    // Monitor details are kept for the most recently opened ones only.
    const ids = [name, ...(JSON.parse(prefs.get(DETAILS) ?? '[]') as string[]).filter((n) => n !== name)];
    for (const old of ids.slice(MAX_DETAILS)) prefs.remove(PREFIX + old);
    prefs.set(DETAILS, JSON.stringify(ids.slice(0, MAX_DETAILS)));
  } catch {
    // A full or unavailable store only loses the offline copy.
  }
}

export function forgetCache(name: string) {
  prefs.remove(PREFIX + name);
}

/**
 * Query options that start from the saved copy and save every fresh answer.
 * The saved copy is shown at once and refreshed in the background.
 */
export function cached<T>(name: string, account: string | undefined, fetch: () => Promise<T>) {
  return {
    queryFn: async () => {
      const data = await fetch();
      if (account) save(name, account, data);
      return data;
    },
    initialData: () => (account ? load<T>(name, account)?.data : undefined),
    initialDataUpdatedAt: () => (account ? load<T>(name, account)?.savedAt : undefined),
  };
}

/** Showing saved data because the server could not be reached (not because it refused). */
export function isOffline(query: { readonly data: unknown; readonly error: unknown; readonly isError: boolean }): boolean {
  return query.isError && query.data !== undefined && query.error instanceof ApiError && query.error.unanswered;
}

/** A failure with nothing to show: the error states (B4, D6, E4). */
export const failedEmpty = (query: { readonly data: unknown; readonly isError: boolean }) => query.isError && query.data === undefined;
