const BASE = process.env.EXPO_PUBLIC_API_URL ?? 'http://127.0.0.1:3333';
const TIMEOUT_MS = 15_000;

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string) {
    super(`${status} ${code}`);
    this.status = status;
    this.code = code;
  }
}

export interface ApiOptions {
  readonly method?: 'GET' | 'POST';
  readonly body?: unknown;
  readonly token?: string;
}

export async function api<T>(path: string, { method = 'GET', body, token }: ApiOptions = {}): Promise<T> {
  if (!__DEV__ && !BASE.startsWith('https://')) throw new ApiError(0, 'insecure_api');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(BASE + path, {
      method,
      signal: controller.signal,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const json = (await response.json().catch(() => null)) as { error?: { code?: string } } | null;
    if (!response.ok) throw new ApiError(response.status, json?.error?.code ?? 'unknown');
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
