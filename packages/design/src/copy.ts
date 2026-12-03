import { copyZhCN, type CopyKey } from './generated/copy.ts';

type Vars<S extends string> = S extends `${string}{${infer Name}}${infer Rest}` ? Name | Vars<Rest> : never;
type VarsOf<K extends CopyKey> = Vars<(typeof copyZhCN)[K]>;
type Args<K extends CopyKey> = [VarsOf<K>] extends [never] ? [] : [vars: Record<VarsOf<K>, string | number>];

export function t<K extends CopyKey>(key: K, ...args: Args<K>): string {
  const vars = (args[0] ?? {}) as Record<string, string | number>;
  return copyZhCN[key].replace(/\{(\w+)\}/g, (whole, name: string) => String(vars[name] ?? whole));
}
