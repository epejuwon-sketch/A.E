import { lstat, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';

import { ValidationError } from '@/lib/platform/errors';

export const PREVIEW_OUTPUT_CANDIDATES = ['', 'dist', 'build', 'out', 'public'] as const;
export type PreviewOutputDir = (typeof PREVIEW_OUTPUT_CANDIDATES)[number];

const ALLOWED_OUTPUTS = new Set<string>(PREVIEW_OUTPUT_CANDIDATES);
const MAX_OUTPUT_FILES = 5_000;
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;
const STATIC_EXTENSIONS = new Set([
  '.html',
  '.htm',
  '.css',
  '.js',
  '.mjs',
  '.cjs',
  '.map',
  '.json',
  '.txt',
  '.xml',
  '.svg',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.mp4',
  '.webm',
  '.wasm',
]);

export function normalizeOutputDir(value: string | null | undefined): PreviewOutputDir {
  const candidate = (value ?? '').trim().replace(/^\/+|\/+$/g, '');
  if (!ALLOWED_OUTPUTS.has(candidate)) {
    throw new ValidationError(
      'The preview output directory is not one of the supported static output locations.',
    );
  }
  return candidate as PreviewOutputDir;
}

export function isStaticAssetPath(relativePath: string): boolean {
  const normalised = relativePath.replaceAll('\\', '/');
  if (normalised.split('/').some((part) => part.startsWith('.') || part === '')) return false;
  if (
    /(^|\/)(package(?:-lock)?\.json|tsconfig\.json|next\.config\.[a-z]+|Dockerfile)$/i.test(
      normalised,
    )
  ) {
    return false;
  }
  return STATIC_EXTENSIONS.has(path.extname(normalised).toLowerCase());
}

export interface OutputInspection {
  outputDir: PreviewOutputDir;
  indexPath: string;
  files: number;
  bytes: number;
}

export async function inspectOutputDirectory(
  workspaceRoot: string,
  outputDir: PreviewOutputDir,
): Promise<OutputInspection> {
  const root = await realpath(workspaceRoot);
  const target = outputDir === '' ? root : path.join(root, outputDir);
  let canonical: string;
  try {
    canonical = await realpath(target);
  } catch {
    throw new ValidationError(`The preview output directory “${outputDir || '.'}” does not exist.`);
  }
  const relative = path.relative(root, canonical);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new ValidationError('The preview output directory escapes the workspace.');
  }
  const index = path.join(canonical, 'index.html');
  let indexInfo;
  try {
    indexInfo = await lstat(index);
  } catch {
    throw new ValidationError('The preview output does not contain an index.html file.');
  }
  if (!indexInfo.isFile() || indexInfo.isSymbolicLink()) {
    throw new ValidationError('The preview index.html must be a regular file.');
  }

  let files = 0;
  let bytes = 0;
  async function walk(directory: string, depth: number): Promise<void> {
    if (depth > 32) throw new ValidationError('The preview output is too deep.');
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      const info = await lstat(absolute);
      if (info.isSymbolicLink()) {
        throw new ValidationError('Symbolic links are not allowed in preview output.');
      }
      if (info.isDirectory()) {
        await walk(absolute, depth + 1);
        continue;
      }
      if (!info.isFile()) throw new ValidationError('Unsupported file type in preview output.');
      files += 1;
      bytes += info.size;
      if (files > MAX_OUTPUT_FILES)
        throw new ValidationError('The preview output has too many files.');
      if (bytes > MAX_OUTPUT_BYTES) throw new ValidationError('The preview output is too large.');
    }
  }
  await walk(canonical, 0);
  return {
    outputDir,
    indexPath: path.relative(root, index).replaceAll(path.sep, '/'),
    files,
    bytes,
  };
}

export function detectOutputFromFiles(files: Array<{ path: string; kind: string }>): {
  outputDir: PreviewOutputDir | null;
  hasPackageJson: boolean;
  hasBuildScript: boolean;
  hasStartScript: boolean;
} {
  const paths = new Set(files.filter((file) => file.kind === 'file').map((file) => file.path));
  const hasPackageJson = paths.has('package.json');
  const outputDir =
    PREVIEW_OUTPUT_CANDIDATES.find((candidate) =>
      paths.has(candidate === '' ? 'index.html' : `${candidate}/index.html`),
    ) ?? null;
  return { outputDir, hasPackageJson, hasBuildScript: false, hasStartScript: false };
}

export function packageScripts(manifest: unknown): Record<string, string> {
  if (!manifest || typeof manifest !== 'object') return {};
  const scripts = (manifest as { scripts?: unknown }).scripts;
  if (!scripts || typeof scripts !== 'object') return {};
  return Object.fromEntries(
    Object.entries(scripts).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
}
