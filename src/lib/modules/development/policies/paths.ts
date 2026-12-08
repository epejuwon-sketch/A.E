import { lstat, mkdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

import { ValidationError } from '@/lib/platform/errors';

const MAX_PATH_LENGTH = 512;
const MAX_SEGMENT_LENGTH = 120;
const MAX_DEPTH = 24;

const DENIED_SEGMENTS = new Set([
  '.git',
  '.ssh',
  'node_modules',
  '.npmrc',
  '.pypirc',
  '.netrc',
  'id_rsa',
  'id_ed25519',
]);

const DENIED_NAME = /^(?:\.env(?:\.(?!example$).*)?|.*\.(?:pem|key|p12|pfx|keystore))$/i;

export function normalizeWorkspacePath(
  input: string,
  options: { allowRoot?: boolean } = {},
): string {
  if (typeof input !== 'string') throw new ValidationError('A workspace path is required.');
  if (input.includes('\0') || input.includes('\\')) {
    throw new ValidationError('Workspace paths cannot contain NUL or backslash characters.');
  }
  if (input.startsWith('/') || /^[a-zA-Z]:/.test(input)) {
    throw new ValidationError('Workspace paths must be relative to the workspace root.');
  }
  if (input.length > MAX_PATH_LENGTH) throw new ValidationError('The workspace path is too long.');

  const segments = input.split('/').filter((segment) => segment !== '' && segment !== '.');
  if (segments.length === 0 && !options.allowRoot) {
    throw new ValidationError('A file or directory path is required.');
  }
  if (segments.length > MAX_DEPTH) throw new ValidationError('The workspace path is too deep.');

  for (const segment of segments) {
    if (segment === '..') throw new ValidationError('Path traversal is not allowed.');
    if (segment.length > MAX_SEGMENT_LENGTH) {
      throw new ValidationError('A workspace path segment is too long.');
    }
    if (DENIED_SEGMENTS.has(segment) || DENIED_NAME.test(segment)) {
      throw new ValidationError(`The workspace path “${segment}” is protected.`);
    }
    if (segment.trim() !== segment) {
      throw new ValidationError('Workspace path segments cannot start or end with whitespace.');
    }
  }
  return segments.join('/');
}

async function lstatOrNull(target: string) {
  try {
    return await lstat(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

/** Rejects symlinks at any existing component and confirms the resolved target stays under root. */
export async function assertNoSymlinkEscape(root: string, target: string): Promise<void> {
  const canonicalRoot = await realpath(root);
  const relative = path.relative(canonicalRoot, path.resolve(target));
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new ValidationError('The path escapes the workspace root.');
  }

  let current = canonicalRoot;
  for (const segment of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    const entry = await lstatOrNull(current);
    if (!entry) break;
    if (entry.isSymbolicLink()) {
      throw new ValidationError('Symbolic links are not allowed inside a development workspace.');
    }
    if (segment !== relative.split(path.sep).filter(Boolean).at(-1) && !entry.isDirectory()) {
      throw new ValidationError('A parent path component is not a directory.');
    }
  }

  const resolvedTarget = await lstatOrNull(target);
  if (resolvedTarget) {
    const canonicalTarget = await realpath(target);
    const after = path.relative(canonicalRoot, canonicalTarget);
    if (after.startsWith('..') || path.isAbsolute(after)) {
      throw new ValidationError('The path escapes the workspace root.');
    }
  }
}

export async function ensureWorkspaceRoot(root: string): Promise<string> {
  await mkdir(root, { recursive: true, mode: 0o700 });
  const info = await lstat(root);
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new ValidationError('The development workspace root is not a safe directory.');
  }
  return realpath(root);
}

export async function resolveWorkspacePath(
  root: string,
  relativePath: string,
  options: { allowRoot?: boolean } = {},
): Promise<{ relative: string; absolute: string }> {
  const relative = normalizeWorkspacePath(relativePath, options);
  const canonicalRoot = await ensureWorkspaceRoot(root);
  const absolute = path.resolve(canonicalRoot, relative);
  const candidate = path.relative(canonicalRoot, absolute);
  if (candidate.startsWith('..') || path.isAbsolute(candidate)) {
    throw new ValidationError('The path escapes the workspace root.');
  }
  await assertNoSymlinkEscape(canonicalRoot, absolute);
  return { relative, absolute };
}

export async function ensureParentDirectory(root: string, absolutePath: string): Promise<void> {
  const parent = path.dirname(absolutePath);
  const canonicalRoot = await realpath(root);
  const relativeParent = path.relative(canonicalRoot, parent);
  if (relativeParent.startsWith('..') || path.isAbsolute(relativeParent)) {
    throw new ValidationError('The path escapes the workspace root.');
  }
  await assertNoSymlinkEscape(canonicalRoot, parent);
  await mkdir(parent, { recursive: true, mode: 0o700 });
  const after = await realpath(parent);
  const relativeAfter = path.relative(canonicalRoot, after);
  if (relativeAfter.startsWith('..') || path.isAbsolute(relativeAfter)) {
    throw new ValidationError('The path escapes the workspace root.');
  }
}

export async function fileExists(target: string): Promise<boolean> {
  try {
    await stat(target);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}
