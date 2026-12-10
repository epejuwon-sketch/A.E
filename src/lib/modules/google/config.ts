import { getDatabase } from '@/lib/db';
import { OWNER_ID } from '@/lib/modules/account';
import { resolveCredentialSync } from '@/lib/modules/vault/resolver';
import { decryptSecret, encryptSecret } from '@/lib/modules/google-drive/crypto';
import { ConfigurationError, ValidationError } from '@/lib/platform/errors';

import { getGoogleRepository, type GoogleRepository } from './repository';
import type { GoogleOAuthConfigStatus, GoogleOAuthConfigView } from './types';

export const GOOGLE_OAUTH_CALLBACK_PATH = '/api/integrations/google/callback';
export const GOOGLE_DRIVE_CALLBACK_PATH = '/api/integrations/google-drive/callback';

export interface GoogleOAuthCredentials {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  source: 'database' | 'environment' | 'vault';
  status: GoogleOAuthConfigStatus;
  verifiedAt: string | null;
  lastErrorCode: string | null;
  configId: string | null;
}

export interface GoogleConfigOptions {
  repository?: GoogleRepository;
  env?: NodeJS.ProcessEnv;
}

function appUrl(env: NodeJS.ProcessEnv): string {
  return (env.APP_URL ?? 'http://localhost:3000').replace(/\/$/, '');
}

function defaultRedirectUri(env: NodeJS.ProcessEnv): string {
  return `${appUrl(env)}${GOOGLE_OAUTH_CALLBACK_PATH}`;
}

export function validateGoogleRedirectUri(
  value: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new ValidationError('Enter a complete redirect URI.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new ValidationError('The redirect URI must use HTTPS.');
  }
  if (parsed.search || parsed.hash) {
    throw new ValidationError('The redirect URI must not contain a query string or fragment.');
  }
  if (parsed.pathname !== GOOGLE_OAUTH_CALLBACK_PATH) {
    throw new ValidationError(
      `The redirect URI path must be exactly ${GOOGLE_OAUTH_CALLBACK_PATH}.`,
    );
  }
  const expectedOrigin = new URL(appUrl(env)).origin;
  if (parsed.origin !== expectedOrigin) {
    throw new ValidationError('The redirect URI origin must match APP_URL.');
  }
  if (env.NODE_ENV === 'production' && parsed.protocol !== 'https:') {
    throw new ValidationError('Production redirect URIs must use HTTPS.');
  }
  return parsed.toString();
}

function maskClientId(value: string): string {
  if (value.length <= 16) return value;
  return `${value.slice(0, 8)}…${value.slice(-8)}`;
}

function missingFor(
  clientId: string | null,
  clientSecret: string | null,
  encryptionKey: string | null,
): string[] {
  const missing: string[] = [];
  if (!clientId) missing.push('GOOGLE_OAUTH_CLIENT_ID');
  if (!clientSecret) missing.push('GOOGLE_OAUTH_CLIENT_SECRET');
  if (!encryptionKey) missing.push('A_E_TOKEN_ENCRYPTION_KEY');
  return missing;
}

export function readStoredGoogleOAuthCredentialsSync(
  env: NodeJS.ProcessEnv = process.env,
): { clientId: string; clientSecret: string; redirectUri: string } | null {
  const encryptionKey = env.A_E_TOKEN_ENCRYPTION_KEY?.trim() || null;
  if (!encryptionKey) return null;
  try {
    const row = getDatabase()
      .prepare(
        'SELECT client_id, client_secret_ciphertext, redirect_uri FROM google_oauth_config WHERE id = ?',
      )
      .get('default') as
      { client_id: string; client_secret_ciphertext: string; redirect_uri: string } | undefined;
    if (!row) return null;
    return {
      clientId: row.client_id,
      clientSecret: decryptSecret(row.client_secret_ciphertext, encryptionKey),
      redirectUri: row.redirect_uri,
    };
  } catch {
    return null;
  }
}

export async function loadGoogleOAuthCredentials(
  options: GoogleConfigOptions = {},
): Promise<GoogleOAuthCredentials | null> {
  const repository = options.repository ?? getGoogleRepository();
  const env = options.env ?? process.env;
  const encryptionKey = env.A_E_TOKEN_ENCRYPTION_KEY?.trim() || null;
  const stored = await repository.getConfig();

  if (stored) {
    let clientSecret: string | null = null;
    if (encryptionKey) {
      try {
        clientSecret = decryptSecret(stored.clientSecretCiphertext, encryptionKey);
      } catch {
        clientSecret = null;
      }
    }
    if (!clientSecret) return null;
    return {
      clientId: stored.clientId,
      clientSecret,
      redirectUri: stored.redirectUri,
      source: 'database',
      status: stored.status,
      verifiedAt: stored.lastVerifiedAt,
      lastErrorCode: stored.lastErrorCode,
      configId: 'default',
    };
  }

  const clientId = env.GOOGLE_OAUTH_CLIENT_ID?.trim() || null;
  const clientSecret = env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() || null;
  if (clientId && clientSecret && encryptionKey) {
    return {
      clientId,
      clientSecret,
      redirectUri: env.GOOGLE_OAUTH_REDIRECT_URI?.trim() || defaultRedirectUri(env),
      source: 'environment',
      status: 'configured_unverified',
      verifiedAt: null,
      lastErrorCode: null,
      configId: null,
    };
  }

  const vaultClientId = resolveCredentialSync(OWNER_ID, 'GOOGLE_OAUTH_CLIENT_ID')?.value ?? null;
  const vaultClientSecret =
    resolveCredentialSync(OWNER_ID, 'GOOGLE_OAUTH_CLIENT_SECRET')?.value ?? null;
  if (!vaultClientId || !vaultClientSecret || !encryptionKey) return null;

  return {
    clientId: vaultClientId,
    clientSecret: vaultClientSecret,
    redirectUri:
      resolveCredentialSync(OWNER_ID, 'GOOGLE_OAUTH_REDIRECT_URI')?.value ??
      defaultRedirectUri(env),
    source: 'vault',
    status: 'configured_unverified',
    verifiedAt: null,
    lastErrorCode: null,
    configId: null,
  };
}

export async function getGoogleOAuthConfigView(
  options: GoogleConfigOptions = {},
): Promise<GoogleOAuthConfigView> {
  const repository = options.repository ?? getGoogleRepository();
  const env = options.env ?? process.env;
  const encryptionKey = env.A_E_TOKEN_ENCRYPTION_KEY?.trim() || null;
  const stored = await repository.getConfig();

  if (stored) {
    let secretReadable = false;
    if (encryptionKey) {
      try {
        decryptSecret(stored.clientSecretCiphertext, encryptionKey);
        secretReadable = true;
      } catch {
        secretReadable = false;
      }
    }
    const missing = missingFor(stored.clientId, secretReadable ? 'stored' : null, encryptionKey);
    return {
      configured: missing.length === 0,
      source: 'database',
      clientId: stored.clientId,
      clientIdMasked: maskClientId(stored.clientId),
      clientSecretConfigured: secretReadable,
      clientSecretMasked: secretReadable ? '••••••••••••' : null,
      redirectUri: stored.redirectUri,
      status: missing.length === 0 ? stored.status : 'unconfigured',
      verifiedAt: stored.lastVerifiedAt,
      lastErrorCode: stored.lastErrorCode,
      missing,
      tokenEncryptionConfigured: Boolean(encryptionKey),
    };
  }

  const clientId = env.GOOGLE_OAUTH_CLIENT_ID?.trim() || null;
  const clientSecret = env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() || null;
  if (clientId || clientSecret) {
    const missing = missingFor(clientId, clientSecret, encryptionKey);
    return {
      configured: missing.length === 0,
      source: missing.length === 0 ? 'environment' : 'unconfigured',
      clientId,
      clientIdMasked: clientId ? maskClientId(clientId) : null,
      clientSecretConfigured: Boolean(clientSecret),
      clientSecretMasked: clientSecret ? '••••••••••••' : null,
      redirectUri: env.GOOGLE_OAUTH_REDIRECT_URI?.trim() || defaultRedirectUri(env),
      status: missing.length === 0 ? 'configured_unverified' : 'unconfigured',
      verifiedAt: null,
      lastErrorCode: null,
      missing,
      tokenEncryptionConfigured: Boolean(encryptionKey),
    };
  }

  const vaultClientId = resolveCredentialSync(OWNER_ID, 'GOOGLE_OAUTH_CLIENT_ID')?.value ?? null;
  const vaultClientSecret =
    resolveCredentialSync(OWNER_ID, 'GOOGLE_OAUTH_CLIENT_SECRET')?.value ?? null;
  const vaultMissing = missingFor(vaultClientId, vaultClientSecret, encryptionKey);
  return {
    configured: vaultMissing.length === 0,
    source: vaultMissing.length === 0 ? 'vault' : 'unconfigured',
    clientId: vaultClientId,
    clientIdMasked: vaultClientId ? maskClientId(vaultClientId) : null,
    clientSecretConfigured: Boolean(vaultClientSecret),
    clientSecretMasked: vaultClientSecret ? '••••••••••••' : null,
    redirectUri:
      resolveCredentialSync(OWNER_ID, 'GOOGLE_OAUTH_REDIRECT_URI')?.value ??
      defaultRedirectUri(env),
    status: vaultMissing.length === 0 ? 'configured_unverified' : 'unconfigured',
    verifiedAt: null,
    lastErrorCode: null,
    missing: vaultMissing,
    tokenEncryptionConfigured: Boolean(encryptionKey),
  };
}

export async function saveGoogleOAuthConfig(
  input: { clientId: string; clientSecret: string; redirectUri: string },
  options: GoogleConfigOptions = {},
): Promise<GoogleOAuthConfigView> {
  const repository = options.repository ?? getGoogleRepository();
  const env = options.env ?? process.env;
  const encryptionKey = env.A_E_TOKEN_ENCRYPTION_KEY?.trim() || null;
  if (!encryptionKey) {
    throw new ConfigurationError(
      'A_E_TOKEN_ENCRYPTION_KEY is required before Google OAuth credentials can be stored.',
    );
  }

  const clientId = input.clientId.trim();
  const clientSecret = input.clientSecret.trim();
  if (clientId.length < 10 || clientId.length > 500 || /\s/.test(clientId)) {
    throw new ValidationError('Enter the Google OAuth Client ID exactly as shown in Google Cloud.');
  }
  if (clientSecret.length < 8 || clientSecret.length > 500) {
    throw new ValidationError('Enter a valid Google OAuth Client Secret.');
  }
  const redirectUri = validateGoogleRedirectUri(input.redirectUri.trim(), env);

  await repository.saveConfig({
    clientId,
    clientSecretCiphertext: encryptSecret(clientSecret, encryptionKey),
    redirectUri,
    status: 'configured_unverified',
  });
  return getGoogleOAuthConfigView({ repository, env });
}

export async function deleteGoogleOAuthConfig(options: GoogleConfigOptions = {}): Promise<void> {
  const repository = options.repository ?? getGoogleRepository();
  await repository.deleteConfig();
}

export async function verifyGoogleOAuthConfiguration(
  options: GoogleConfigOptions & { fetcher?: typeof fetch } = {},
): Promise<{
  status: GoogleOAuthConfigStatus | 'unconfigured';
  verified: boolean;
  detail: string;
  lastErrorCode: string | null;
}> {
  const repository = options.repository ?? getGoogleRepository();
  const env = options.env ?? process.env;
  const credentials = await loadGoogleOAuthCredentials({ repository, env });
  if (!credentials) {
    return {
      status: 'unconfigured',
      verified: false,
      detail: 'Google OAuth is not configured. Save a Client ID and Client Secret first.',
      lastErrorCode: null,
    };
  }

  const fetcher = options.fetcher ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetcher('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: 'a-e-configuration-probe',
        client_id: credentials.clientId,
        client_secret: credentials.clientSecret,
        redirect_uri: credentials.redirectUri,
      }),
      signal: controller.signal,
    });
    const text = await response.text();
    let payload: { error?: string; error_description?: string } = {};
    try {
      payload = text ? (JSON.parse(text) as { error?: string }) : {};
    } catch {
      payload = {};
    }
    const errorCode = payload.error ?? (response.status === 401 ? 'invalid_client' : 'unknown');

    let status: GoogleOAuthConfigStatus = 'configured_unverified';
    let verified = false;
    let detail: string;
    let lastErrorCode: string | null = errorCode;

    if (errorCode === 'invalid_client' || response.status === 401) {
      status = 'invalid';
      detail =
        'Google rejected the Client ID or Client Secret. Check the OAuth client in Google Cloud.';
    } else if (errorCode === 'invalid_grant') {
      status = 'verified';
      verified = true;
      detail =
        'Google accepted the OAuth client credentials. A successful owner consent is still required before a service is connected.';
      lastErrorCode = null;
    } else if (errorCode === 'redirect_uri_mismatch') {
      detail =
        'Google accepted the client but not the redirect URI. Add the exact URI to the OAuth client in Google Cloud.';
    } else if (errorCode === 'invalid_request') {
      detail =
        'Google reached the OAuth client but rejected the probe request. Confirm the OAuth client type is Web application.';
    } else {
      detail = `Google returned "${errorCode}". The credentials were saved but are not verified.`;
    }

    if (credentials.configId) {
      await repository.updateConfigVerification({
        status,
        lastVerifiedAt: verified ? new Date().toISOString() : null,
        lastErrorCode,
      });
    }
    return { status, verified, detail, lastErrorCode };
  } catch {
    return {
      status: 'configured_unverified',
      verified: false,
      detail: 'Google could not be reached. The credentials remain saved but unverified.',
      lastErrorCode: 'network_error',
    };
  } finally {
    clearTimeout(timer);
  }
}
