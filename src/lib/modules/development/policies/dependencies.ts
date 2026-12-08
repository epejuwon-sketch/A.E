import { lstat, readFile } from 'node:fs/promises';
import path from 'node:path';

import { ValidationError } from '@/lib/platform/errors';

export interface DependencyReport {
  packageManager: 'npm' | 'pnpm' | 'yarn' | 'bun' | 'unknown';
  manifestPresent: boolean;
  packageName: string | null;
  declaredDependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  lifecycleScripts: string[];
  lockfiles: string[];
  installation: 'approval_required_not_implemented';
  detail: string;
}

const LOCKFILES = ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lockb'];

export async function inspectDependencies(root: string): Promise<DependencyReport> {
  const manifestPath = path.join(root, 'package.json');
  const lockfiles: string[] = [];
  for (const lockfile of LOCKFILES) {
    try {
      const info = await lstat(path.join(root, lockfile));
      if (info.isFile() && !info.isSymbolicLink()) lockfiles.push(lockfile);
    } catch {
      // A missing lockfile is a normal report state.
    }
  }

  let manifest: Record<string, unknown> | null = null;
  try {
    const info = await lstat(manifestPath);
    if (!info.isFile() || info.isSymbolicLink()) {
      throw new ValidationError('The workspace package.json is not a regular file.');
    }
    manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as Record<string, unknown>;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }

  if (!manifest) {
    return {
      packageManager: 'unknown',
      manifestPresent: false,
      packageName: null,
      declaredDependencies: {},
      devDependencies: {},
      lifecycleScripts: [],
      lockfiles,
      installation: 'approval_required_not_implemented',
      detail:
        'No package.json is present. A E will not install dependencies or infer a package manager.',
    };
  }

  const dependencies = (manifest.dependencies ?? {}) as Record<string, string>;
  const devDependencies = (manifest.devDependencies ?? {}) as Record<string, string>;
  const scripts = (manifest.scripts ?? {}) as Record<string, string>;
  const lifecycleScripts = ['preinstall', 'install', 'postinstall', 'prepare'].filter(
    (name) => typeof scripts[name] === 'string',
  );
  const packageManager = lockfiles.includes('pnpm-lock.yaml')
    ? 'pnpm'
    : lockfiles.includes('yarn.lock')
      ? 'yarn'
      : lockfiles.includes('bun.lockb')
        ? 'bun'
        : 'npm';

  return {
    packageManager,
    manifestPresent: true,
    packageName: typeof manifest.name === 'string' ? manifest.name : null,
    declaredDependencies: dependencies,
    devDependencies,
    lifecycleScripts,
    lockfiles,
    installation: 'approval_required_not_implemented',
    detail:
      'Dependency installation is not enabled. Any future install must be approval-gated and must not run lifecycle scripts by default.',
  };
}
