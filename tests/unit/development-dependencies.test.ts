import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { inspectDependencies } from '@/lib/modules/development/policies/dependencies';

describe('dependency inspection', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'ae-dependencies-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('reports a missing manifest without inventing a package manager', async () => {
    const report = await inspectDependencies(root);
    expect(report.packageManager).toBe('unknown');
    expect(report.manifestPresent).toBe(false);
    expect(report.installation).toBe('approval_required_not_implemented');
  });

  it('reads scripts, dependencies and lockfiles without installing', async () => {
    await writeFile(
      path.join(root, 'package.json'),
      JSON.stringify({
        name: 'demo',
        dependencies: { left: '1.0.0' },
        devDependencies: { right: '2.0.0' },
        scripts: { test: 'node --test', prepare: 'echo prepared' },
      }),
    );
    await writeFile(path.join(root, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n');
    const report = await inspectDependencies(root);
    expect(report.packageManager).toBe('pnpm');
    expect(report.packageName).toBe('demo');
    expect(report.declaredDependencies).toEqual({ left: '1.0.0' });
    expect(report.devDependencies).toEqual({ right: '2.0.0' });
    expect(report.lifecycleScripts).toEqual(['prepare']);
    expect(report.lockfiles).toEqual(['pnpm-lock.yaml']);
    expect(report.installation).toBe('approval_required_not_implemented');
  });

  it('rejects a symlinked manifest instead of reading outside the workspace', async () => {
    const outside = path.join(root, 'outside.json');
    await writeFile(outside, JSON.stringify({ name: 'outside' }));
    await symlink(outside, path.join(root, 'package.json'));
    await expect(inspectDependencies(root)).rejects.toThrow(/not a regular file/i);
  });

  it('surfaces malformed manifests rather than silently ignoring them', async () => {
    await writeFile(path.join(root, 'package.json'), '{not-json');
    await expect(inspectDependencies(root)).rejects.toThrow();
  });
});
