import type { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';

import {
  MIGRATIONS,
  MigrationError,
  migrationChecksum,
  openDatabase,
  resolveDatabasePath,
  runMigrations,
} from '@/lib/db';

const open = () => openDatabase(':memory:');

describe('migrations', () => {
  it('creates the schema and records applied versions', () => {
    const db = open();
    const result = runMigrations(db);

    expect(result.applied).toEqual(MIGRATIONS.map((migration) => migration.version));
    expect(result.skipped).toEqual([]);

    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all() as Array<{ name: string }>;
    const names = tables.map((row) => row.name);

    expect(names).toContain('conversations');
    expect(names).toContain('messages');
    expect(names).toContain('sessions');
    expect(names).toContain('schema_migrations');

    const record = db
      .prepare('SELECT name, checksum FROM schema_migrations WHERE version = 1')
      .get() as { name: string; checksum: string };
    expect(record.name).toBe('conversations_messages_sessions');
    expect(record.checksum).toBe(migrationChecksum(MIGRATIONS[0]!.sql));

    const latest = db
      .prepare('SELECT name, checksum FROM schema_migrations WHERE version = 2')
      .get() as { name: string; checksum: string };
    expect(latest.name).toBe('streaming_message_metadata');
    expect(latest.checksum).toBe(migrationChecksum(MIGRATIONS[1]!.sql));

    const messageColumns = (
      db.prepare('PRAGMA table_info(messages)').all() as Array<{ name: string }>
    ).map((column) => column.name);
    expect(messageColumns).toEqual(
      expect.arrayContaining(['input_tokens', 'output_tokens', 'finish_reason', 'error_code']),
    );

    db.close();
  });

  it('is idempotent', () => {
    const db = open();
    runMigrations(db);
    const second = runMigrations(db);

    expect(second.applied).toEqual([]);
    expect(second.skipped).toEqual(MIGRATIONS.map((migration) => migration.version));
    db.close();
  });

  it('refuses a migration whose SQL changed after being applied', () => {
    const db = open();
    runMigrations(db);
    db.prepare('UPDATE schema_migrations SET checksum = ? WHERE version = 1').run('tampered');

    expect(() => runMigrations(db)).toThrow(MigrationError);
    db.close();
  });

  it('reports a path default and honours an override', () => {
    expect(resolveDatabasePath({} as unknown as NodeJS.ProcessEnv)).toContain('.data');
    expect(
      resolveDatabasePath({ A_E_DATABASE_PATH: '/tmp/ae-test.db' } as unknown as NodeJS.ProcessEnv),
    ).toBe('/tmp/ae-test.db');
    expect(
      resolveDatabasePath({ A_E_DATABASE_PATH: ':memory:' } as unknown as NodeJS.ProcessEnv),
    ).toBe(':memory:');
  });
});

describe('database pragmas', () => {
  let db: DatabaseSync | null = null;

  afterEach(() => {
    db?.close();
    db = null;
  });

  it('enforces foreign keys', () => {
    db = open();
    expect(db.prepare('PRAGMA foreign_keys').get()).toMatchObject({ foreign_keys: 1 });
  });
});
