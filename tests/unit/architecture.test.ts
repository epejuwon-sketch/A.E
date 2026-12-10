// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { APP_VERSION } from '@/lib/version';

const ROOT = path.resolve(import.meta.dirname, '../..');
const SRC = path.join(ROOT, 'src');

function walk(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const full = path.join(directory, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const sourceFiles = walk(SRC).filter((file) => /\.(ts|tsx)$/.test(file));
const sourceText = sourceFiles
  .map((file) => `\n/* ${path.relative(ROOT, file)} */\n${readFileSync(file, 'utf8')}`)
  .join('\n');

// node:sqlite is the built-in driver A E uses for its own data; this guard rejects third-party
// drivers and anything that could reach CARAVAN's database.
const DATABASE_MODULES =
  /from\s+['"](pg|postgres|prisma|@prisma\/client|drizzle-orm|mysql2?|mongodb|mongoose|better-sqlite3|sqlite3|knex)['"]/;

describe('architecture guardrails', () => {
  it('imports no third-party database driver', () => {
    const offenders = sourceFiles.filter((file) =>
      DATABASE_MODULES.test(readFileSync(file, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });

  it('keeps CARAVAN behind its HTTP client only', () => {
    const caravanFiles = walk(path.join(SRC, 'lib/modules/caravan'));
    for (const file of caravanFiles) {
      const text = readFileSync(file, 'utf8');
      expect(text).not.toMatch(DATABASE_MODULES);
      expect(text).not.toMatch(/CARAVAN_API_TOKEN[^;]*console/);
    }
  });

  it('carries no legacy project identity', () => {
    const legacy = /\b(ULTRON|JARVIS|OAK)\b|\bE\.V\./i;
    const offenders = sourceFiles.filter((file) => legacy.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('keeps the reported version aligned with package.json', () => {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(APP_VERSION).toBe(pkg.version);
  });

  it('never places secrets behind the NEXT_PUBLIC_ prefix', () => {
    expect(sourceText).not.toMatch(/NEXT_PUBLIC_[A-Z0-9_]*(KEY|SECRET|TOKEN|PASSWORD)/);
  });

  it('keeps the five navigation destinations intact', async () => {
    const { navItems } = await import('@/components/shell/nav-items');
    expect(navItems.map((item) => item.href)).toEqual([
      '/chat',
      '/integrations',
      '/history',
      '/settings',
      '/caravan',
    ]);
  });
});
