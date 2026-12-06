// V-01、V-06：按平台的最低支持版本。低于它的请求不做业务处理，只回「版本过低」和本平台的商店地址。

export const VERSION = /^\d{1,4}(\.\d{1,4}){0,3}$/;

export type GatedPlatform = 'ios' | 'android';

export interface VersionFloor {
  readonly minVersion: string;
  readonly storeUrl: string;
}

export type VersionFloors = Readonly<Partial<Record<GatedPlatform, VersionFloor>>>;

/** Dotted numbers, compared part by part; missing parts count as 0 ("1.2" equals "1.2.0"). */
export function compareVersions(a: string, b: string): number {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return Math.sign(d);
  }
  return 0;
}

/**
 * The floor this request falls under, or null to let it through. Only iOS and Android are gated;
 * a request without a readable platform and version (web, tools, a malformed header) goes through.
 */
export function belowFloor(floors: VersionFloors, platform: unknown, version: unknown): VersionFloor | null {
  if (platform !== 'ios' && platform !== 'android') return null;
  if (typeof version !== 'string' || !VERSION.test(version)) return null;
  const floor = floors[platform];
  return floor && compareVersions(version, floor.minVersion) < 0 ? floor : null;
}
