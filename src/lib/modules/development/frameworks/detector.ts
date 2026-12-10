import { lstat, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

import type { DetectedFramework, ProjectConflict, ProjectInspection } from './types';
import { frameworkById, supportedFrameworks } from './registry';

const MAX_PACKAGE_FILE_BYTES = 256 * 1024;
const MAX_ENV_FILE_BYTES = 64 * 1024;
const PACKAGE_MANIFEST = 'package.json';
const LOCKFILES = ['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock'];

interface Manifest {
  path: string;
  relativePath: string;
  json: Record<string, unknown>;
}

async function isFile(target: string): Promise<boolean> {
  try {
    const info = await lstat(target);
    return info.isFile() && !info.isSymbolicLink();
  } catch {
    return false;
  }
}

async function isDirectory(target: string): Promise<boolean> {
  try {
    const info = await lstat(target);
    return info.isDirectory() && !info.isSymbolicLink();
  } catch {
    return false;
  }
}

async function readSmallText(target: string, limit: number): Promise<string | null> {
  try {
    const info = await lstat(target);
    if (!info.isFile() || info.isSymbolicLink() || info.size > limit) return null;
    return await readFile(target, 'utf8');
  } catch {
    return null;
  }
}

async function manifestsAt(root: string, relativeDirectory = ''): Promise<Manifest[]> {
  const directory = path.join(root, relativeDirectory);
  const manifestPath = path.join(directory, PACKAGE_MANIFEST);
  const manifests: Manifest[] = [];
  if (await isFile(manifestPath)) {
    const text = await readSmallText(manifestPath, MAX_PACKAGE_FILE_BYTES);
    if (text !== null) {
      try {
        const json = JSON.parse(text) as Record<string, unknown>;
        if (json && typeof json === 'object') {
          manifests.push({
            path: manifestPath,
            relativePath: path.posix.join(relativeDirectory || '.', PACKAGE_MANIFEST),
            json,
          });
        }
      } catch {
        // Malformed manifests are reported by the caller as a conflict.
      }
    }
  }
  if (relativeDirectory) return manifests;
  let entries: string[] = [];
  try {
    entries = (await readdir(directory)).sort();
  } catch {
    return manifests;
  }
  for (const entry of entries) {
    if (entry.startsWith('.') || entry === 'node_modules' || entry === 'dist' || entry === 'out') {
      continue;
    }
    const child = path.join(directory, entry);
    if (await isDirectory(child)) manifests.push(...(await manifestsAt(root, entry)));
  }
  return manifests;
}

function dependencyMap(json: Record<string, unknown>, key: string): Record<string, string> {
  const value = json[key];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
      .map(([name, version]) => [name, version]),
  );
}

function versionFrom(dependencies: Record<string, string>, name: string): string | null {
  const raw = dependencies[name];
  if (!raw) return null;
  const cleaned = raw.replace(/^[~^]/, '').split(/\s+/)[0];
  return cleaned || null;
}

function majorOf(version: string | null): number | null {
  if (!version) return null;
  const match = /^(\d+)/.exec(version);
  return match ? Number(match[1]) : null;
}

function frameworkVersionAccepted(frameworkId: string, version: string | null): boolean {
  const major = majorOf(version);
  if (major === null) return false;
  switch (frameworkId) {
    case 'react-vite':
      return major === 19;
    case 'vue-vite':
      return major === 3;
    case 'svelte-vite':
      return major === 5;
    case 'next-static':
    case 'next-server':
      return major === 16;
    case 'express-ts':
      return major === 5;
    default:
      return false;
  }
}

async function envKeys(root: string): Promise<string[]> {
  const keys = new Set<string>();
  for (const name of ['.env', '.env.example', '.env.local', '.env.development']) {
    const text = await readSmallText(path.join(root, name), MAX_ENV_FILE_BYTES);
    if (!text) continue;
    for (const line of text.split(/\r?\n/)) {
      const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
      const key = match?.[1];
      if (key) keys.add(key);
    }
  }
  return [...keys].sort();
}

async function existingDirectories(root: string, candidates: string[]): Promise<string[]> {
  const result: string[] = [];
  for (const candidate of candidates) {
    if (await isDirectory(path.join(root, candidate))) result.push(candidate);
  }
  return result;
}

async function existingFiles(root: string, candidates: string[]): Promise<string[]> {
  const result: string[] = [];
  for (const candidate of candidates) {
    if (await isFile(path.join(root, candidate))) result.push(candidate);
  }
  return result;
}

function detectedVersion(
  frameworkId: string,
  dependencies: Record<string, string>,
  devDependencies: Record<string, string>,
): string | null {
  const all = { ...devDependencies, ...dependencies };
  switch (frameworkId) {
    case 'react-vite':
      return versionFrom(all, 'react');
    case 'vue-vite':
      return versionFrom(all, 'vue');
    case 'svelte-vite':
      return versionFrom(all, 'svelte');
    case 'next-static':
    case 'next-server':
      return versionFrom(all, 'next');
    case 'express-ts':
      return versionFrom(all, 'express');
    default:
      return null;
  }
}

export async function inspectProject(
  workspaceId: string,
  root: string,
  now = new Date(),
): Promise<ProjectInspection> {
  const manifests = await manifestsAt(root);
  const conflicts: ProjectConflict[] = [];
  const notes: string[] = [];
  let malformedManifest = false;
  if (manifests.length === 0) {
    const manifestPath = path.join(root, PACKAGE_MANIFEST);
    if (await isFile(manifestPath)) {
      malformedManifest = true;
      conflicts.push({
        kind: 'framework',
        message: 'The package.json could not be parsed, so no framework can be selected.',
        evidence: ['package.json'],
      });
    }
  }

  const rootManifest =
    manifests.find((manifest) => manifest.relativePath === 'package.json') ?? manifests[0] ?? null;
  const dependencies = dependencyMap(rootManifest?.json ?? {}, 'dependencies');
  const devDependencies = dependencyMap(rootManifest?.json ?? {}, 'devDependencies');
  const scripts = Object.fromEntries(
    Object.entries((rootManifest?.json.scripts ?? {}) as Record<string, unknown>).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
  const allDependencies = { ...devDependencies, ...dependencies };

  const lockfiles: string[] = [];
  for (const lockfile of LOCKFILES) {
    if (await isFile(path.join(root, lockfile))) lockfiles.push(lockfile);
  }
  if (manifests.length > 1 && lockfiles.length === 0) {
    conflicts.push({
      kind: 'monorepo',
      message: 'Multiple package manifests were found without a lockfile at the workspace root.',
      evidence: manifests.map((manifest) => manifest.relativePath),
    });
  }
  if (manifests.length > 1) {
    notes.push(
      'Multiple package manifests were found. Only the root manifest is used for framework selection.',
    );
  }

  const nextConfigText =
    (await readSmallText(path.join(root, 'next.config.ts'), 256 * 1024)) ??
    (await readSmallText(path.join(root, 'next.config.js'), 256 * 1024)) ??
    (await readSmallText(path.join(root, 'next.config.mjs'), 256 * 1024)) ??
    '';
  const staticNext = /output\s*:\s*['"]export['"]/.test(nextConfigText);

  const detected: DetectedFramework[] = supportedFrameworks()
    .map((framework): DetectedFramework | null => {
      const version = detectedVersion(framework.id, dependencies, devDependencies);
      const hasDependencies = framework.detection.dependencies.every((name) =>
        Object.prototype.hasOwnProperty.call(allDependencies, name),
      );
      const hasScripts = (framework.detection.scripts ?? []).every(
        (script) => typeof scripts[script] === 'string',
      );
      const reasons: string[] = [];
      if (hasDependencies)
        reasons.push(`dependencies: ${framework.detection.dependencies.join(', ')}`);
      if (hasScripts) reasons.push(`scripts: ${framework.detection.scripts?.join(', ')}`);
      if (framework.id === 'next-static' && !staticNext) {
        reasons.push('next.config must set output: "export"');
      }
      if (!hasDependencies || !hasScripts) return null;
      if (framework.id === 'next-static' && !staticNext) return null;
      if (!frameworkVersionAccepted(framework.id, version)) {
        conflicts.push({
          kind: 'version',
          message: `${framework.displayName} version ${version ?? 'unknown'} is outside the supported range ${framework.versions.range}.`,
          evidence: [
            `${framework.detection.dependencies[0] ?? 'dependency'}=${version ?? 'unknown'}`,
          ],
        });
        return null;
      }
      return {
        id: framework.id,
        displayName: framework.displayName,
        category: framework.category,
        status: framework.status,
        version,
        supportedRange: framework.versions.range,
        confidence: 'exact' as const,
        reasons,
        limitations: framework.limitations,
      };
    })
    .filter((entry): entry is DetectedFramework => entry !== null);

  if (allDependencies.next && !staticNext) {
    const unsupported = frameworkById('next-server');
    if (unsupported) {
      detected.push({
        id: unsupported.id,
        displayName: unsupported.displayName,
        category: unsupported.category,
        status: unsupported.status,
        version: versionFrom(allDependencies, 'next'),
        supportedRange: unsupported.versions.range,
        confidence: 'exact',
        reasons: ['next dependency present without output: "export"'],
        limitations: unsupported.limitations,
      });
    }
  }

  if (detected.length > 1) {
    const supported = detected.filter((entry) => entry.status === 'supported');
    if (supported.length > 1) {
      conflicts.push({
        kind: 'framework',
        message: 'More than one supported framework was detected at the workspace root.',
        evidence: supported.map((entry) => entry.id),
      });
    }
  }

  const only = detected.length === 1 ? detected[0] : null;
  const selected = only && only.status === 'supported' ? only : null;
  const ambiguous = detected.length > 1 || (manifests.length > 1 && !rootManifest);

  const sourceDirectories = await existingDirectories(root, [
    'src',
    'app',
    'pages',
    'server',
    'client',
  ]);
  const entryPoints = await existingFiles(root, [
    'src/main.tsx',
    'src/main.ts',
    'src/App.tsx',
    'app/page.tsx',
    'pages/index.tsx',
    'src/server.ts',
    'src/server.mjs',
    'server/index.ts',
  ]);
  const buildConfiguration = await existingFiles(root, [
    'vite.config.ts',
    'vite.config.js',
    'next.config.ts',
    'next.config.js',
    'tsconfig.json',
    'package-lock.json',
  ]);
  const buildOutputs = await existingDirectories(root, ['dist', 'build', 'out', '.next']);
  const hasTests = Object.keys(scripts).some(
    (script) => script === 'test' || script === 'test:unit',
  );
  const databaseDependencies = Object.keys(allDependencies).filter((name) =>
    /^(pg|postgres|mysql2?|mongodb|mongoose|better-sqlite3|sqlite3|prisma|drizzle-orm)$/.test(name),
  );

  if (!selected && detected.length === 0 && !malformedManifest) {
    notes.push(
      'No supported framework was detected. Create a supported project template or add an explicit manifest.',
    );
  }

  return {
    workspaceId,
    root,
    inspectedAt: now.toISOString(),
    packageManager:
      manifests.length > 0 && lockfiles.includes('pnpm-lock.yaml') ? 'unknown' : 'npm',
    manifestPath: rootManifest?.relativePath ?? null,
    packageName: typeof rootManifest?.json.name === 'string' ? rootManifest.json.name : null,
    scripts,
    dependencies,
    devDependencies,
    sourceDirectories,
    entryPoints,
    buildConfiguration,
    typescript: Object.prototype.hasOwnProperty.call(allDependencies, 'typescript'),
    lockfiles,
    envKeys: await envKeys(root),
    databaseDependencies,
    hasTests,
    buildOutputs,
    detected,
    selected,
    conflicts,
    ambiguous,
    notes,
  };
}

export function publicInspection(inspection: ProjectInspection): ProjectInspection {
  return { ...inspection, root: '' };
}
