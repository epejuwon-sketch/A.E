import { createHash } from 'node:crypto';

import { ValidationError } from '@/lib/platform/errors';

export const TEXT_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.mdx',
  '.json',
  '.jsonc',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.css',
  '.scss',
  '.sass',
  '.less',
  '.html',
  '.htm',
  '.xml',
  '.svg',
  '.yml',
  '.yaml',
  '.toml',
  '.ini',
  '.csv',
  '.tsv',
  '.py',
  '.sh',
  '.sql',
  '.graphql',
  '.gql',
  '.env.example',
  '.gitignore',
]);

export const BINARY_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.pdf',
  '.zip',
  '.gz',
  '.tar',
  '.mp3',
  '.mp4',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.wasm',
  '.blend',
  '.glb',
  '.gltf',
]);

export function assertTextFile(path: string): void {
  const lower = path.toLowerCase();
  const extension = lower.includes('.') ? lower.slice(lower.lastIndexOf('.')) : '';
  if (BINARY_EXTENSIONS.has(extension)) {
    throw new ValidationError(
      `Binary file type “${extension}” is not supported by the workspace text adapter.`,
    );
  }
  if (!TEXT_EXTENSIONS.has(extension) && !lower.endsWith('.env.example')) {
    throw new ValidationError(
      `File type “${extension || '(none)'}” is not on the workspace text allowlist.`,
    );
  }
}

export function assertTextContent(content: string, maxBytes: number): void {
  if (typeof content !== 'string') throw new ValidationError('File content must be text.');
  if (content.includes('\0')) throw new ValidationError('File content cannot contain NUL bytes.');
  const bytes = Buffer.byteLength(content, 'utf8');
  if (bytes > maxBytes) {
    throw new ValidationError(`File content exceeds the ${maxBytes}-byte workspace limit.`);
  }
}

export function contentHash(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex');
}

export function assertExpectedHash(
  expected: string | null | undefined,
  actual: string | null,
): void {
  if (expected && expected !== actual) {
    throw new ValidationError(
      'The file changed since it was read. Refresh and retry so you do not overwrite a newer edit.',
    );
  }
}

export function normalizeLineEndings(value: string): string {
  return value.replace(/\r\n/g, '\n');
}
