import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { DbClient, getDb } from './client.js';
import { logger } from '../config/logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, '../../../../database/migrations');

export async function runMigrations(db?: DbClient): Promise<string[]> {
  const client = db ?? (await getDb());

  await client.exec(`
    CREATE TABLE IF NOT EXISTS _schema_migrations (
      filename VARCHAR(255) PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const appliedRes = await client.query<{ filename: string }>('SELECT filename FROM _schema_migrations');
  const applied = new Set(appliedRes.rows.map((r) => r.filename));

  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const newlyApplied: string[] = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    let sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf-8');
    // PGlite does not require pgcrypto extension for gen_random_uuid() in PG16 (built-in)
    if (client.mode === 'pglite') {
      sql = sql.replace(/CREATE EXTENSION IF NOT EXISTS "pgcrypto";/g, '-- built-in gen_random_uuid in PG16');
    }
    await client.exec(sql);
    await client.query('INSERT INTO _schema_migrations (filename) VALUES ($1)', [file]);
    newlyApplied.push(file);
    logger.info('Applied migration', { file });
  }
  return newlyApplied;
}

if (process.argv[1] && process.argv[1].endsWith('migrate.ts')) {
  runMigrations()
    .then((applied) => {
      console.log('Migrations complete:', applied);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exit(1);
    });
}
