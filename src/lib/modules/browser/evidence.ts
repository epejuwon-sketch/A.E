import { createHash } from 'node:crypto';
import { mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';

import { getServerEnv } from '@/lib/platform/env';
import { NotFoundError, ValidationError } from '@/lib/platform/errors';

import { resolveEvidencePath, safeEvidenceRelativePath } from './policies';
import type { BrowserEvidenceReference } from './types';

function ownerDirectory(ownerId: string): string {
  return createHash('sha256').update(ownerId).digest('hex').slice(0, 24);
}

export interface BrowserEvidenceStore {
  root: string;
  sessionDirectory(ownerId: string, sessionId: string): string;
  prepareSession(ownerId: string, sessionId: string): Promise<string>;
  read(
    ownerId: string,
    relativePath: string,
  ): Promise<{ buffer: Buffer; contentType: string; reference: BrowserEvidenceReference }>;
  removeSession(ownerId: string, sessionId: string): Promise<void>;
}

export function createBrowserEvidenceStore(): BrowserEvidenceStore {
  const root = path.resolve(getServerEnv().A_E_BROWSER_ROOT);
  return {
    root,
    sessionDirectory(ownerId, sessionId) {
      return path.join(root, ownerDirectory(ownerId), sessionId.replace(/[^a-zA-Z0-9_-]/g, ''));
    },
    async prepareSession(ownerId, sessionId) {
      const directory = this.sessionDirectory(ownerId, sessionId);
      await mkdir(directory, { recursive: true, mode: 0o700 });
      return directory;
    },
    async read(ownerId, relativePath) {
      const safe = safeEvidenceRelativePath(relativePath);
      const absolute = resolveEvidencePath(
        this.sessionDirectory(ownerId, safe.split('/')[0] ?? ''),
        safe.split('/').slice(1).join('/'),
      );
      let buffer: Buffer;
      try {
        buffer = await readFile(absolute);
      } catch {
        throw new NotFoundError('The browser evidence file does not exist.');
      }
      const extension = path.extname(absolute).toLowerCase();
      if (extension !== '.png') {
        throw new ValidationError('Only browser screenshots are served by this endpoint.');
      }
      return {
        buffer,
        contentType: 'image/png',
        reference: {
          id: safe,
          kind: 'screenshot',
          path: safe,
          hash: createHash('sha256').update(buffer).digest('hex'),
          createdAt: new Date().toISOString(),
        },
      };
    },
    async removeSession(ownerId, sessionId) {
      await rm(this.sessionDirectory(ownerId, sessionId), { recursive: true, force: true });
    },
  };
}

let store: BrowserEvidenceStore | null = null;

export function getBrowserEvidenceStore(): BrowserEvidenceStore {
  store ??= createBrowserEvidenceStore();
  return store;
}
