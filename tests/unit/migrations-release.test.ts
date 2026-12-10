// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { MIGRATIONS, openDatabase, runMigrations } from '@/lib/db';

function integrity(db: ReturnType<typeof openDatabase>) {
  const check = db.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
  expect(check.integrity_check).toBe('ok');
  expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
}

describe('release migration history', () => {
  it('is a contiguous, unique and immutable ordered history', () => {
    const versions = MIGRATIONS.map((migration) => migration.version);
    expect(versions).toEqual(Array.from({ length: versions.length }, (_, index) => index + 1));
    expect(new Set(MIGRATIONS.map((migration) => migration.name)).size).toBe(MIGRATIONS.length);
    for (const migration of MIGRATIONS) {
      expect(migration.sql.trim().length).toBeGreaterThan(0);
    }
  });

  it('applies every prefix cleanly and is idempotent at the head', () => {
    for (let end = 1; end <= MIGRATIONS.length; end += 1) {
      const db = openDatabase(':memory:');
      try {
        const result = runMigrations(db, MIGRATIONS.slice(0, end));
        expect(result.applied, `prefix through ${end}`).toEqual(
          MIGRATIONS.slice(0, end).map((migration) => migration.version),
        );
        integrity(db);
      } finally {
        db.close();
      }
    }

    const db = openDatabase(':memory:');
    try {
      const first = runMigrations(db);
      expect(first.applied).toHaveLength(MIGRATIONS.length);
      const second = runMigrations(db);
      expect(second.applied).toEqual([]);
      expect(second.skipped).toHaveLength(MIGRATIONS.length);
      const row = db.prepare('SELECT COUNT(*) AS count FROM schema_migrations').get() as {
        count: number;
      };
      expect(row.count).toBe(MIGRATIONS.length);
      integrity(db);
    } finally {
      db.close();
    }
  });

  it('preserves older rows while applying later migrations', () => {
    const split = MIGRATIONS.findIndex((migration) => migration.version === 30) + 1;
    expect(split).toBeGreaterThan(0);
    const db = openDatabase(':memory:');
    try {
      runMigrations(db, MIGRATIONS.slice(0, split));
      const insertedAt = '2026-12-08T12:00:00.000Z';
      db.prepare(
        `INSERT INTO conversations (id, owner_id, title, title_source, created_at, updated_at)
         VALUES (?, ?, ?, 'user', ?, ?)`,
      ).run('release-probe', 'owner-release', 'Release probe', insertedAt, insertedAt);
      const rest = runMigrations(db, MIGRATIONS.slice(split));
      expect(rest.applied).toEqual(MIGRATIONS.slice(split).map((migration) => migration.version));
      const row = db
        .prepare('SELECT title FROM conversations WHERE id = ?')
        .get('release-probe') as { title: string };
      expect(row.title).toBe('Release probe');
      integrity(db);
    } finally {
      db.close();
    }
  });
});
