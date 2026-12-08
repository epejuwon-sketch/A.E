import { getDocumentRepository, type DocumentRepository } from '@/lib/modules/documents';

import { createDriveClient, DriveError } from './client';
import { getDriveConfiguration, getTokenEncryptionKey } from './config';
import { decryptSecret, encryptSecret } from './crypto';
import {
  createDriveConnectionRepository,
  getDriveConnectionRepository,
  type DriveConnectionRepository,
} from './repository';
import type { DriveClient, DriveConfiguration, DriveStatus, DriveTokenSet } from './types';

function tokenSetFromCiphertext(ciphertext: string, key: string): DriveTokenSet {
  const parsed: unknown = JSON.parse(decryptSecret(ciphertext, key));
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    typeof (parsed as { accessToken?: unknown }).accessToken !== 'string'
  ) {
    throw new DriveError('invalid_token_store', 'Stored Drive credentials are invalid.');
  }
  return parsed as DriveTokenSet;
}

function statusFor(
  config: DriveConfiguration,
  connection: Awaited<ReturnType<DriveConnectionRepository['getConnection']>>,
  indexedDocuments: number,
): DriveStatus {
  const base = {
    configured: config.configured,
    scopes: config.scopes,
    missing: config.missing,
    indexedDocuments,
    accountLabel: connection?.accountLabel ?? null,
    connectedAt: connection?.connectedAt ?? null,
    lastVerifiedAt: connection?.lastVerifiedAt ?? null,
  };
  if (!config.configured) {
    return {
      ...base,
      state: 'unconfigured',
      connected: false,
      verified: false,
      detail: `Google Drive OAuth is not configured. Missing: ${config.missing.join(', ')}.`,
    };
  }
  if (!connection) {
    return {
      ...base,
      state: 'configured',
      connected: false,
      verified: false,
      detail: 'OAuth is configured. The owner has not connected Google Drive yet.',
    };
  }
  if (connection.revokedAt) {
    return {
      ...base,
      state: 'revoked',
      connected: false,
      verified: false,
      detail: 'Google Drive access was revoked. Reconnect to authorise A E again.',
    };
  }
  if (connection.tokenExpiresAt && connection.tokenExpiresAt <= new Date().toISOString()) {
    return {
      ...base,
      state: 'expired',
      connected: false,
      verified: false,
      detail: 'The stored Google Drive token has expired and must be refreshed or reconnected.',
    };
  }
  if (connection.lastVerifiedAt) {
    return {
      ...base,
      state: 'connected',
      connected: true,
      verified: true,
      detail: 'Google Drive metadata access is verified. Only owner-authorised files are visible.',
    };
  }
  return {
    ...base,
    state: 'connected_unverified',
    connected: true,
    verified: false,
    detail: 'OAuth tokens are stored. Verify the connection before relying on Drive access.',
  };
}

export interface DriveServiceOptions {
  config?: DriveConfiguration;
  repository?: DriveConnectionRepository;
  client?: DriveClient;
  documents?: DocumentRepository;
  encryptionKey?: string | null;
}

export interface DriveService {
  status(ownerId: string): Promise<DriveStatus>;
  authorizationUrl(ownerId: string): Promise<string>;
  completeConnection(ownerId: string, code: string, state: string): Promise<DriveStatus>;
  verify(ownerId: string): Promise<DriveStatus>;
  disconnect(ownerId: string): Promise<{ status: DriveStatus; revokedRemotely: boolean }>;
  syncMetadata(ownerId: string, pageSize?: number): Promise<{ indexed: number; files: number }>;
}

export function createDriveService(options: DriveServiceOptions = {}): DriveService {
  const config = options.config ?? getDriveConfiguration();
  const repository = options.repository ?? getDriveConnectionRepository();
  const documents = options.documents ?? getDocumentRepository();
  const encryptionKey = options.encryptionKey ?? getTokenEncryptionKey();
  const client = options.client ?? createDriveClient(config);

  function requireKey(): string {
    if (!encryptionKey) {
      throw new DriveError('drive_unconfigured', 'Token encryption is not configured.', 503);
    }
    return encryptionKey;
  }

  async function indexedCount(ownerId: string): Promise<number> {
    const list = await documents.list(ownerId, 200);
    return list.items.filter((document) => document.sourceType === 'drive').length;
  }

  async function status(ownerId: string): Promise<DriveStatus> {
    const connection = await repository.getConnection(ownerId);
    return statusFor(config, connection, await indexedCount(ownerId));
  }

  async function accessToken(ownerId: string): Promise<string> {
    const connection = await repository.getConnection(ownerId);
    if (!connection || connection.revokedAt) {
      throw new DriveError('drive_not_connected', 'Google Drive is not connected.', 409);
    }
    const key = requireKey();
    const token = tokenSetFromCiphertext(connection.tokenCiphertext, key);
    const expiresSoon =
      token.expiresAt !== null && Date.parse(token.expiresAt) < Date.now() + 60_000;
    if (!expiresSoon) return token.accessToken;
    if (!token.refreshToken) {
      throw new DriveError(
        'drive_token_expired',
        'Google Drive access expired; reconnect required.',
        409,
      );
    }
    const refreshed = await client.refresh(token.refreshToken);
    await repository.saveConnection(ownerId, {
      accountLabel: connection.accountLabel,
      scopes: connection.scopes,
      tokenCiphertext: encryptSecret(JSON.stringify(refreshed), key),
      tokenExpiresAt: refreshed.expiresAt,
    });
    return refreshed.accessToken;
  }

  return {
    status,

    async authorizationUrl(ownerId) {
      if (!config.configured) {
        throw new DriveError(
          'drive_unconfigured',
          `Google Drive OAuth is not configured. Missing: ${config.missing.join(', ')}.`,
          503,
        );
      }
      const state = await repository.createState(ownerId, 'google-drive');
      return client.authorizationUrl(state);
    },

    async completeConnection(ownerId, code, state) {
      if (!config.configured) {
        throw new DriveError('drive_unconfigured', 'Google Drive OAuth is not configured.', 503);
      }
      const validState = await repository.consumeState(ownerId, 'google-drive', state);
      if (!validState) {
        throw new DriveError('invalid_oauth_state', 'The OAuth state is invalid or expired.', 400);
      }
      const tokens = await client.exchangeCode(code);
      const key = requireKey();
      await repository.saveConnection(ownerId, {
        accountLabel: null,
        scopes: tokens.scope ?? config.scopes.join(' '),
        tokenCiphertext: encryptSecret(JSON.stringify(tokens), key),
        tokenExpiresAt: tokens.expiresAt,
      });
      await repository.recordEvent(ownerId, 'drive.connection_changed', { action: 'connected' });
      return status(ownerId);
    },

    async verify(ownerId) {
      if (!config.configured) {
        throw new DriveError(
          'drive_unconfigured',
          `Google Drive OAuth is not configured. Missing: ${config.missing.join(', ')}.`,
          503,
        );
      }
      const token = await accessToken(ownerId);
      await client.listFiles(token, 1);
      await repository.markVerified(ownerId);
      await repository.recordEvent(ownerId, 'drive.connection_changed', { action: 'verified' });
      return status(ownerId);
    },

    async disconnect(ownerId) {
      const connection = await repository.getConnection(ownerId);
      let revokedRemotely = false;
      if (connection && !connection.revokedAt && encryptionKey) {
        try {
          const token = tokenSetFromCiphertext(connection.tokenCiphertext, encryptionKey);
          await client.revoke(token.accessToken);
          revokedRemotely = true;
        } catch {
          revokedRemotely = false;
        }
      }
      await repository.markRevoked(ownerId);
      await repository.recordEvent(ownerId, 'drive.connection_changed', {
        action: 'revoked',
        revokedRemotely,
      });
      return { status: await status(ownerId), revokedRemotely };
    },

    async syncMetadata(ownerId, pageSize = 20) {
      const token = await accessToken(ownerId);
      const files = await client.listFiles(token, pageSize);
      let indexed = 0;
      for (const file of files) {
        await documents.registerMetadata({
          ownerId,
          sourceType: 'drive',
          sourceId: file.id,
          name: file.name,
          mimeType: file.mimeType,
          sizeBytes: file.size,
          modifiedAt: file.modifiedTime,
          metadata: {
            md5Checksum: file.md5Checksum,
            trashed: file.trashed,
            source: 'google-drive',
          },
          provenance: `Google Drive file ${file.id}`,
        });
        indexed += 1;
      }
      await repository.recordEvent(ownerId, 'drive.metadata_synced', { files: indexed });
      return { indexed, files: files.length };
    },
  };
}

let service: DriveService | null = null;

export function getDriveService(): DriveService {
  service ??= createDriveService();
  return service;
}

export function resetDriveServiceForTests(): void {
  service = null;
}

export { createDriveConnectionRepository };
