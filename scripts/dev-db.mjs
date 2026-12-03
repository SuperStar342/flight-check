import { devDatabaseUrl, startDevDatabase, stopDevDatabase } from './lib/dev-db.mjs';

if (process.argv[2] === 'stop') {
  console.log((await stopDevDatabase()) ? 'database stopped' : 'database was not running');
} else {
  console.log((await startDevDatabase()) ? 'database started' : 'database already running');
  console.log(devDatabaseUrl);
}
