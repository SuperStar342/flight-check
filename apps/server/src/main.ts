import pg from 'pg';
import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { migrate } from './migrate.ts';
import { createSource } from './sources/index.ts';

const config = loadConfig(process.env);
const source = createSource(config.env);
const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });
const applied = await migrate(pool);
const app = buildApp({ config, pool, logger: true });

app.log.info({ applied, source: source.declaration.id }, 'ready to listen');

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void app.close().then(() => pool.end());
  });
}

await app.listen({ host: config.host, port: config.port });
