import { readStoredGoogleOAuthCredentialsSync } from '@/lib/modules/google/config';
import { getServerEnv } from '@/lib/platform/env';

import { DRIVE_SCOPES } from './types';
import type { DriveConfiguration } from './types';

export function getDriveConfiguration(): DriveConfiguration {
  const env = getServerEnv();
  const stored = readStoredGoogleOAuthCredentialsSync();
  const clientId = stored?.clientId ?? env.GOOGLE_OAUTH_CLIENT_ID ?? null;
  const clientSecret = stored?.clientSecret ?? env.GOOGLE_OAUTH_CLIENT_SECRET ?? null;
  const redirectUri =
    env.GOOGLE_OAUTH_REDIRECT_URI ??
    `${env.APP_URL.replace(/\/$/, '')}/api/integrations/google-drive/callback`;
  const encryptionKey = env.A_E_TOKEN_ENCRYPTION_KEY ?? null;
  const missing: string[] = [];
  if (!clientId) missing.push('GOOGLE_OAUTH_CLIENT_ID');
  if (!clientSecret) missing.push('GOOGLE_OAUTH_CLIENT_SECRET');
  if (!encryptionKey) missing.push('A_E_TOKEN_ENCRYPTION_KEY');
  return {
    configured: missing.length === 0,
    missing,
    clientId,
    clientSecret,
    redirectUri,
    scopes: DRIVE_SCOPES,
  };
}

export function getTokenEncryptionKey(): string | null {
  return getServerEnv().A_E_TOKEN_ENCRYPTION_KEY ?? null;
}
