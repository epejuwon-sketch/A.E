import { createSign } from 'node:crypto';

import { WorkspaceError } from '@/lib/modules/google-workspace/errors';

import type { CloudServiceAccountConfig } from './types';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const CLOUD_SCOPE = 'https://www.googleapis.com/auth/cloud-platform';

function base64url(value: string | Buffer): string {
  return Buffer.from(value).toString('base64url');
}

function maskEmail(value: string): string {
  const [rawName, domain] = value.split('@');
  const name = rawName ?? '';
  if (!domain) return 'configured';
  return `${name.slice(0, 2)}…@${domain}`;
}

export function parseServiceAccountJson(raw: string): CloudServiceAccountConfig | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const value = parsed as Record<string, unknown>;
  const clientEmail = typeof value.client_email === 'string' ? value.client_email.trim() : '';
  const privateKey = typeof value.private_key === 'string' ? value.private_key : '';
  const projectId = typeof value.project_id === 'string' ? value.project_id.trim() : null;
  const tokenUri = typeof value.token_uri === 'string' ? value.token_uri.trim() : TOKEN_URL;
  if (!clientEmail || !clientEmail.includes('@')) return null;
  if (!privateKey.startsWith('-----BEGIN PRIVATE KEY-----')) return null;
  if (!/^https:\/\//.test(tokenUri)) return null;
  return { projectId, clientEmail, privateKey, tokenUri };
}

export function serviceAccountFromEnv(env: NodeJS.ProcessEnv = process.env): {
  config: CloudServiceAccountConfig | null;
  present: boolean;
  detail: string;
} {
  const raw = env.GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) {
    return {
      config: null,
      present: false,
      detail:
        'No Cloud operations service account is configured. Read-only OAuth remains available; mutations are blocked.',
    };
  }
  const config = parseServiceAccountJson(raw);
  if (!config) {
    return {
      config: null,
      present: true,
      detail: 'GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON is present but invalid. Mutations remain blocked.',
    };
  }
  return {
    config,
    present: true,
    detail:
      'A server-only Cloud operations service account is configured. Mutations still require approval.',
  };
}

export interface ServiceAccountTokenProvider {
  status(): {
    configured: boolean;
    emailMasked: string | null;
    projectId: string | null;
    detail: string;
  };
  accessToken(): Promise<string>;
}

export function createServiceAccountTokenProvider(options: {
  config: CloudServiceAccountConfig | null;
  present?: boolean;
  detail?: string;
  fetcher?: typeof fetch;
  now?: () => number;
}): ServiceAccountTokenProvider {
  const fetcher = options.fetcher ?? fetch;
  const now = options.now ?? Date.now;
  let cached: { token: string; expiresAt: number } | null = null;

  return {
    status() {
      return {
        configured: Boolean(options.config),
        emailMasked: options.config ? maskEmail(options.config.clientEmail) : null,
        projectId: options.config?.projectId ?? null,
        detail:
          options.detail ??
          (options.config
            ? 'A server-only Cloud operations service account is configured.'
            : 'No Cloud operations service account is configured.'),
      };
    },

    async accessToken() {
      if (!options.config) {
        throw new WorkspaceError({
          code: 'conflict',
          status: 409,
          message: 'Google Cloud mutations require a configured operations service account.',
          publicMessage:
            'This mutation needs a server-side Cloud operations service account. Read-only OAuth cannot change infrastructure.',
          providerCode: 'operations_credential_unavailable',
          serviceId: 'google-cloud',
        });
      }
      if (cached && cached.expiresAt > now() + 60_000) return cached.token;

      const issuedAt = Math.floor(now() / 1_000);
      const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
      const payload = base64url(
        JSON.stringify({
          iss: options.config.clientEmail,
          scope: CLOUD_SCOPE,
          aud: options.config.tokenUri,
          iat: issuedAt,
          exp: issuedAt + 3_600,
        }),
      );
      const unsigned = `${header}.${payload}`;
      let assertion: string;
      try {
        const signer = createSign('RSA-SHA256');
        signer.update(unsigned);
        signer.end();
        assertion = `${unsigned}.${signer.sign(options.config.privateKey, 'base64url')}`;
      } catch {
        throw new WorkspaceError({
          code: 'configuration_error',
          status: 503,
          message: 'The Cloud operations service-account private key could not sign a token.',
          publicMessage: 'The configured Cloud operations credential is invalid.',
          providerCode: 'service_account_key_invalid',
          serviceId: 'google-cloud',
        });
      }

      let response: Response;
      try {
        response = await fetcher(options.config.tokenUri, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            assertion,
          }).toString(),
          signal: AbortSignal.timeout(15_000),
        });
      } catch {
        throw new WorkspaceError({
          code: 'provider_unavailable',
          status: 503,
          message: 'The Cloud operations credential token endpoint could not be reached.',
          publicMessage:
            'The Cloud operations credential could not be verified. Try again shortly.',
          providerCode: 'service_account_token_unreachable',
          retryable: true,
          serviceId: 'google-cloud',
        });
      }
      const text = await response.text();
      let body: { access_token?: unknown; expires_in?: unknown } = {};
      try {
        body = text ? (JSON.parse(text) as typeof body) : {};
      } catch {
        body = {};
      }
      if (!response.ok || typeof body.access_token !== 'string') {
        throw new WorkspaceError({
          code:
            response.status === 401 || response.status === 403
              ? 'forbidden'
              : 'provider_unavailable',
          status: response.status === 401 || response.status === 403 ? 403 : 503,
          message: `The Cloud operations credential token request failed (${response.status}).`,
          publicMessage: 'The Cloud operations service account could not obtain access.',
          providerCode: 'service_account_token_failed',
          retryable: response.status >= 500,
          serviceId: 'google-cloud',
        });
      }
      const expiresIn = typeof body.expires_in === 'number' ? body.expires_in : 3_600;
      cached = {
        token: body.access_token,
        expiresAt: now() + Math.max(60, expiresIn) * 1_000,
      };
      return cached.token;
    },
  };
}
