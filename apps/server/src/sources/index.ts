import { licenceProblems, type FareSource } from '@flightcheck/domain';
import type { Config } from '../config.ts';
import { scenarios, SimulatedSource } from './simulated.ts';

export function createSource(env: Config['env'], linkBase: string | null = null): FareSource {
  if (env === 'production') throw new Error('the simulated fare source must not run in production');
  return new SimulatedSource({ script: scenarios.walk, now: Date.now, ...(linkBase ? { linkBase } : {}) });
}

/** G0: production refuses to start on a source without written permission for what FlightCheck does. */
export function assertLicensed(env: Config['env'], source: FareSource): void {
  if (env !== 'production') return;
  const problems = licenceProblems(source.declaration);
  if (problems.length) throw new Error(`fare source ${source.declaration.id} is not licensed for production: ${problems.join(', ')}`);
}
