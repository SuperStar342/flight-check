import { APP_HEADERS, markTooOld } from './version';

const BASE = process.env.EXPO_PUBLIC_API_URL ?? 'http://127.0.0.1:3333';
const TIMEOUT_MS = 15_000;

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  /** The server's error object, e.g. `{ code, monitorId }` or `{ code, problems }`. */
  readonly detail: Readonly<Record<string, unknown>>;

  constructor(status: number, code: string, detail: Record<string, unknown> = {}) {
    super(`${status} ${code}`);
    this.status = status;
    this.code = code;
    this.detail = detail;
  }

  /** No answer at all: offline, timeout, or the connection dropped. The outcome is unknown. */
  get unanswered() {
    return this.status === 0;
  }
}

export interface ApiOptions {
  readonly method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  readonly body?: unknown;
  readonly token?: string;
  readonly headers?: Readonly<Record<string, string>>;
}

export async function api<T>(path: string, { method = 'GET', body, token, headers = {} }: ApiOptions = {}): Promise<T> {
  if (!__DEV__ && !BASE.startsWith('https://')) throw new ApiError(0, 'insecure_api');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(BASE + path, {
      method,
      signal: controller.signal,
      headers: {
        ...APP_HEADERS,
        ...headers,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const json = (await response.json().catch(() => null)) as { error?: Record<string, unknown> } | null;
    if (!response.ok) {
      const error = json?.error ?? {};
      // V-03: A10 covers everything at once; whatever was in flight just stops, without retrying.
      if (response.status === 426 && error.code === 'app_too_old') markTooOld(error);
      throw new ApiError(response.status, typeof error.code === 'string' ? error.code : 'unknown', error);
    }
    return json as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(0, controller.signal.aborted ? 'timeout' : 'network');
  } finally {
    clearTimeout(timer);
  }
}

export function errorNumber(area: string, error: unknown): string {
  const status = error instanceof ApiError ? error.status : 0;
  return `${area}-${status === 0 ? 'NET' : status}`;
}
