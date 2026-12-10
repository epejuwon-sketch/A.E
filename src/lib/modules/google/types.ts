export type GoogleServiceFamily = 'workspace' | 'media' | 'measurement' | 'development';

export type GoogleImplementationState = 'implemented' | 'contract_only' | 'not_implemented';

export type GoogleConnectionMethod = 'oauth2' | 'api_key' | 'service_account' | 'cloud_project';

export type GoogleOAuthConfigStatus = 'configured_unverified' | 'verified' | 'invalid';

export type GoogleServiceConnectionState =
  | 'not_connected'
  | 'awaiting_consent'
  | 'connected_unverified'
  | 'connected'
  | 'permission_insufficient'
  | 'expired'
  | 'revoked'
  | 'error';

export interface GoogleServiceDefinition {
  id: string;
  name: string;
  family: GoogleServiceFamily;
  description: string;
  documentationUrl: string;
  requiredApis: readonly string[];
  scopes: readonly string[];
  permissionExplanation: string;
  connectionMethod: GoogleConnectionMethod;
  implementationState: GoogleImplementationState;
  verificationMethod: 'drive_metadata' | 'account_identity' | 'none';
  disconnectSupported: boolean;
  readOnlyDefault: boolean;
  limitations: readonly string[];
}

export interface GoogleOAuthConfigView {
  configured: boolean;
  source: 'database' | 'environment' | 'vault' | 'unconfigured';
  clientId: string | null;
  clientIdMasked: string | null;
  clientSecretConfigured: boolean;
  clientSecretMasked: string | null;
  redirectUri: string | null;
  status: GoogleOAuthConfigStatus | 'unconfigured';
  verifiedAt: string | null;
  lastErrorCode: string | null;
  missing: readonly string[];
  tokenEncryptionConfigured: boolean;
}

export interface GoogleTokenSet {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: string | null;
  scope: string | null;
  tokenType: string | null;
}

export interface GoogleConnectionRecord {
  id: string;
  ownerId: string;
  accountSubject: string;
  accountEmail: string | null;
  accountName: string | null;
  accountPicture: string | null;
  scopes: string;
  tokenCiphertext: string;
  tokenExpiresAt: string | null;
  connectedAt: string;
  lastVerifiedAt: string | null;
  lastErrorCode: string | null;
  revokedAt: string | null;
}

export interface GoogleServiceConnectionRecord {
  id: string;
  ownerId: string;
  connectionId: string;
  serviceId: string;
  scopes: string;
  status: GoogleServiceConnectionState;
  connectedAt: string;
  lastVerifiedAt: string | null;
  lastErrorCode: string | null;
  metadata: Record<string, unknown>;
}

export interface GoogleAccountView {
  connected: boolean;
  email: string | null;
  name: string | null;
  picture: string | null;
  scopes: readonly string[];
  connectedAt: string | null;
  lastVerifiedAt: string | null;
  expired: boolean;
  revoked: boolean;
  lastErrorCode: string | null;
}

export interface GoogleServiceView extends GoogleServiceDefinition {
  connectionState: GoogleServiceConnectionState;
  grantedScopes: readonly string[];
  missingScopes: readonly string[];
  connectedAt: string | null;
  lastVerifiedAt: string | null;
  lastErrorCode: string | null;
  runtimeAvailability: 'ready' | 'blocked' | 'unavailable';
  stateDetail: string;
}

export interface GoogleIntegrationStatus {
  config: GoogleOAuthConfigView;
  account: GoogleAccountView;
  services: GoogleServiceView[];
  counts: {
    connected: number;
    verified: number;
    implemented: number;
    needsSetup: number;
  };
}

export interface GoogleAuthorizationStart {
  authorizationUrl: string;
  serviceId: string;
  redirectUri: string;
  scopes: readonly string[];
}

export interface GoogleOAuthStateRecord {
  ownerId: string;
  serviceId: string;
  codeVerifier: string;
  redirectUri: string;
  scopes: string;
  expiresAt: string;
}
