export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const DRIVE_SCOPES = [DRIVE_SCOPE] as const;

export type DriveState =
  | 'unconfigured'
  | 'configured'
  | 'connected_unverified'
  | 'connected'
  | 'expired'
  | 'revoked'
  | 'error';

export interface DriveConfiguration {
  configured: boolean;
  missing: string[];
  clientId: string | null;
  clientSecret: string | null;
  redirectUri: string | null;
  scopes: readonly string[];
}

export interface DriveStatus {
  state: DriveState;
  configured: boolean;
  connected: boolean;
  verified: boolean;
  detail: string;
  accountLabel: string | null;
  scopes: readonly string[];
  connectedAt: string | null;
  lastVerifiedAt: string | null;
  missing: string[];
  indexedDocuments: number;
}

export interface DriveTokenSet {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: string | null;
  scope: string | null;
  tokenType: string | null;
}

export interface DriveFileMetadata {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string | null;
  size: number | null;
  md5Checksum: string | null;
  trashed: boolean;
}

export interface DriveFileContent {
  bytes: Uint8Array;
  mimeType: string;
}

export interface DriveIndexResult {
  status: 'indexed' | 'unsupported' | 'failed';
  documentId: string | null;
  chunks: number;
  detail: string;
}

export interface DriveClient {
  authorizationUrl(state: string): string;
  exchangeCode(code: string): Promise<DriveTokenSet>;
  refresh(refreshToken: string): Promise<DriveTokenSet>;
  revoke(token: string): Promise<void>;
  listFiles(accessToken: string, pageSize?: number): Promise<DriveFileMetadata[]>;
  downloadFile?(accessToken: string, fileId: string): Promise<DriveFileContent>;
}

export interface DriveConnectionRecord {
  ownerId: string;
  accountLabel: string | null;
  scopes: string;
  tokenCiphertext: string;
  tokenExpiresAt: string | null;
  connectedAt: string;
  lastVerifiedAt: string | null;
  revokedAt: string | null;
}
