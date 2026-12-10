import { getDocumentRepository } from '@/lib/modules/documents';
import { decryptSecret, encryptSecret } from '@/lib/modules/google-drive/crypto';
import {
  getDriveConnectionRepository,
  type DriveConnectionRepository,
} from '@/lib/modules/google-drive/repository';
import { createEnvelope, WATERFLOW_TOPICS, waterflow } from '@/lib/modules/waterflow';
import {
  AuthorizationError,
  ConfigurationError,
  ConflictError,
  ValidationError,
} from '@/lib/platform/errors';
import { logger } from '@/lib/platform/logger';

import { googleServiceById, GOOGLE_IDENTITY_SCOPES, googleServiceCatalog } from './catalog';
import {
  getGoogleOAuthConfigView,
  loadGoogleOAuthCredentials,
  type GoogleConfigOptions,
  type GoogleOAuthCredentials,
} from './config';
import {
  createGoogleOAuthClient,
  createPkcePair,
  GoogleOAuthError,
  type GoogleOAuthClient,
} from './oauth';
import { getGoogleRepository, type GoogleRepository } from './repository';
import type {
  GoogleAccountView,
  GoogleAuthorizationStart,
  GoogleConnectionRecord,
  GoogleIntegrationStatus,
  GoogleServiceConnectionRecord,
  GoogleServiceConnectionState,
  GoogleServiceView,
  GoogleTokenSet,
} from './types';

export interface GoogleIntegrationServiceOptions extends GoogleConfigOptions {
  repository?: GoogleRepository;
  driveRepository?: DriveConnectionRepository;
  fetcher?: typeof fetch;
  now?: () => string;
}

export interface GoogleIntegrationService {
  status(ownerId: string): Promise<GoogleIntegrationStatus>;
  connect(ownerId: string, serviceId: string): Promise<GoogleAuthorizationStart>;
  complete(
    ownerId: string,
    serviceId: string,
    code: string,
    state: string,
  ): Promise<GoogleIntegrationStatus>;
  verify(ownerId: string, serviceId: string): Promise<GoogleIntegrationStatus>;
  disconnect(ownerId: string, serviceId: string): Promise<GoogleIntegrationStatus>;
  disconnectAccount(ownerId: string): Promise<GoogleIntegrationStatus>;
  accessToken(ownerId: string): Promise<string>;
  recordConfigSaved(ownerId: string): Promise<void>;
  recordConfigVerified(ownerId: string, verified: boolean): Promise<void>;
  recordPermissionDenied(ownerId: string, serviceId: string): Promise<void>;
}

function splitScopes(value: string): string[] {
  return value.split(/\s+/).filter(Boolean);
}

function missingScopes(required: readonly string[], granted: readonly string[]): string[] {
  const set = new Set(granted);
  return required.filter((scope) => !set.has(scope));
}

function tokenFromCiphertext(ciphertext: string, key: string): GoogleTokenSet {
  const parsed: unknown = JSON.parse(decryptSecret(ciphertext, key));
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    typeof (parsed as { accessToken?: unknown }).accessToken !== 'string'
  ) {
    throw new GoogleOAuthError('invalid_token_store', 'Stored Google credentials are invalid.');
  }
  return parsed as GoogleTokenSet;
}

function accountView(connection: GoogleConnectionRecord | null, now: string): GoogleAccountView {
  if (!connection) {
    return {
      connected: false,
      email: null,
      name: null,
      picture: null,
      scopes: [],
      connectedAt: null,
      lastVerifiedAt: null,
      expired: false,
      revoked: false,
      lastErrorCode: null,
    };
  }
  return {
    connected: !connection.revokedAt,
    email: connection.accountEmail,
    name: connection.accountName,
    picture: connection.accountPicture,
    scopes: splitScopes(connection.scopes),
    connectedAt: connection.connectedAt,
    lastVerifiedAt: connection.lastVerifiedAt,
    expired: Boolean(connection.tokenExpiresAt && connection.tokenExpiresAt <= now),
    revoked: Boolean(connection.revokedAt),
    lastErrorCode: connection.lastErrorCode,
  };
}

function serviceState(
  definition: ReturnType<typeof googleServiceById>,
  connection: GoogleConnectionRecord | null,
  record: GoogleServiceConnectionRecord | null,
  now: string,
): { state: GoogleServiceConnectionState; detail: string; missing: string[] } {
  if (!definition) return { state: 'error', detail: 'Unknown Google service.', missing: [] };
  if (!connection || connection.revokedAt) {
    return {
      state: connection?.revokedAt ? 'revoked' : 'not_connected',
      detail: connection?.revokedAt
        ? 'Google access was revoked. Reconnect to authorise A E again.'
        : 'Not connected. Review permissions before starting Google consent.',
      missing: [...definition.scopes],
    };
  }
  if (!record) {
    return {
      state: 'not_connected',
      detail: 'This service has not been connected yet.',
      missing: [...definition.scopes],
    };
  }
  const granted = splitScopes(record.scopes || connection.scopes);
  const missing = missingScopes(definition.scopes, granted);
  if (missing.length > 0) {
    return {
      state: 'permission_insufficient',
      detail: `Google did not grant the required permission: ${missing.join(', ')}.`,
      missing,
    };
  }
  if (connection.tokenExpiresAt && connection.tokenExpiresAt <= now && !record.lastVerifiedAt) {
    return {
      state: 'expired',
      detail: 'The Google access token has expired. Reconnect or verify to refresh it.',
      missing: [],
    };
  }
  if (record.status === 'permission_insufficient') {
    return {
      state: 'permission_insufficient',
      detail: 'Google granted only part of the requested access.',
      missing,
    };
  }
  if (record.status === 'error') {
    return {
      state: 'error',
      detail: 'The last Google operation failed. Review the connection and retry.',
      missing,
    };
  }
  if (record.status === 'connected') {
    return {
      state: 'connected',
      detail:
        definition.implementationState === 'implemented'
          ? 'OAuth access is verified for the implemented operation.'
          : 'OAuth access is verified. The service API operation is still a contract for a later prompt.',
      missing: [],
    };
  }
  return {
    state: 'connected_unverified',
    detail:
      definition.implementationState === 'implemented'
        ? 'OAuth tokens are stored. Verify the connection before relying on it.'
        : 'OAuth tokens are stored. Account identity is the only verified operation in this prompt.',
    missing: [],
  };
}

export function createGoogleIntegrationService(
  options: GoogleIntegrationServiceOptions = {},
): GoogleIntegrationService {
  const repository = options.repository ?? getGoogleRepository();
  const driveRepository = options.driveRepository ?? getDriveConnectionRepository();
  const env = options.env ?? process.env;
  const now = options.now ?? (() => new Date().toISOString());
  const fetcher = options.fetcher ?? fetch;

  function encryptionKey(): string {
    const key = env.A_E_TOKEN_ENCRYPTION_KEY?.trim();
    if (!key) {
      throw new ConfigurationError(
        'A_E_TOKEN_ENCRYPTION_KEY is required before Google tokens can be stored.',
      );
    }
    return key;
  }

  async function credentials(): Promise<GoogleOAuthCredentials> {
    const loaded = await loadGoogleOAuthCredentials({ repository, env });
    if (!loaded) {
      throw new ConfigurationError(
        'Google OAuth is not configured. Save a Client ID, Client Secret and redirect URI in Settings.',
      );
    }
    return loaded;
  }

  function clientFor(credentialsValue: GoogleOAuthCredentials): GoogleOAuthClient {
    return createGoogleOAuthClient(credentialsValue, fetcher);
  }

  async function record(
    ownerId: string,
    eventType: string,
    outcome: 'success' | 'failure' | 'denied' | 'info',
    metadata: Record<string, unknown> = {},
  ): Promise<void> {
    await repository.recordEvent(ownerId, eventType, outcome, metadata);
  }

  async function emit(
    topic: (typeof WATERFLOW_TOPICS)[keyof typeof WATERFLOW_TOPICS],
    payload: Record<string, unknown>,
  ): Promise<void> {
    try {
      await waterflow.publish(createEnvelope(topic, 'google', payload));
    } catch (error) {
      logger.warn('google.waterflow_publish_failed', { topic, error });
    }
  }

  async function status(ownerId: string): Promise<GoogleIntegrationStatus> {
    const [config, connection, records] = await Promise.all([
      getGoogleOAuthConfigView({ repository, env }),
      repository.getConnection(ownerId),
      repository.listServices(ownerId),
    ]);
    const recordMap = new Map(records.map((recordValue) => [recordValue.serviceId, recordValue]));
    const timestamp = now();
    const services: GoogleServiceView[] = googleServiceCatalog.map((definition) => {
      const recordValue = recordMap.get(definition.id) ?? null;
      const state = serviceState(definition, connection, recordValue, timestamp);
      const granted = recordValue ? splitScopes(recordValue.scopes) : [];
      const runtimeAvailability =
        definition.implementationState !== 'implemented'
          ? 'unavailable'
          : state.state === 'connected' && config.configured
            ? 'ready'
            : 'blocked';
      return {
        ...definition,
        connectionState: state.state,
        grantedScopes: granted,
        missingScopes: state.missing,
        connectedAt: recordValue?.connectedAt ?? null,
        lastVerifiedAt: recordValue?.lastVerifiedAt ?? null,
        lastErrorCode: recordValue?.lastErrorCode ?? null,
        runtimeAvailability,
        stateDetail: state.detail,
      };
    });
    return {
      config,
      account: accountView(connection, timestamp),
      services,
      counts: {
        connected: services.filter((service) => service.connectionState === 'connected').length,
        verified: services.filter((service) => service.lastVerifiedAt !== null).length,
        implemented: services.filter((service) => service.implementationState === 'implemented')
          .length,
        needsSetup: services.filter(
          (service) =>
            service.connectionMethod === 'oauth2' &&
            service.connectionState !== 'connected' &&
            service.implementationState === 'implemented',
        ).length,
      },
    };
  }

  async function refreshConnection(
    ownerId: string,
    connection: GoogleConnectionRecord,
    token: GoogleTokenSet,
  ): Promise<GoogleTokenSet> {
    if (!token.refreshToken) {
      await repository.markConnectionError(ownerId, 'refresh_token_missing');
      await record(ownerId, 'google.oauth.token.refresh_failed', 'failure', {
        reason: 'refresh_token_missing',
      });
      await emit(WATERFLOW_TOPICS.googleOAuthTokenRefreshFailed, {
        reason: 'refresh_token_missing',
      });
      throw new GoogleOAuthError(
        'refresh_token_missing',
        'Google access expired and no refresh token is stored. Reconnect required.',
        409,
      );
    }
    try {
      const refreshed = await clientFor(await credentials()).refresh(token.refreshToken);
      await repository.updateConnectionTokens(ownerId, {
        tokenCiphertext: encryptSecret(JSON.stringify(refreshed), encryptionKey()),
        tokenExpiresAt: refreshed.expiresAt,
        scopes: refreshed.scope ?? connection.scopes,
      });
      await record(ownerId, 'google.oauth.token.refreshed', 'success');
      await emit(WATERFLOW_TOPICS.googleOAuthTokenRefreshed, {});
      return refreshed;
    } catch (error) {
      await repository.markConnectionError(ownerId, 'refresh_failed');
      await record(ownerId, 'google.oauth.token.refresh_failed', 'failure', {
        reason: 'refresh_failed',
      });
      await emit(WATERFLOW_TOPICS.googleOAuthTokenRefreshFailed, { reason: 'refresh_failed' });
      if (error instanceof GoogleOAuthError) throw error;
      throw new GoogleOAuthError('refresh_failed', 'Google access could not be refreshed.', 502);
    }
  }

  async function accessToken(ownerId: string): Promise<string> {
    const connection = await repository.getConnection(ownerId);
    if (!connection || connection.revokedAt) {
      throw new ConflictError('Google is not connected.');
    }
    const token = tokenFromCiphertext(connection.tokenCiphertext, encryptionKey());
    const expiresSoon =
      token.expiresAt !== null && Date.parse(token.expiresAt) < Date.now() + 60_000;
    if (!expiresSoon) return token.accessToken;
    return (await refreshConnection(ownerId, connection, token)).accessToken;
  }

  async function mirrorDriveConnection(
    ownerId: string,
    accountLabel: string | null,
    scopes: string,
    tokenCiphertext: string,
    tokenExpiresAt: string | null,
  ): Promise<void> {
    try {
      await driveRepository.saveConnection(ownerId, {
        accountLabel,
        scopes,
        tokenCiphertext,
        tokenExpiresAt,
      });
    } catch (error) {
      logger.warn('google.drive_mirror_failed', { error });
    }
  }

  return {
    status,
    accessToken,

    async connect(ownerId, serviceId) {
      const definition = googleServiceById(serviceId);
      if (!definition) throw new ValidationError('Unknown Google service.');
      if (definition.connectionMethod !== 'oauth2' || definition.scopes.length === 0) {
        throw new ValidationError(
          `${definition.name} uses ${definition.connectionMethod.replaceAll('_', ' ')} configuration, not owner OAuth consent.`,
        );
      }
      const credentialsValue = await credentials();
      const scopes = [...new Set([...GOOGLE_IDENTITY_SCOPES, ...definition.scopes])];
      const { verifier, challenge } = createPkcePair();
      const state = await repository.createState({
        ownerId,
        serviceId,
        codeVerifier: verifier,
        redirectUri: credentialsValue.redirectUri,
        scopes: scopes.join(' '),
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      });
      const authorizationUrl = clientFor(credentialsValue).authorizationUrl({
        state,
        codeChallenge: challenge,
        scopes,
      });
      await record(ownerId, 'google.oauth.connection.started', 'info', { serviceId });
      await emit(WATERFLOW_TOPICS.googleOAuthConnectionStarted, { serviceId });
      return { authorizationUrl, serviceId, redirectUri: credentialsValue.redirectUri, scopes };
    },

    async complete(ownerId, serviceId, code, state) {
      const definition = googleServiceById(serviceId);
      if (!definition) throw new ValidationError('Unknown Google service.');
      const credentialsValue = await credentials();
      const oauthState = await repository.consumeState(ownerId, serviceId, state);
      if (!oauthState) {
        await record(ownerId, 'google.oauth.state_rejected', 'denied', { serviceId });
        await emit(WATERFLOW_TOPICS.googlePermissionDenied, { serviceId, reason: 'invalid_state' });
        throw new GoogleOAuthError(
          'invalid_oauth_state',
          'The OAuth state is invalid, expired or already used.',
          400,
        );
      }

      const client = clientFor(credentialsValue);
      const tokens = await client.exchangeCode(code, oauthState.codeVerifier);
      const account = await client.userInfo(tokens.accessToken);
      const existing = await repository.getConnection(ownerId);
      if (existing && !existing.revokedAt && existing.accountSubject !== account.subject) {
        throw new ConflictError(
          'A different Google account is already connected. Disconnect it before connecting another.',
        );
      }

      const scopes = tokens.scope ?? oauthState.scopes;
      const tokenCiphertext = encryptSecret(JSON.stringify(tokens), encryptionKey());
      const connection = await repository.saveConnection({
        id: existing?.id ?? crypto.randomUUID(),
        ownerId,
        accountSubject: account.subject,
        accountEmail: account.email,
        accountName: account.name,
        accountPicture: account.picture,
        scopes,
        tokenCiphertext,
        tokenExpiresAt: tokens.expiresAt,
      });
      const missing = missingScopes(definition.scopes, splitScopes(scopes));
      const statusValue: GoogleServiceConnectionState =
        missing.length > 0 ? 'permission_insufficient' : 'connected_unverified';
      await repository.saveService({
        id: crypto.randomUUID(),
        ownerId,
        connectionId: connection.id,
        serviceId,
        scopes,
        status: statusValue,
        lastErrorCode: missing.length > 0 ? 'permission_insufficient' : null,
      });
      if (serviceId === 'google-drive') {
        await mirrorDriveConnection(
          ownerId,
          account.email,
          scopes,
          tokenCiphertext,
          tokens.expiresAt,
        );
      }

      await record(ownerId, 'google.oauth.consent.completed', 'success', {
        serviceId,
        missingScopes: missing.length,
      });
      await emit(WATERFLOW_TOPICS.googleOAuthConsentCompleted, {
        serviceId,
        grantedScopes: splitScopes(scopes).length,
      });

      if (missing.length === 0 && definition.verificationMethod === 'drive_metadata') {
        try {
          await client.verifyDrive(tokens.accessToken);
          await repository.markConnectionVerified(ownerId);
          await repository.saveService({
            id: crypto.randomUUID(),
            ownerId,
            connectionId: connection.id,
            serviceId,
            scopes,
            status: 'connected',
            lastErrorCode: null,
            lastVerifiedAt: now(),
          });
          await driveRepository.markVerified(ownerId);
          await record(ownerId, 'google.oauth.connection.verified', 'success', { serviceId });
          await emit(WATERFLOW_TOPICS.googleOAuthConnectionVerified, { serviceId });
        } catch {
          await repository.saveService({
            id: crypto.randomUUID(),
            ownerId,
            connectionId: connection.id,
            serviceId,
            scopes,
            status: 'connected_unverified',
            lastErrorCode: 'verification_failed',
          });
        }
      }

      return status(ownerId);
    },

    async verify(ownerId, serviceId) {
      const definition = googleServiceById(serviceId);
      if (!definition) throw new ValidationError('Unknown Google service.');
      const connection = await repository.getConnection(ownerId);
      if (!connection || connection.revokedAt) throw new ConflictError('Google is not connected.');
      const token = await accessToken(ownerId);
      const client = clientFor(await credentials());
      const granted = splitScopes(connection.scopes);
      const missing = missingScopes(definition.scopes, granted);
      if (missing.length > 0) {
        await repository.saveService({
          id: crypto.randomUUID(),
          ownerId,
          connectionId: connection.id,
          serviceId,
          scopes: connection.scopes,
          status: 'permission_insufficient',
          lastErrorCode: 'permission_insufficient',
        });
        await record(ownerId, 'google.permission.denied', 'denied', {
          serviceId,
          missingScopes: missing.length,
        });
        await emit(WATERFLOW_TOPICS.googlePermissionDenied, { serviceId });
        return status(ownerId);
      }

      if (definition.verificationMethod === 'drive_metadata') {
        await client.verifyDrive(token);
        await repository.markConnectionVerified(ownerId);
        await repository.saveService({
          id: crypto.randomUUID(),
          ownerId,
          connectionId: connection.id,
          serviceId,
          scopes: connection.scopes,
          status: 'connected',
          lastErrorCode: null,
          lastVerifiedAt: now(),
        });
        await driveRepository.markVerified(ownerId);
        await record(ownerId, 'google.oauth.connection.verified', 'success', { serviceId });
        await emit(WATERFLOW_TOPICS.googleOAuthConnectionVerified, { serviceId });
      } else {
        await client.userInfo(token);
        await repository.markConnectionVerified(ownerId);
        await repository.saveService({
          id: crypto.randomUUID(),
          ownerId,
          connectionId: connection.id,
          serviceId,
          scopes: connection.scopes,
          status: 'connected_unverified',
          lastErrorCode: null,
          lastVerifiedAt: now(),
        });
        await record(ownerId, 'google.oauth.connection.verified', 'success', {
          serviceId,
          accountIdentityOnly: true,
        });
        await emit(WATERFLOW_TOPICS.googleOAuthConnectionVerified, {
          serviceId,
          accountIdentityOnly: true,
        });
      }
      return status(ownerId);
    },

    async disconnect(ownerId, serviceId) {
      const definition = googleServiceById(serviceId);
      if (!definition) throw new ValidationError('Unknown Google service.');
      const service = await repository.getService(ownerId, serviceId);
      if (!service) return status(ownerId);

      await repository.deleteService(ownerId, serviceId);
      if (serviceId === 'google-drive') {
        await driveRepository.markRevoked(ownerId);
        try {
          await getDocumentRepository().removeBySourceType(ownerId, 'drive');
        } catch (error) {
          logger.warn('google.drive_documents_cleanup_failed', { error });
        }
      }

      const remaining = await repository.listServices(ownerId);
      if (remaining.length === 0) {
        const connection = await repository.getConnection(ownerId);
        if (connection && !connection.revokedAt) {
          try {
            const token = tokenFromCiphertext(connection.tokenCiphertext, encryptionKey());
            await clientFor(await credentials()).revoke(token.accessToken);
          } catch {
            // Local removal still proceeds when Google cannot be reached.
          }
          await repository.markConnectionRevoked(ownerId);
          await record(ownerId, 'google.oauth.connection.revoked', 'success', { serviceId });
          await emit(WATERFLOW_TOPICS.googleOAuthConnectionRevoked, { serviceId });
        }
      }

      await record(ownerId, 'google.service.disconnected', 'success', { serviceId });
      await emit(WATERFLOW_TOPICS.googleServiceDisconnected, { serviceId });
      return status(ownerId);
    },

    async disconnectAccount(ownerId) {
      const connection = await repository.getConnection(ownerId);
      if (connection && !connection.revokedAt) {
        try {
          const token = tokenFromCiphertext(connection.tokenCiphertext, encryptionKey());
          await clientFor(await credentials()).revoke(token.accessToken);
        } catch {
          // Local removal still proceeds when Google cannot be reached.
        }
      }
      await repository.deleteAllServices(ownerId);
      await repository.markConnectionRevoked(ownerId);
      await driveRepository.markRevoked(ownerId);
      try {
        await getDocumentRepository().removeBySourceType(ownerId, 'drive');
      } catch (error) {
        logger.warn('google.drive_documents_cleanup_failed', { error });
      }
      await record(ownerId, 'google.oauth.connection.revoked', 'success', { allServices: true });
      await emit(WATERFLOW_TOPICS.googleOAuthConnectionRevoked, { allServices: true });
      return status(ownerId);
    },

    async recordConfigSaved(ownerId) {
      await record(ownerId, 'google.oauth.config.saved', 'success');
      await emit(WATERFLOW_TOPICS.googleOAuthConfigSaved, {});
    },

    async recordConfigVerified(ownerId, verified) {
      await record(
        ownerId,
        verified ? 'google.oauth.config.verified' : 'google.oauth.config.unverified',
        verified ? 'success' : 'failure',
      );
      await emit(WATERFLOW_TOPICS.googleOAuthConfigVerified, { verified });
    },

    async recordPermissionDenied(ownerId, serviceId) {
      await record(ownerId, 'google.permission.denied', 'denied', { serviceId });
      await emit(WATERFLOW_TOPICS.googlePermissionDenied, { serviceId });
    },
  };
}

let service: GoogleIntegrationService | null = null;

export function getGoogleIntegrationService(): GoogleIntegrationService {
  service ??= createGoogleIntegrationService();
  return service;
}

export function resetGoogleIntegrationServiceForTests(): void {
  service = null;
}

export function requireGoogleOwner(sessionSubject: string): void {
  if (sessionSubject !== 'owner') {
    throw new AuthorizationError('Only the owner account can manage Google integrations.');
  }
}
