import type {
  DriveClient,
  DriveConfiguration,
  DriveFileContent,
  DriveFileMetadata,
  DriveTokenSet,
} from './types';

export class DriveError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 502) {
    super(message);
    this.name = 'DriveError';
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
}

interface FilePayload {
  id?: string;
  name?: string;
  mimeType?: string;
  modifiedTime?: string;
  size?: string;
  md5Checksum?: string;
  trashed?: boolean;
}

function tokenSet(payload: TokenPayload, previousRefresh: string | null = null): DriveTokenSet {
  if (!payload.access_token)
    throw new DriveError('invalid_token_response', 'Google returned no access token.');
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

async function parseJson(response: Response): Promise<TokenPayload> {
  const text = await response.text();
  let payload: TokenPayload = {};
  try {
    payload = text ? (JSON.parse(text) as TokenPayload) : {};
  } catch {
    payload = {};
  }
  if (!response.ok) {
    throw new DriveError(
      response.status === 401 ? 'authentication_failed' : 'oauth_exchange_failed',
      response.status === 401
        ? 'Google rejected the OAuth credentials.'
        : 'Google OAuth request failed.',
      response.status,
    );
  }
  return payload;
}

export function createDriveClient(
  config: DriveConfiguration,
  fetcher: typeof fetch = fetch,
): DriveClient {
  function requireConfig(): { clientId: string; clientSecret: string; redirectUri: string } {
    if (!config.clientId || !config.clientSecret || !config.redirectUri) {
      throw new DriveError(
        'drive_unconfigured',
        'Google OAuth credentials are not configured.',
        503,
      );
    }
    return {
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      redirectUri: config.redirectUri,
    };
  }

  return {
    authorizationUrl(state: string): string {
      const { clientId, redirectUri } = requireConfig();
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: config.scopes.join(' '),
        access_type: 'offline',
        include_granted_scopes: 'true',
        prompt: 'consent',
        state,
      });
      return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
    },

    async exchangeCode(code: string): Promise<DriveTokenSet> {
      const { clientId, clientSecret, redirectUri } = requireConfig();
      const response = await fetcher('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
      });
      return tokenSet(await parseJson(response));
    },

    async refresh(refreshToken: string): Promise<DriveTokenSet> {
      const { clientId, clientSecret } = requireConfig();
      const response = await fetcher('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          refresh_token: refreshToken,
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: 'refresh_token',
        }),
      });
      return tokenSet(await parseJson(response), refreshToken);
    },

    async revoke(token: string): Promise<void> {
      const response = await fetcher('https://oauth2.googleapis.com/revoke', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token }),
      });
      if (!response.ok && response.status !== 400) {
        throw new DriveError(
          'revocation_failed',
          'Google did not confirm token revocation.',
          response.status,
        );
      }
    },

    async downloadFile(accessToken: string, fileId: string): Promise<DriveFileContent> {
      const response = await fetcher(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
        { headers: { authorization: `Bearer ${accessToken}` } },
      );
      if (!response.ok) {
        throw new DriveError(
          response.status === 401 ? 'authentication_failed' : 'drive_download_failed',
          'Google Drive file download failed.',
          response.status,
        );
      }
      return {
        bytes: new Uint8Array(await response.arrayBuffer()),
        mimeType: response.headers.get('content-type') ?? 'application/octet-stream',
      };
    },

    async listFiles(accessToken: string, pageSize = 20): Promise<DriveFileMetadata[]> {
      const params = new URLSearchParams({
        pageSize: String(Math.min(100, Math.max(1, pageSize))),
        fields: 'files(id,name,mimeType,modifiedTime,size,md5Checksum,trashed)',
        q: 'trashed=false',
      });
      const response = await fetcher(
        `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
        {
          headers: { authorization: `Bearer ${accessToken}` },
        },
      );
      if (!response.ok) {
        throw new DriveError(
          response.status === 401 ? 'authentication_failed' : 'drive_request_failed',
          'Google Drive metadata request failed.',
          response.status,
        );
      }
      const payload = (await response.json()) as { files?: FilePayload[] };
      return (payload.files ?? [])
        .filter((file): file is FilePayload & { id: string; name: string } =>
          Boolean(file.id && file.name),
        )
        .map((file) => ({
          id: file.id,
          name: file.name,
          mimeType: file.mimeType ?? 'application/octet-stream',
          modifiedTime: file.modifiedTime ?? null,
          size: file.size ? Number(file.size) : null,
          md5Checksum: file.md5Checksum ?? null,
          trashed: Boolean(file.trashed),
        }));
    },
  };
}
