import { chmod, mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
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
    expect(names).toEqual(
      expect.arrayContaining([
        'vigil_incidents',
        'vigil_incident_timeline',
        'vigil_anomalies',
        'vigil_responses',
        'vigil_dependency_scans',
        'vigil_posture_snapshots',
        'vigil_settings',
      ]),
    );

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

    const vigil = db
      .prepare('SELECT name, checksum FROM schema_migrations WHERE version = 19')
      .get() as { name: string; checksum: string };
    expect(vigil.name).toBe('vigil_incidents_anomalies_responses_and_security_evidence');
    expect(vigil.checksum).toBe(migrationChecksum(MIGRATIONS[18]!.sql));

    const multimodal = db
      .prepare('SELECT name, checksum FROM schema_migrations WHERE version = 20')
      .get() as { name: string; checksum: string };
    expect(multimodal.name).toBe('multimodal_image_assets_and_versions');
    expect(multimodal.checksum).toBe(migrationChecksum(MIGRATIONS[19]!.sql));

    const vigilIndexes = (
      db.prepare("PRAGMA index_list('vigil_incidents')").all() as Array<{ name: string }>
    ).map((index) => index.name);
    expect(vigilIndexes).toContain('vigil_incidents_active_group_idx');

    const multimodalIndexes = (
      db.prepare("PRAGMA index_list('multimodal_asset_metadata')").all() as Array<{ name: string }>
    ).map((index) => index.name);
    expect(multimodalIndexes).toEqual(
      expect.arrayContaining([
        'multimodal_asset_owner_created_idx',
        'multimodal_asset_parent_idx',
        'multimodal_asset_root_idx',
        'multimodal_asset_generation_output_idx',
      ]),
    );
    expect(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
        .get('multimodal_asset_metadata'),
    ).toBeTruthy();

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

describe('database file permissions', () => {
  it('creates the database and its directory owner-only', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'ae-db-perms-'));
    const file = path.join(directory, 'nested', 'a-e.db');
    const db = openDatabase(file);
    try {
      const directoryMode = (await stat(path.dirname(file))).mode & 0o777;
      const fileMode = (await stat(file)).mode & 0o777;
      expect(directoryMode).toBe(0o700);
      expect(fileMode).toBe(0o600);
    } finally {
      db.close();
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe('database directory ownership', () => {
  it('does not change the mode of an existing shared directory', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'ae-db-existing-'));
    const file = path.join(directory, 'a-e.db');
    await chmod(directory, 0o755);
    const db = openDatabase(file);
    try {
      expect((await stat(directory)).mode & 0o777).toBe(0o755);
    } finally {
      db.close();
      await rm(directory, { recursive: true, force: true });
    }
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
