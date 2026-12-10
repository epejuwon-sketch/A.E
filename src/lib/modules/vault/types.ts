export const VAULT_SCOPES = ['development', 'staging', 'production'] as const;
export type VaultScope = (typeof VAULT_SCOPES)[number];

export const VAULT_CREDENTIAL_SOURCES = ['manual', 'env_file', 'txt_file', 'paste'] as const;
export type VaultCredentialSource = (typeof VAULT_CREDENTIAL_SOURCES)[number];

export const VAULT_CREDENTIAL_STATUSES = ['active', 'revoked', 'replaced'] as const;
export type VaultCredentialStatus = (typeof VAULT_CREDENTIAL_STATUSES)[number];

export type CredentialValueKind = 'secret' | 'identifier' | 'url' | 'json' | 'text';

export interface CredentialVariableDefinition {
  name: string;
  label: string;
  providerId: string;
  kind: CredentialValueKind;
  required: boolean;
  secret: boolean;
  description: string;
  minLength: number;
  maxLength: number;
  pattern?: RegExp;
  patternMessage?: string;
}

export type ProviderAdapterState = 'implemented' | 'credential_only' | 'not_implemented';
export type ProviderValidationMethod =
  | 'gemini'
  | 'google_oauth'
  | 'tavily'
  | 'github_oauth'
  | 'cloudflare'
  | 'google_maps'
  | 'configuration_only';

export interface VaultProviderDefinition {
  id: string;
  name: string;
  category:
    'intelligence' | 'workspace' | 'research' | 'development' | 'digital' | 'administration';
  description: string;
  adapterState: ProviderAdapterState;
  adapterNote: string;
  validation: ProviderValidationMethod;
  requiredCredentials: readonly string[];
  optionalCredentials: readonly string[];
  capabilities: readonly string[];
  documentationUrl: string | null;
}

export interface VaultCredentialMetadata {
  id: string;
  providerId: string;
  providerName: string;
  variableName: string;
  label: string;
  scope: VaultScope;
  maskedHint: string;
  source: VaultCredentialSource;
  status: VaultCredentialStatus;
  revision: number;
  createdAt: string;
  updatedAt: string;
  lastRotatedAt: string | null;
  revokedAt: string | null;
  /** True when the server environment currently supplies a higher-priority value. */
  overriddenByEnvironment: boolean;
  /** True when the encrypted record cannot be read with the current key. */
  unreadable: boolean;
}

export interface CredentialPreviewEntry {
  name: string;
  label: string;
  providerId: string;
  providerName: string;
  line: number;
  supported: boolean;
  required: boolean;
  secret: boolean;
  maskedValue: string;
  valueLength: number;
  issues: string[];
  warnings: string[];
  duplicateInFile: boolean;
  duplicateOf: string[];
  existingCredential: boolean;
  matchesExistingValue: boolean;
  willReplace: boolean;
  overriddenByEnvironment: boolean;
}

export interface CredentialImportPreview {
  format: VaultCredentialSource;
  fileName: string | null;
  scope: VaultScope;
  entries: CredentialPreviewEntry[];
  errors: string[];
  warnings: string[];
  importable: number;
  replacements: number;
  duplicates: number;
  unsupported: number;
  requiresConfirmation: boolean;
  encryptionConfigured: boolean;
}

export interface CredentialImportResult {
  batchId: string;
  imported: string[];
  replaced: string[];
  skipped: string[];
  rejected: string[];
  providers: string[];
}

export const PROVIDER_HEALTH_STATES = [
  'NOT_CONFIGURED',
  'CONFIGURED',
  'VALIDATING',
  'AUTH_FAILED',
  'PROVIDER_UNAVAILABLE',
  'VERIFIED',
  'DEGRADED',
] as const;
export type ProviderHealthState = (typeof PROVIDER_HEALTH_STATES)[number];

export interface ProviderHealth {
  providerId: string;
  name: string;
  category: VaultProviderDefinition['category'];
  adapterState: ProviderAdapterState;
  adapterNote: string;
  validationMethod: ProviderValidationMethod;
  state: ProviderHealthState;
  configured: boolean;
  verified: boolean;
  usable: boolean;
  detail: string;
  errorCode: string | null;
  checkedAt: string | null;
  lastVerifiedAt: string | null;
  latencyMs: number | null;
  requiredCredentials: readonly string[];
  optionalCredentials: readonly string[];
  missingCredentials: string[];
  configuredCredentials: string[];
  environmentManaged: string[];
  vaultManaged: string[];
  overriddenByEnvironment: string[];
  capabilities: readonly string[];
  documentationUrl: string | null;
  /** A change to environment-managed values requires a process restart. */
  restartRequired: boolean;
}

export interface VaultStatus {
  storageReady: boolean;
  encryptionConfigured: boolean;
  encryptionKeyFingerprint: string | null;
  scope: VaultScope;
  activeCredentials: number;
  revokedCredentials: number;
  maxImportBytes: number;
  providersConfigured: number;
  providersVerified: number;
  detail: string;
}

export interface EnvironmentVariableStatus {
  name: string;
  label: string;
  providerId: string | null;
  kind: CredentialValueKind | 'application';
  required: boolean;
  secret: boolean;
  presentInEnvironment: boolean;
  storedInVault: boolean;
  effectiveSource: 'environment' | 'vault' | 'none';
  runtimeAvailable: boolean;
  deploymentSecretConfigured: boolean;
  restartRequired: boolean;
}

export interface VaultEnvironmentStatus {
  scope: VaultScope;
  nodeEnv: string;
  deploymentTarget: string | null;
  deploymentManagedSecrets: boolean;
  persistentStorageRisk: string | null;
  encryptionConfigured: boolean;
  applicationIssues: Array<{ variable: string; message: string }>;
  applicationWarnings: Array<{ variable: string; message: string }>;
  variables: EnvironmentVariableStatus[];
  detail: string;
}

export interface VaultService {
  status(ownerId: string): Promise<VaultStatus>;
  listCredentials(
    ownerId: string,
    options?: { includeRevoked?: boolean },
  ): Promise<VaultCredentialMetadata[]>;
  previewImport(ownerId: string, input: CredentialImportInput): Promise<CredentialImportPreview>;
  importCredentials(
    ownerId: string,
    input: CredentialImportInput & {
      selected: string[];
      confirmReplace?: boolean;
      confirmReplacements?: string[];
    },
  ): Promise<CredentialImportResult>;
  revokeCredential(
    ownerId: string,
    variableName: string,
    input: { confirmation: string },
  ): Promise<void>;
  providerHealth(ownerId: string): Promise<ProviderHealth[]>;
  validateProvider(ownerId: string, providerId: string): Promise<ProviderHealth>;
  environmentStatus(ownerId: string): Promise<VaultEnvironmentStatus>;
  resolveCredential(ownerId: string, variableName: string): Promise<string | null>;
  credentialRevision(ownerId: string, variableName: string): Promise<number>;
}

export interface CredentialImportInput {
  content: string;
  fileName?: string | null;
  format?: VaultCredentialSource;
  scope?: VaultScope;
}
