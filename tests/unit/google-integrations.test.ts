// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import {
  createDriveConnectionRepository,
  decryptSecret,
  type DriveConnectionRepository,
} from '@/lib/modules/google-drive';
import {
  createGoogleIntegrationService,
  createGoogleOAuthClient,
  createGoogleRepository,
  createPkcePair,
  getGoogleOAuthConfigView,
  googleServiceCatalog,
  saveGoogleOAuthConfig,
  verifyGoogleOAuthConfiguration,
  type GoogleRepository,
} from '@/lib/modules/google';

const OWNER = 'owner';
const KEY = 'test-token-encryption-key-with-enough-length';
const APP_URL = 'https://ae.example.test';
const REDIRECT = `${APP_URL}/api/integrations/google/callback`;
const ENV = {
  APP_URL,
  NODE_ENV: 'test',
  A_E_TOKEN_ENCRYPTION_KEY: KEY,
  GOOGLE_OAUTH_CLIENT_ID: 'google-client-id.apps.googleusercontent.com',
  GOOGLE_OAUTH_CLIENT_SECRET: 'google-client-secret',
} as NodeJS.ProcessEnv;

let db: DatabaseSync;
let repository: GoogleRepository;
let driveRepository: DriveConnectionRepository;

beforeEach(() => {
  db = openDatabase(':memory:');
  runMigrations(db);
  repository = createGoogleRepository({ db, generateId: () => crypto.randomUUID() });
  driveRepository = createDriveConnectionRepository({ db });
});

afterEach(() => {
  db.close();
});

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('Google service catalogue', () => {
  it('catalogues the Google ecosystem without claiming every API is implemented', () => {
    expect(googleServiceCatalog.length).toBeGreaterThanOrEqual(20);
    const drive = googleServiceCatalog.find((service) => service.id === 'google-drive');
    const maps = googleServiceCatalog.find((service) => service.id === 'google-maps');
    expect(drive?.implementationState).toBe('implemented');
    expect(maps?.implementationState).toBe('not_implemented');
    expect(
      googleServiceCatalog.filter((service) => service.implementationState === 'implemented')
        .length,
    ).toBeGreaterThan(10);
    expect(
      googleServiceCatalog.filter((service) => service.implementationState === 'contract_only')
        .length,
    ).toBeGreaterThan(0);
    expect(
      googleServiceCatalog.filter((service) => service.implementationState === 'not_implemented')
        .length,
    ).toBeGreaterThan(0);
  });
});

describe('Google OAuth configuration', () => {
  it('encrypts the client secret and never returns it in the view', async () => {
    const view = await saveGoogleOAuthConfig(
      {
        clientId: 'google-client-id.apps.googleusercontent.com',
        clientSecret: 'google-client-secret',
        redirectUri: REDIRECT,
      },
      { repository, env: ENV },
    );

    expect(view).toMatchObject({
      configured: true,
      source: 'database',
      clientSecretConfigured: true,
      status: 'configured_unverified',
    });
    expect(view).not.toHaveProperty('clientSecret');
    expect(JSON.stringify(view)).not.toContain('google-client-secret');

    const row = db
      .prepare('SELECT client_secret_ciphertext FROM google_oauth_config WHERE id = ?')
      .get('default') as { client_secret_ciphertext: string };
    expect(row.client_secret_ciphertext).not.toContain('google-client-secret');
    expect(decryptSecret(row.client_secret_ciphertext, KEY)).toBe('google-client-secret');

    const reloaded = await getGoogleOAuthConfigView({ repository, env: ENV });
    expect(reloaded.clientSecretMasked).toBe('••••••••••••');
  });

  it('marks the application verified only when Google accepts the client', async () => {
    await saveGoogleOAuthConfig(
      {
        clientId: 'google-client-id.apps.googleusercontent.com',
        clientSecret: 'google-client-secret',
        redirectUri: REDIRECT,
      },
      { repository, env: ENV },
    );

    const result = await verifyGoogleOAuthConfiguration({
      repository,
      env: ENV,
      fetcher: () => Promise.resolve(response({ error: 'invalid_grant' }, 400)),
    });
    expect(result).toMatchObject({ status: 'verified', verified: true });

    const view = await getGoogleOAuthConfigView({ repository, env: ENV });
    expect(view.status).toBe('verified');
    expect(view.verifiedAt).not.toBeNull();
  });

  it('does not mark credentials verified when Google rejects the client', async () => {
    await saveGoogleOAuthConfig(
      {
        clientId: 'google-client-id.apps.googleusercontent.com',
        clientSecret: 'google-client-secret',
        redirectUri: REDIRECT,
      },
      { repository, env: ENV },
    );

    const result = await verifyGoogleOAuthConfiguration({
      repository,
      env: ENV,
      fetcher: () => Promise.resolve(response({ error: 'invalid_client' }, 401)),
    });
    expect(result).toMatchObject({ status: 'invalid', verified: false });
  });
});

describe('Google OAuth authorization', () => {
  it('uses PKCE and never places the client secret in the authorization URL', () => {
    const pair = createPkcePair();
    expect(pair.verifier.length).toBeGreaterThan(40);
    expect(pair.challenge).not.toBe(pair.verifier);

    const client = createGoogleOAuthClient({
      clientId: 'client-id',
      clientSecret: 'client-secret',
      redirectUri: REDIRECT,
      source: 'environment',
      status: 'configured_unverified',
      verifiedAt: null,
      lastErrorCode: null,
      configId: null,
    });
    const url = client.authorizationUrl({
      state: 'state-value',
      codeChallenge: pair.challenge,
      scopes: ['openid', 'https://www.googleapis.com/auth/drive.file'],
    });

    expect(url).toContain('code_challenge_method=S256');
    expect(url).toContain(`code_challenge=${encodeURIComponent(pair.challenge)}`);
    expect(url).toContain('state=state-value');
    expect(url).toContain('access_type=offline');
    expect(url).not.toContain('client-secret');
  });
});

describe('Google integration service', () => {
  it('stores encrypted tokens, verifies Drive, and revokes access on disconnect', async () => {
    const fetcher: typeof fetch = (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('oauth2.googleapis.com/token')) {
        return Promise.resolve(
          response({
            access_token: 'access-token-secret',
            refresh_token: 'refresh-token-secret',
            expires_in: 3600,
            scope:
              'openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/drive',
            token_type: 'Bearer',
          }),
        );
      }
      if (url.includes('openidconnect.googleapis.com')) {
        return Promise.resolve(
          response({
            sub: 'google-subject',
            email: 'owner@example.test',
            name: 'Owner',
          }),
        );
      }
      if (url.includes('googleapis.com/drive')) return Promise.resolve(response({ files: [] }));
      return Promise.resolve(response({ error: 'unexpected_request' }, 500));
    };

    const service = createGoogleIntegrationService({
      repository,
      driveRepository,
      env: ENV,
      fetcher,
    });

    const start = await service.connect(OWNER, 'google-drive');
    const state = new URL(start.authorizationUrl).searchParams.get('state');
    expect(state).toBeTruthy();
    expect(state?.startsWith('google-drive.')).toBe(true);

    const connected = await service.complete(OWNER, 'google-drive', 'code-value', state!);
    const drive = connected.services.find((entry) => entry.id === 'google-drive');
    expect(connected.account).toMatchObject({ connected: true, email: 'owner@example.test' });
    expect(drive).toMatchObject({
      connectionState: 'connected',
      runtimeAvailability: 'ready',
    });
    expect(drive?.lastVerifiedAt).not.toBeNull();

    const tokenRow = db
      .prepare('SELECT token_ciphertext FROM google_connections WHERE owner_id = ?')
      .get(OWNER) as { token_ciphertext: string };
    expect(tokenRow.token_ciphertext).not.toContain('access-token-secret');
    await expect(service.accessToken(OWNER)).resolves.toBe('access-token-secret');

    const disconnected = await service.disconnect(OWNER, 'google-drive');
    expect(disconnected.account.connected).toBe(false);
    const driveAfter = disconnected.services.find((entry) => entry.id === 'google-drive');
    expect(driveAfter?.connectionState).toBe('revoked');
  });

  it('keeps an implemented service connected but unverified until a real operation', async () => {
    const fetcher: typeof fetch = (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('oauth2.googleapis.com/token')) {
        return Promise.resolve(
          response({
            access_token: 'access-token-secret',
            refresh_token: 'refresh-token-secret',
            expires_in: 3600,
            scope:
              'openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/gmail.send',
            token_type: 'Bearer',
          }),
        );
      }
      if (url.includes('openidconnect.googleapis.com')) {
        return Promise.resolve(response({ sub: 'google-subject', email: 'owner@example.test' }));
      }
      return Promise.resolve(response({ error: 'unexpected_request' }, 500));
    };

    const service = createGoogleIntegrationService({
      repository,
      driveRepository,
      env: ENV,
      fetcher,
    });
    const start = await service.connect(OWNER, 'gmail');
    const state = new URL(start.authorizationUrl).searchParams.get('state');
    const connected = await service.complete(OWNER, 'gmail', 'code-value', state!);
    const gmail = connected.services.find((entry) => entry.id === 'gmail');

    expect(gmail).toMatchObject({
      connectionState: 'connected_unverified',
      runtimeAvailability: 'blocked',
    });
  });
});
