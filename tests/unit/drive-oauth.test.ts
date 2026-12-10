/* eslint-disable @typescript-eslint/require-await -- test doubles are deliberately synchronous. */
// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import { createSqliteDocumentRepository, type DocumentRepository } from '@/lib/modules/documents';
import {
  createDriveConnectionRepository,
  createDriveService,
  decryptSecret,
  DRIVE_SCOPE,
  encryptSecret,
  type DriveClient,
  type DriveConfiguration,
  type DriveFileMetadata,
  type DriveService,
  type DriveTokenSet,
} from '@/lib/modules/google-drive';

const OWNER = 'owner';
const KEY = 'test-token-encryption-key-with-enough-length';
const CONFIG: DriveConfiguration = {
  configured: true,
  missing: [],
  clientId: 'client-id',
  clientSecret: 'client-secret',
  redirectUri: 'https://example.test/api/integrations/google-drive/callback',
  scopes: [DRIVE_SCOPE],
};
const FILE: DriveFileMetadata = {
  id: 'drive-file-1',
  name: 'Plan.txt',
  mimeType: 'text/plain',
  modifiedTime: '2026-01-01T00:00:00.000Z',
  size: 42,
  md5Checksum: 'checksum',
  trashed: false,
};

let db: DatabaseSync;
let documents: DocumentRepository;
let client: DriveClient & { revoked: string[]; listed: number; refreshed: string[] };
let service: DriveService;

beforeEach(() => {
  db = openDatabase(':memory:');
  runMigrations(db);
  documents = createSqliteDocumentRepository({ db });
  client = {
    revoked: [],
    listed: 0,
    refreshed: [],
    authorizationUrl: (state) =>
      `https://accounts.example.test/auth?state=${encodeURIComponent(state)}`,
    exchangeCode: async (): Promise<DriveTokenSet> => ({
      accessToken: 'access-token-secret',
      refreshToken: 'refresh-token-secret',
      expiresAt: '2027-01-01T00:00:00.000Z',
      scope: DRIVE_SCOPE,
      tokenType: 'Bearer',
    }),
    refresh: async (refreshToken): Promise<DriveTokenSet> => {
      client.refreshed.push(refreshToken);
      return {
        accessToken: 'refreshed-access-token',
        refreshToken,
        expiresAt: '2027-01-01T00:00:00.000Z',
        scope: DRIVE_SCOPE,
        tokenType: 'Bearer',
      };
    },
    revoke: async (token): Promise<void> => {
      client.revoked.push(token);
    },
    listFiles: async (): Promise<DriveFileMetadata[]> => {
      client.listed += 1;
      return [FILE];
    },
    downloadFile: async () => ({
      bytes: new TextEncoder().encode('The quarterly plan includes a rollback review.'),
      mimeType: 'text/plain',
    }),
  };
  service = createDriveService({
    config: CONFIG,
    client,
    documents,
    repository: createDriveConnectionRepository({ db }),
    encryptionKey: KEY,
  });
});

afterEach(() => {
  db.close();
});

describe('Google Drive OAuth foundation', () => {
  it('detects tampered ciphertext and wrong keys', () => {
    const encrypted = encryptSecret('{"accessToken":"secret"}', KEY);
    const tampered = `${encrypted.slice(0, -1)}${encrypted.endsWith('A') ? 'B' : 'A'}`;
    expect(() => decryptSecret(tampered, KEY)).toThrow();
    expect(() => decryptSecret(encrypted, 'a-different-key-with-enough-length-here')).toThrow();
    expect(decryptSecret(encrypted, KEY)).toContain('secret');
  });

  it('reports an honest unconfigured state', async () => {
    const unconfigured = createDriveService({
      config: { ...CONFIG, configured: false, missing: ['GOOGLE_OAUTH_CLIENT_ID'] },
      repository: createDriveConnectionRepository({ db }),
      documents,
      encryptionKey: null,
    });
    await expect(unconfigured.status(OWNER)).resolves.toMatchObject({
      state: 'unconfigured',
      connected: false,
      verified: false,
    });
  });

  it('reports configured before the owner connects', async () => {
    await expect(service.status(OWNER)).resolves.toMatchObject({
      state: 'configured',
      connected: false,
      verified: false,
    });
  });

  it('creates a least-privilege authorization URL with single-use state', async () => {
    const url = await service.authorizationUrl(OWNER);
    expect(url).toContain('https://accounts.example.test/auth?state=');
    const state = new URL(url).searchParams.get('state');
    expect(state).toBeTruthy();
    const repository = createDriveConnectionRepository({ db });
    expect(await repository.consumeState(OWNER, 'google-drive', state!)).toBe(true);
    expect(await repository.consumeState(OWNER, 'google-drive', state!)).toBe(false);
  });

  it('stores tokens encrypted and never reports them', async () => {
    const state = await createDriveConnectionRepository({ db }).createState(OWNER, 'google-drive');
    const status = await service.completeConnection(OWNER, 'code', state);
    expect(status).toMatchObject({
      state: 'connected_unverified',
      connected: true,
      verified: false,
    });
    const row = db
      .prepare('SELECT token_ciphertext FROM drive_connections WHERE owner_id = ?')
      .get(OWNER) as { token_ciphertext: string };
    expect(row.token_ciphertext).not.toContain('access-token-secret');
    expect(row.token_ciphertext).not.toContain('refresh-token-secret');
    expect(JSON.stringify(status)).not.toContain('access-token-secret');
    const decrypted = JSON.parse(decryptSecret(row.token_ciphertext, KEY)) as DriveTokenSet;
    expect(decrypted.accessToken).toBe('access-token-secret');
  });

  it('verifies a connection with a real metadata request', async () => {
    const state = await createDriveConnectionRepository({ db }).createState(OWNER, 'google-drive');
    await service.completeConnection(OWNER, 'code', state);
    const status = await service.verify(OWNER);
    expect(client.listed).toBe(1);
    expect(status).toMatchObject({ state: 'connected', connected: true, verified: true });
  });

  it('refreshes an expired access token without exposing it', async () => {
    const repository = createDriveConnectionRepository({ db });
    await repository.saveConnection(OWNER, {
      accountLabel: null,
      scopes: DRIVE_SCOPE,
      tokenCiphertext: encryptSecret(
        JSON.stringify({
          accessToken: 'expired-token',
          refreshToken: 'refresh-token',
          expiresAt: '2020-01-01T00:00:00.000Z',
          scope: DRIVE_SCOPE,
          tokenType: 'Bearer',
        }),
        KEY,
      ),
      tokenExpiresAt: '2020-01-01T00:00:00.000Z',
    });
    const status = await service.verify(OWNER);
    expect(client.refreshed).toEqual(['refresh-token']);
    expect(status.verified).toBe(true);
    const row = db
      .prepare('SELECT token_ciphertext FROM drive_connections WHERE owner_id = ?')
      .get(OWNER) as { token_ciphertext: string };
    expect(row.token_ciphertext).not.toContain('refreshed-access-token');
  });

  it('disconnects locally and attempts remote revocation', async () => {
    const state = await createDriveConnectionRepository({ db }).createState(OWNER, 'google-drive');
    await service.completeConnection(OWNER, 'code', state);
    const result = await service.disconnect(OWNER);
    expect(result.revokedRemotely).toBe(true);
    expect(client.revoked).toEqual(['access-token-secret']);
    expect(result.status.state).toBe('revoked');
    const row = db
      .prepare('SELECT token_ciphertext FROM drive_connections WHERE owner_id = ?')
      .get(OWNER) as { token_ciphertext: string };
    expect(row.token_ciphertext).toBe('');
  });

  it('removes Drive-indexed documents when the owner disconnects', async () => {
    const state = await createDriveConnectionRepository({ db }).createState(OWNER, 'google-drive');
    await service.completeConnection(OWNER, 'code', state);
    await service.verify(OWNER);
    await service.indexFile(OWNER, FILE.id);
    expect(await documents.search(OWNER, 'rollback review')).not.toHaveLength(0);

    const result = await service.disconnect(OWNER);
    expect(result.removedDocuments).toBe(1);
    expect(await documents.search(OWNER, 'rollback review')).toEqual([]);
    expect((await documents.list(OWNER)).items).toEqual([]);
  });

  it('indexes an owner-selected UTF-8 Drive file only after verification', async () => {
    const state = await createDriveConnectionRepository({ db }).createState(OWNER, 'google-drive');
    await service.completeConnection(OWNER, 'code', state);
    await expect(service.indexFile(OWNER, FILE.id)).rejects.toMatchObject({
      code: 'drive_not_verified',
    });
    await service.verify(OWNER);
    const result = await service.indexFile(OWNER, FILE.id);
    expect(result.status).toBe('indexed');
    const hits = await documents.search(OWNER, 'rollback review');
    expect(hits[0]?.document).toMatchObject({ sourceType: 'drive', sourceId: FILE.id });
  });

  it('syncs Drive metadata without claiming content indexing', async () => {
    const state = await createDriveConnectionRepository({ db }).createState(OWNER, 'google-drive');
    await service.completeConnection(OWNER, 'code', state);
    const result = await service.syncMetadata(OWNER, 10);
    expect(result).toEqual({ indexed: 1, files: 1 });
    const list = await documents.list(OWNER);
    expect(list.items[0]).toMatchObject({
      sourceType: 'drive',
      sourceId: FILE.id,
      name: FILE.name,
      indexingStatus: 'pending',
    });
  });
});
