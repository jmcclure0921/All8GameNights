// Applies the repository's migrations to a throwaway database on the local Postgres, so
// tests can check how each migration treats data written by the ones before it.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import pg from 'pg';

// Tests run from the repository root.
const migrationsDir = path.resolve(process.cwd(), 'supabase/migrations');

export function migrationFiles(): string[] {
  return readdirSync(migrationsDir)
    .filter((name) => /^\d{3}_.+\.sql$/.test(name))
    .sort();
}

export interface ScratchDatabase {
  client: pg.Client;
  /** Applies every migration whose number is at most `through` (e.g. 5), not yet applied. */
  migrateThrough: (through: number) => Promise<void>;
  drop: () => Promise<void>;
}

/** Creates an empty database with the Supabase pieces the migrations rely on stubbed. */
export async function createScratchDatabase(adminUrl: string): Promise<ScratchDatabase> {
  const name = `agn_migration_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`create database ${name}`);
  await admin.end();

  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  // The roles exist cluster-wide in Supabase's Postgres; the schemas are per database.
  await client.query(`
    create schema if not exists extensions;
    create schema if not exists realtime;
    create or replace function realtime.send(payload jsonb, event text, topic text, private boolean)
    returns void language sql as $$ select null::void $$;
  `);

  const applied = new Set<string>();
  return {
    client,
    async migrateThrough(through: number) {
      for (const file of migrationFiles()) {
        if (Number(file.slice(0, 3)) > through || applied.has(file)) continue;
        await client.query(readFileSync(path.join(migrationsDir, file), 'utf8'));
        applied.add(file);
      }
    },
    async drop() {
      await client.end();
      const cleanup = new pg.Client({ connectionString: adminUrl });
      await cleanup.connect();
      await cleanup.query(`drop database if exists ${name} with (force)`);
      await cleanup.end();
    },
  };
}
