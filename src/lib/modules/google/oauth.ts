import { createHash, randomBytes } from 'node:crypto';

import type { GoogleOAuthCredentials } from './config';
import type { GoogleTokenSet } from './types';

const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';
const USERINFO_ENDPOINT = 'https://openidconnect.googleapis.com/v1/userinfo';
const DRIVE_FILES_ENDPOINT = 'https://www.googleapis.com/drive/v3/files';

export class GoogleOAuthError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 502) {
    super(message);
    this.name = 'GoogleOAuthError';
    this.code = code;
    this.status = status;
  }
}

interface TokenPayload {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  token_type?: string;
  error?: string;
  error_description?: string;
}

export interface GoogleUserInfo {
  subject: string;
  email: string | null;
  name: string | null;
  picture: string | null;
}

export interface GoogleOAuthClient {
  authorizationUrl(input: {
    state: string;
    codeChallenge: string;
    scopes: readonly string[];
    loginHint?: string | null;
  }): string;
  exchangeCode(code: string, codeVerifier: string): Promise<GoogleTokenSet>;
  refresh(refreshToken: string): Promise<GoogleTokenSet>;
  revoke(token: string): Promise<void>;
  userInfo(accessToken: string): Promise<GoogleUserInfo>;
  verifyDrive(accessToken: string): Promise<void>;
}

export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

function tokenSet(payload: TokenPayload, previousRefresh: string | null = null): GoogleTokenSet {
  if (!payload.access_token) {
    throw new GoogleOAuthError('invalid_token_response', 'Google returned no access token.');
  }
  return {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token ?? previousRefresh,
    expiresAt:
      typeof payload.expires_in === 'number'
        ? new Date(Date.now() + payload.expires_in * 1000).toISOString()
        : null,
    scope: payload.scope ?? null,
    tokenType: payload.token_type ?? null,
  };
}

async function parseTokenResponse(response: Response): Promise<TokenPayload> {
  const text = await response.text();
  let payload: TokenPayload = {};
  try {
    payload = text ? (JSON.parse(text) as TokenPayload) : {};
  } catch {
    payload = {};
  }
  if (!response.ok) {
    const code = payload.error ?? (response.status === 401 ? 'invalid_client' : 'oauth_failed');
    throw new GoogleOAuthError(
      code,
      code === 'invalid_client'
        ? 'Google rejected the OAuth client credentials.'
        : 'Google OAuth token exchange failed.',
      response.status,
    );
  }
  return payload;
}

export function createGoogleOAuthClient(
  credentials: GoogleOAuthCredentials,
  fetcher: typeof fetch = fetch,
): GoogleOAuthClient {
  return {
    authorizationUrl({ state, codeChallenge, scopes, loginHint }) {
      const params = new URLSearchParams({
        client_id: credentials.clientId,
        redirect_uri: credentials.redirectUri,
        response_type: 'code',
        scope: scopes.join(' '),
        access_type: 'offline',
        include_granted_scopes: 'true',
        prompt: 'consent',
        state,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
      });
      if (loginHint) params.set('login_hint', loginHint);
      return `${AUTH_ENDPOINT}?${params.toString()}`;
    },

    async exchangeCode(code, codeVerifier) {
      const response = await fetcher(TOKEN_ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: credentials.clientId,
          client_secret: credentials.clientSecret,
          redirect_uri: credentials.redirectUri,
          grant_type: 'authorization_code',
          code_verifier: codeVerifier,
        }),
      });
      return tokenSet(await parseTokenResponse(response));
    },

    async refresh(refreshToken) {
      const response = await fetcher(TOKEN_ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          refresh_token: refreshToken,
          client_id: credentials.clientId,
          client_secret: credentials.clientSecret,
          grant_type: 'refresh_token',
        }),
      });
      return tokenSet(await parseTokenResponse(response), refreshToken);
    },

    async revoke(token) {
      const response = await fetcher(REVOKE_ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token }),
      });
      if (!response.ok && response.status !== 400) {
        throw new GoogleOAuthError(
          'revocation_failed',
          'Google did not confirm token revocation.',
          response.status,
        );
      }
    },

    async userInfo(accessToken) {
      const response = await fetcher(USERINFO_ENDPOINT, {
        headers: { authorization: `Bearer ${accessToken}` },
      });
      if (!response.ok) {
        throw new GoogleOAuthError(
          response.status === 401 ? 'authentication_failed' : 'userinfo_failed',
          'Google account identity could not be read.',
          response.status,
        );
      }
      const payload = (await response.json()) as {
        sub?: string;
        email?: string;
        name?: string;
        picture?: string;
      };
      if (!payload.sub) {
        throw new GoogleOAuthError('userinfo_invalid', 'Google returned no account identifier.');
      }
      return {
        subject: payload.sub,
        email: payload.email ?? null,
        name: payload.name ?? null,
        picture: payload.picture ?? null,
      };
    },

    async verifyDrive(accessToken) {
      const params = new URLSearchParams({ pageSize: '1', fields: 'files(id)' });
      const response = await fetcher(`${DRIVE_FILES_ENDPOINT}?${params.toString()}`, {
        headers: { authorization: `Bearer ${accessToken}` },
      });
      if (!response.ok) {
        throw new GoogleOAuthError(
          response.status === 401 ? 'authentication_failed' : 'drive_verification_failed',
          'Google Drive metadata access could not be verified.',
          response.status,
        );
      }
    },
  };
}
