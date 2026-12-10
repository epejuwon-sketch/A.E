export {
  CREDENTIAL_VARIABLES,
  CREDENTIAL_VARIABLE_BY_NAME,
  VAULT_PROVIDERS,
  VAULT_PROVIDER_BY_ID,
  providerForVariable,
  supportedCredentialNames,
  variablesForProvider,
} from './catalog';
export { decryptSecret, encryptSecret } from './crypto';
export {
  createVaultRepository,
  getVaultRepository,
  resetVaultRepositoryForTests,
  type VaultCredentialRow,
  type VaultRepository,
  type VaultValidationRow,
} from './repository';
export {
  createVaultService,
  credentialVariableCount,
  getVaultService,
  providerDefinitions,
  providerVariableNames,
  resetVaultServiceForTests,
  variableDefinition,
  vaultProviderCount,
  type VaultAuditInput,
  type VaultServiceOptions,
} from './service';
export {
  credentialRevisionSync,
  resolveCredential,
  resolveCredentialSync,
  storedCredentialNames,
  vaultEncryptionConfigured,
  vaultKeyFingerprint,
  type ResolvedCredential,
} from './resolver';
export { applyVaultPresence, deploymentScope, readVaultEnvironmentStatus } from './environment';
export {
  parseCredentialText,
  type CredentialParseResult,
  type ParsedCredentialEntry,
} from './parser';
export type {
  CredentialImportInput,
  CredentialImportPreview,
  CredentialImportResult,
  CredentialPreviewEntry,
  CredentialValueKind,
  CredentialVariableDefinition,
  EnvironmentVariableStatus,
  ProviderAdapterState,
  ProviderHealth,
  ProviderHealthState,
  ProviderValidationMethod,
  VaultCredentialMetadata,
  VaultCredentialSource,
  VaultCredentialStatus,
  VaultEnvironmentStatus,
  VaultProviderDefinition,
  VaultScope,
  VaultService,
  VaultStatus,
} from './types';
