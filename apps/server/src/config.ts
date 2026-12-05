import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3333),
  DATABASE_URL: z.string().min(1),
  DEV_ORIGINS: z.string().default('http://localhost:8081,http://127.0.0.1:8081'),
  /** Only when "enhanced push security" is turned on for the Expo project. Never logged. */
  EXPO_ACCESS_TOKEN: z.string().min(1).optional(),
});

export interface Config {
  readonly env: 'development' | 'test' | 'production';
  readonly host: string;
  readonly port: number;
  readonly databaseUrl: string;
  readonly devOrigins: readonly string[];
  /** M4-4: the mock booking page this server serves outside production; null in production. */
  readonly devBookUrl: string | null;
  readonly expoAccessToken: string | undefined;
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
  };
}
