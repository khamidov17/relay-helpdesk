import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { sqlClient } from '../src/db';

async function migrate() {
  const folder = join(process.cwd(), 'db');
  const files = (await readdir(folder)).filter((file) => /^\d+.*\.sql$/.test(file)).sort();
  await sqlClient.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(81827419)`;
    await tx`create table if not exists relay_migrations(name text primary key, sha256 text not null, applied_at timestamptz default now())`;
    for (const file of files) {
      const sql = await readFile(join(folder, file), 'utf8');
      const sha = createHash('sha256').update(sql).digest('hex');
      const [applied] = await tx`select sha256 from relay_migrations where name = ${file}`;
      if (applied && applied.sha256 !== sha) throw new Error('Applied migration changed: ' + file);
      if (applied) continue;
      await tx.unsafe(sql);
      await tx`insert into relay_migrations(name,sha256) values (${file},${sha})`;
      console.log('Applied', file);
    }
  });
}
migrate()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => sqlClient.end());
