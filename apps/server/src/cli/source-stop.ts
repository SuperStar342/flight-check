// 登记数据源终止（F-13）。用法：
//   node src/cli/source-stop.ts list
//   node src/cli/source-stop.ts record --source travelpayouts --at 2027-01-31T16:00:00Z [--routes PEK-SHA,SHA-PEK] [--note 合作结束]
//   node src/cli/source-stop.ts cancel <id>     撤回还没生效处理的登记
//   node src/cli/source-stop.ts lift <id>       同一来源恢复供价，解除整个来源的终止
// 需要 DATABASE_URL。生效后由服务端的提醒轮次处理（F-14、F-15）。
import { parseArgs } from 'node:util';
import pg from 'pg';
import { migrate } from '../migrate.ts';
import { cancelStop, liftStop, listStops, recordStop } from '../source-stops.ts';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { source: { type: 'string' }, at: { type: 'string' }, routes: { type: 'string' }, note: { type: 'string', default: '' } },
});
const [command, id] = positionals;
const say = (line: string) => process.stdout.write(`${line}
`);
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
const pool = new pg.Pool({ connectionString: url, max: 1 });
try {
  await migrate(pool);
  if (command === 'list') {
    for (const s of await listStops(pool)) say(JSON.stringify(s));
  } else if (command === 'record') {
    if (!values.source || !values.at) throw new Error('record needs --source and --at');
    const routes = values.routes ? values.routes.split(',').map((r) => r.trim().toUpperCase()) : null;
    say(JSON.stringify(await recordStop(pool, { source: values.source, routes, effectiveAt: Date.parse(values.at), note: values.note })));
  } else if ((command === 'cancel' || command === 'lift') && id) {
    const ok = command === 'cancel' ? await cancelStop(pool, id) : await liftStop(pool, id, Date.now());
    say(ok ? `${command}: done` : `${command}: nothing changed (unknown id, already applied, or not a whole-source stop)`);
    if (!ok) process.exitCode = 1;
  } else {
    throw new Error('usage: list | record --source <id> --at <ISO time> [--routes A-B,...] [--note text] | cancel <id> | lift <id>');
  }
} finally {
  await pool.end();
}
