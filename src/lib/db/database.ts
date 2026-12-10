import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { logger } from '@/lib/platform/logger';

import { runMigrations, type MigrationResult } from './migrations';

export const DEFAULT_DATABASE_FILE = path.join('.data', 'a-e.db');

export function resolveDatabasePath(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.A_E_DATABASE_PATH?.trim();
  if (!configured) return path.join(process.cwd(), DEFAULT_DATABASE_FILE);
  return configured === ':memory:' ? configured : path.resolve(configured);
}

/** Opens a SQLite database with the pragmas this application relies on. */
export function openDatabase(file: string): DatabaseSync {
  if (file !== ':memory:') {
    const directory = path.dirname(file);
    const existed = existsSync(directory);
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    if (!existed) {
      try {
        chmodSync(directory, 0o700);
      } catch {
        // A shared deployment may deliberately manage directory ownership.
      }
    }
  }

  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  if (file !== ':memory:') {
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        chmodSync(`${file}${suffix}`, 0o600);
      } catch {
        // Best-effort hardening; the database still opens if chmod is unsupported.
      }
    }
  }
  return db;
}

export interface DatabaseHandle {
  db: DatabaseSync;
  migrations: MigrationResult;
}

let handle: DatabaseHandle | null = null;
let failure: Error | null = null;

/**
 * Lazy singleton. Opening at module load would create files during `next build`,
 * so every caller asks at request time.
 */
export function getDatabase(): DatabaseSync {
  if (handle) return handle.db;
  if (failure) throw failure;

  try {
    const db = openDatabase(resolveDatabasePath());
    const migrations = runMigrations(db);
    if (migrations.applied.length > 0) {
      logger.info('database.migrated', { applied: migrations.applied });
    }
    handle = { db, migrations };
    return db;
  } catch (error) {
    failure = error instanceof Error ? error : new Error('Database initialisation failed.');
    logger.error('database.open_failed', { error });
    throw failure;
  }
}

export function databaseReady(): boolean {
  try {
    getDatabase();
    return true;
  } catch {
    return false;
  }
}

export function getMigrationStatus(): MigrationResult | null {
  return handle?.migrations ?? null;
}

/** Closes the singleton. Tests call this between suites; the process never needs to. */
export function closeDatabase(): void {
  if (!handle) return;
  try {
    handle.db.close();
  } finally {
    handle = null;
    failure = null;
  }
}

/** Resets cached state without closing, for tests that inject their own path. */
export function resetDatabaseForTests(): void {
  closeDatabase();
}
