import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export interface PostgresOptions {
  readonly dir: string;
  readonly port: number;
  readonly user: string;
  readonly password: string;
}

// 不用 embedded-postgres 自带的停止方法：它在 Windows 上强杀，会留下孤儿进程和删不掉的目录。
async function binaries(): Promise<{ initdb: string; pg_ctl: string }> {
  const os = process.platform === 'win32' ? 'windows' : process.platform;
  return (await import(`@embedded-postgres/${os}-${process.arch}`)) as { initdb: string; pg_ctl: string };
}

// 输出必须丢弃或写文件：继承管道会让 pg_ctl 一直等后台进程退出。
function run(file: string, args: string[]): void {
  const { status, error } = spawnSync(file, args, { stdio: 'ignore', windowsHide: true });
  if (error) throw error;
  if (status !== 0) throw new Error(`${path.basename(file)} exited with ${status}`);
}

export async function startPostgres({ dir, port, user, password }: PostgresOptions): Promise<void> {
  const { initdb, pg_ctl } = await binaries();
  if (!existsSync(path.join(dir, 'PG_VERSION'))) {
    mkdirSync(path.dirname(dir), { recursive: true });
    const secret = `${dir}.pw`;
    writeFileSync(secret, password, { mode: 0o600 });
    try {
      run(initdb, ['-D', dir, '-U', user, `--pwfile=${secret}`, '--auth=scram-sha-256', '--encoding=UTF8', '--locale=C']);
    } finally {
      rmSync(secret, { force: true });
    }
  }
  run(pg_ctl, ['start', '-D', dir, '-w', '-t', '30', '-l', `${dir}.log`, '-o', `-p ${port} -h 127.0.0.1`]);
}

export async function stopPostgres(dir: string): Promise<void> {
  const { pg_ctl } = await binaries();
  run(pg_ctl, ['stop', '-D', dir, '-m', 'fast', '-w', '-t', '30']);
}
