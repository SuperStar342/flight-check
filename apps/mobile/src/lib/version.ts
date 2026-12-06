// V-01、V-03：服务端说这个版本过低时记在本机，直到 App 版本号变化才清除。不按时间或其他线索自行判定（V-04）。
import Constants from 'expo-constants';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { prefs } from './prefs';

const KEY = 'version.tooOld';

export const APP_VERSION = Constants.expoConfig?.version ?? '0.0.0';
/** Sent with every request (V-01). */
export const APP_HEADERS: Readonly<Record<string, string>> = { 'x-app-platform': Platform.OS, 'x-app-version': APP_VERSION };

export interface TooOld {
  /** The app version the server judged; a different installed version clears it. */
  readonly appVersion: string;
  readonly minVersion: string;
  /** V-06: this platform's store page, from the server. */
  readonly storeUrl: string;
}

function load(): TooOld | null {
  try {
    const saved = JSON.parse(prefs.get(KEY) ?? 'null') as TooOld | null;
    if (saved && saved.appVersion === APP_VERSION) return saved;
    if (saved) prefs.remove(KEY); // updated since: ask again (V-03)
  } catch {
    prefs.remove(KEY);
  }
  return null;
}

let current: TooOld | null | undefined;
const listeners = new Set<() => void>();
const read = () => (current === undefined ? (current = load()) : current);

/** Called by api() on the server's app_too_old answer. */
export function markTooOld(detail: Readonly<Record<string, unknown>>) {
  const next: TooOld = { appVersion: APP_VERSION, minVersion: String(detail.minVersion ?? ''), storeUrl: String(detail.storeUrl ?? '') };
  prefs.set(KEY, JSON.stringify(next));
  current = next;
  for (const l of listeners) l();
}

export function useTooOld(): TooOld | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    read,
    read,
  );
}
