import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Client } from 'pg';

/**
 * Lightweight idempotent SQL migration runner.
 *
 * Scans the `migrations/` directory alongside this file (and also the
 * `src/database/migrations/` path used in the production Docker image — the
 * Dockerfile copies the raw `src/database` tree next to `dist/`) in filename
 * order and executes any file not yet recorded in `schema_migrations`.
 */
export async function runSqlMigrations(): Promise<{ applied: string[] }> {
  const candidates = [
    join(__dirname, 'migrations'),
    resolve(__dirname, '../../src/database/migrations'),
    resolve(process.cwd(), 'src/database/migrations'),
  ];
  const dir = candidates.find((p) => existsSync(p));
  let files: string[] = [];
  if (!dir) {
    return { applied: [] };
  }
  try {
    files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  } catch {
    return { applied: [] };
  }
  const migrationsDir = dir;

  const client = new Client({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'postgres',
    database: process.env.DB_NAME || 'procheeck',
  });
  await client.connect();

  const applied: string[] = [];
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name       TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const { rows: existing } = await client.query<{ name: string }>(
      'SELECT name FROM schema_migrations',
    );
    const done = new Set(existing.map((r) => r.name));

    for (const file of files) {
      if (done.has(file)) continue;
      const sql = readFileSync(join(migrationsDir, file), 'utf8');
      // eslint-disable-next-line no-console
      console.log(`[migrations] applying ${file}`);
      await client.query(sql);
      await client.query(
        'INSERT INTO schema_migrations(name) VALUES($1) ON CONFLICT DO NOTHING',
        [file],
      );
      applied.push(file);
    }
  } finally {
    await client.end();
  }

  return { applied };
}
