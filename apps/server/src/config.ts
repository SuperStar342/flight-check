import { z } from 'zod';
import { VERSION, type VersionFloors } from './version-gate.ts';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3333),
  DATABASE_URL: z.string().min(1),
  DEV_ORIGINS: z.string().default('http://localhost:8081,http://127.0.0.1:8081'),
  /** Only when "enhanced push security" is turned on for the Expo project. Never logged. */
  EXPO_ACCESS_TOKEN: z.string().min(1).optional(),
  /** V-01, V-02: raise a platform's floor only once that version is downloadable from its store. */
  MIN_VERSION_IOS: z.string().regex(VERSION).optional(),
  MIN_VERSION_ANDROID: z.string().regex(VERSION).optional(),
  /** V-06: the app's page in each store; required with that platform's floor. */
  STORE_URL_IOS: z.url({ protocol: /^https$/ }).optional(),
  STORE_URL_ANDROID: z.url({ protocol: /^https$/ }).optional(),
})
  .refine((v) => !v.MIN_VERSION_IOS || v.STORE_URL_IOS, { message: 'MIN_VERSION_IOS needs STORE_URL_IOS', path: ['STORE_URL_IOS'] })
  .refine((v) => !v.MIN_VERSION_ANDROID || v.STORE_URL_ANDROID, { message: 'MIN_VERSION_ANDROID needs STORE_URL_ANDROID', path: ['STORE_URL_ANDROID'] });

export interface Config {
  readonly env: 'development' | 'test' | 'production';
  readonly host: string;
  readonly port: number;
  readonly databaseUrl: string;
  readonly devOrigins: readonly string[];
  /** M4-4: the mock booking page this server serves outside production; null in production. */
  readonly devBookUrl: string | null;
  readonly expoAccessToken: string | undefined;
  /** V-01: per-platform minimum app version and store page; a platform without one is not gated. */
  readonly versionFloors: VersionFloors;
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const v = schema.parse(env);
  return {
    env: v.NODE_ENV,
    host: v.HOST,
    port: v.PORT,
    databaseUrl: v.DATABASE_URL,
    devOrigins: v.NODE_ENV === 'production' ? [] : v.DEV_ORIGINS.split(',').filter(Boolean),
    // The phone reaches this through adb reverse, the web preview directly.
    devBookUrl: v.NODE_ENV === 'production' ? null : `http://localhost:${v.PORT}/dev/book`,
    expoAccessToken: v.EXPO_ACCESS_TOKEN,
    versionFloors: {
      ...(v.MIN_VERSION_IOS && v.STORE_URL_IOS ? { ios: { minVersion: v.MIN_VERSION_IOS, storeUrl: v.STORE_URL_IOS } } : {}),
      ...(v.MIN_VERSION_ANDROID && v.STORE_URL_ANDROID ? { android: { minVersion: v.MIN_VERSION_ANDROID, storeUrl: v.STORE_URL_ANDROID } } : {}),
    },
  };
}
