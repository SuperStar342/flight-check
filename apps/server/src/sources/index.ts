import type { FareSource } from '@flightcheck/domain';
import type { Config } from '../config.ts';
import { scenarios, SimulatedSource } from './simulated.ts';

export function createSource(env: Config['env'], linkBase: string | null = null): FareSource {
  if (env === 'production') throw new Error('the simulated fare source must not run in production');
  return new SimulatedSource({ script: scenarios.walk, now: Date.now, ...(linkBase ? { linkBase } : {}) });
}
