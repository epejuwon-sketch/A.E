import { createHash, randomUUID } from 'node:crypto';

import { getOwnerService } from '@/lib/modules/account';
import { createEnvelope, WATERFLOW_TOPICS } from '@/lib/modules/waterflow/events';
import { waterflow } from '@/lib/modules/waterflow/bus';
import type { WaterflowBus } from '@/lib/modules/waterflow/bus';
import { getServerEnv } from '@/lib/platform/env';
import { ConfigurationError, NotFoundError, ValidationError } from '@/lib/platform/errors';
import { logger } from '@/lib/platform/logger';

import {
  CREDENTIAL_VARIABLE_BY_NAME,
  CREDENTIAL_VARIABLES,
  VAULT_PROVIDERS,
  VAULT_PROVIDER_BY_ID,
  variablesForProvider,
} from './catalog';
import {
  decryptSecret,
  encryptSecret,
  keyFingerprint,
  maskSecret,
  providerCredentialFingerprint,
  valueFingerprint,
} from './crypto';
import { applyVaultPresence, deploymentScope, readVaultEnvironmentStatus } from './environment';
import { parseCredentialText } from './parser';
import { getVaultRepository, type VaultRepository } from './repository';
import { vaultEncryptionConfigured, vaultKeyFingerprint } from './resolver';
import type {
  CredentialImportInput,
  CredentialImportPreview,
  CredentialImportResult,
  CredentialPreviewEntry,
  ProviderHealth,
  ProviderHealthState,
  VaultCredentialMetadata,
  VaultEnvironmentStatus,
  VaultProviderDefinition,
  VaultScope,
  VaultService,
  VaultStatus,
} from './types';

interface ValidationOutcome {
  state: ProviderHealthState;
  verified: boolean;
  detail: string;
  errorCode: string | null;
  latencyMs: number | null;
  metadata?: Record<string, unknown>;
}

export interface VaultAuditInput {
  operation: 'preview' | 'import' | 'replace' | 'revoke' | 'validate' | 'reject';
  outcome: 'success' | 'failure' | 'denied' | 'info';
  variableName: string;
  providerId: string | null;
  detail?: Record<string, unknown>;
  requestId?: string | null;
}

export interface VaultServiceOptions {
  repository?: VaultRepository;
  now?: () => string;
  generateId?: () => string;
  bus?: Pick<WaterflowBus, 'publish'>;
  fetcher?: typeof fetch;
  maxImportBytes?: number;
  validators?: Partial<
    Record<VaultProviderDefinition['validation'], () => Promise<ValidationOutcome>>
  >;
  audit?: (input: VaultAuditInput) => Promise<void> | void;
}

function encryptionKey(): string | null {
  const key = process.env.A_E_TOKEN_ENCRYPTION_KEY?.trim();
  return key && key.length >= 32 ? key : null;
}

function importLimit(): number {
  try {
    return getServerEnv().A_E_CREDENTIAL_IMPORT_MAX_BYTES;
  } catch {
    return 262_144;
  }
}

function sourceFor(input: CredentialImportInput): 'manual' | 'env_file' | 'txt_file' | 'paste' {
  const fileName = input.fileName?.trim();
  if (fileName) {
    if (!/^[^/\\]+\.(env|txt)$/i.test(fileName)) {
      throw new ValidationError('Only .env and .txt credential files are supported.');
    }
    return fileName.toLowerCase().endsWith('.env') ? 'env_file' : 'txt_file';
  }
  return input.format ?? 'paste';
}

function maskedValue(value: string): string {
  return maskSecret(value);
}

function valueHash(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function providerLabel(providerId: string): string {
  return VAULT_PROVIDER_BY_ID.get(providerId)?.name ?? providerId;
}

function safeErrorDetail(error: unknown): string {
  if (error instanceof Error && 'publicMessage' in error) {
    const value = (error as { publicMessage?: unknown }).publicMessage;
    if (typeof value === 'string' && value.trim()) return value;
  }
  return 'The provider could not be reached or did not return a usable response.';
}

function stateFromCode(code: string | null): ProviderHealthState {
  if (code === 'authentication_failed') return 'AUTH_FAILED';
  if (code === 'rate_limited' || code === 'invalid_model' || code === 'invalid_response') {
    return 'DEGRADED';
  }
  if (code === 'unconfigured') return 'NOT_CONFIGURED';
  return 'PROVIDER_UNAVAILABLE';
}

function fingerprintValues(
  key: string | null,
  values: ReadonlyArray<{ name: string; value: string }>,
): string {
  if (key) return providerCredentialFingerprint(key, values);
  return createHash('sha256')
    .update(JSON.stringify([...values].sort((left, right) => left.name.localeCompare(right.name))))
    .digest('hex');
}

export function createVaultService(options: VaultServiceOptions = {}): VaultService {
  const repository = options.repository ?? getVaultRepository();
  const now = options.now ?? (() => new Date().toISOString());
  const generateId = options.generateId ?? (() => randomUUID());
  const bus = options.bus ?? waterflow;
  const fetcher = options.fetcher ?? fetch;
  const maxImportBytes = options.maxImportBytes ?? importLimit();

  function scopeFor(input: { scope?: VaultScope }): VaultScope {
    return input.scope ?? deploymentScope();
  }

  async function publish(
    topic: (typeof WATERFLOW_TOPICS)[keyof typeof WATERFLOW_TOPICS],
    payload: Record<string, unknown>,
  ): Promise<void> {
    try {
      await bus.publish(createEnvelope(topic, 'vault', payload));
    } catch (error) {
      logger.warn('vault.waterflow_publish_failed', { topic, error });
    }
  }

  async function audit(input: VaultAuditInput): Promise<void> {
    if (options.audit) {
      try {
        await options.audit(input);
      } catch (error) {
        logger.warn('vault.audit_failed', { operation: input.operation, error });
      }
      return;
    }
    try {
      await getOwnerService().recordEvent(
        'vigil.security.event',
        input.outcome,
        {
          eventType: `credential.${input.operation}`,
          category: 'credential',
          severity:
            input.outcome === 'denied' ? 'medium' : input.outcome === 'failure' ? 'medium' : 'low',
          sourceModule: 'vault',
          actor: 'owner',
          resourceType: 'credential',
          resourceId: input.variableName,
          providerId: input.providerId,
          summary: `Credential ${input.operation} ${input.outcome}.`,
          evidence: {
            variableName: input.variableName,
            providerId: input.providerId,
            operation: input.operation,
            outcome: input.outcome,
            ...(input.detail ?? {}),
          },
        },
        input.requestId ?? null,
      );
    } catch (error) {
      logger.warn('vault.audit_failed', { operation: input.operation, error });
    }
  }

  function resolveForService(
    ownerId: string,
    name: string,
    scope: VaultScope = deploymentScope(),
  ): { value: string; source: 'environment' | 'vault'; revision: number } | null {
    const environment = process.env[name]?.trim();
    if (environment) return { value: environment, source: 'environment', revision: 0 };
    const key = encryptionKey();
    if (!key) return null;
    try {
      const row = repository.findActive(ownerId, name, scope);
      if (!row || row.key_fingerprint !== keyFingerprint(key)) return null;
      return { value: decryptSecret(row.ciphertext, key), source: 'vault', revision: row.revision };
    } catch {
      return null;
    }
  }

  async function status(ownerId: string): Promise<VaultStatus> {
    const counts = repository.counts(ownerId);
    const health = await providerHealth(ownerId);
    return {
      storageReady: true,
      encryptionConfigured: vaultEncryptionConfigured(),
      encryptionKeyFingerprint: vaultKeyFingerprint(),
      scope: deploymentScope(),
      activeCredentials: counts.active,
      revokedCredentials: counts.revoked,
      maxImportBytes,
      providersConfigured: health.filter((entry) => entry.configured).length,
      providersVerified: health.filter((entry) => entry.verified).length,
      detail: vaultEncryptionConfigured()
        ? 'Encrypted credential storage is available.'
        : 'A_E_TOKEN_ENCRYPTION_KEY is missing or shorter than 32 characters. Credential import is blocked; no plaintext fallback exists.',
    };
  }

  function listCredentials(
    ownerId: string,
    listOptions: { includeRevoked?: boolean } = {},
  ): Promise<VaultCredentialMetadata[]> {
    const key = encryptionKey();
    const keyId = key ? keyFingerprint(key) : null;
    return Promise.resolve(
      repository.list(ownerId, listOptions.includeRevoked === true).map((row) => {
        const definition = CREDENTIAL_VARIABLE_BY_NAME.get(row.variable_name);
        let unreadable = !key || row.key_fingerprint !== keyId;
        if (!unreadable && key) {
          try {
            decryptSecret(row.ciphertext, key);
          } catch {
            unreadable = true;
          }
        }
        return {
          id: row.id,
          providerId: row.provider_id,
          providerName: providerLabel(row.provider_id),
          variableName: row.variable_name,
          label: definition?.label ?? row.variable_name,
          scope: row.scope,
          maskedHint: row.masked_hint,
          source: row.source,
          status: row.status,
          revision: row.revision,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
          lastRotatedAt: row.last_rotated_at,
          revokedAt: row.revoked_at,
          overriddenByEnvironment: Boolean(process.env[row.variable_name]?.trim()),
          unreadable,
        } satisfies VaultCredentialMetadata;
      }),
    );
  }

  async function previewImport(
    ownerId: string,
    input: CredentialImportInput,
  ): Promise<CredentialImportPreview> {
    const scope = scopeFor(input);
    const format = sourceFor(input);
    const key = encryptionKey();
    const parsed = parseCredentialText(input.content, { maxBytes: maxImportBytes });
    const existingRows = new Map(
      repository
        .list(ownerId, false)
        .filter((row) => row.scope === scope)
        .map((row) => [row.variable_name, row]),
    );
    const valueNames = new Map<string, string[]>();
    for (const entry of parsed.entries) {
      const hash = valueHash(entry.value);
      const names = valueNames.get(hash) ?? [];
      names.push(entry.name);
      valueNames.set(hash, names);
    }

    const entries: CredentialPreviewEntry[] = parsed.entries.map((entry) => {
      const definition = CREDENTIAL_VARIABLE_BY_NAME.get(entry.name);
      const provider = definition ? VAULT_PROVIDER_BY_ID.get(definition.providerId) : null;
      const existing = existingRows.get(entry.name);
      const matchesExistingValue =
        Boolean(existing && key) &&
        existing !== undefined &&
        key !== null &&
        existing.value_fingerprint === valueFingerprint(key, entry.name, entry.value);
      const duplicateOf = (valueNames.get(valueHash(entry.value)) ?? []).filter(
        (name) => name !== entry.name,
      );
      const issues = [...entry.issues];
      if (entry.duplicateInFile) {
        issues.push('This variable appears more than once in the file.');
      }
      const warnings = [...entry.warnings];
      if (duplicateOf.length > 0) {
        warnings.push(`The same value is also assigned to ${duplicateOf.join(', ')}.`);
      }
      if (existing && process.env[entry.name]?.trim()) {
        warnings.push(
          'The server environment currently overrides this value. The stored value will not take effect until the environment value is removed.',
        );
      }
      return {
        name: entry.name,
        label: definition?.label ?? entry.name,
        providerId: definition?.providerId ?? 'unsupported',
        providerName: provider?.name ?? 'Unsupported',
        line: entry.line,
        supported: Boolean(definition),
        required: definition?.required ?? false,
        secret: definition?.secret ?? true,
        maskedValue: maskedValue(entry.value),
        valueLength: entry.value.length,
        issues,
        warnings,
        duplicateInFile: entry.duplicateInFile,
        duplicateOf,
        existingCredential: Boolean(existing),
        matchesExistingValue,
        willReplace: Boolean(existing) && Boolean(definition) && issues.length === 0,
        overriddenByEnvironment: Boolean(process.env[entry.name]?.trim()),
      };
    });

    const importable = entries.filter(
      (entry) => entry.supported && entry.issues.length === 0 && !entry.duplicateInFile,
    ).length;
    const replacements = entries.filter((entry) => entry.willReplace).length;
    const unsupported = entries.filter((entry) => !entry.supported).length;
    const duplicates = entries.filter(
      (entry) => entry.duplicateInFile || entry.duplicateOf.length > 0,
    ).length;
    const errors = [...parsed.errors];
    if (!key) {
      errors.push(
        'A_E_TOKEN_ENCRYPTION_KEY is missing or shorter than 32 characters. Import is blocked; A E will not store plaintext credentials.',
      );
    }
    if (importable === 0) errors.push('No supported, valid credentials were detected.');
    const warnings = [...parsed.warnings];
    if (unsupported > 0) {
      warnings.push(
        `${unsupported} unsupported variable${unsupported === 1 ? '' : 's'} will not be imported.`,
      );
    }
    if (duplicates > 0) {
      warnings.push(
        `${duplicates} duplicate credential entr${duplicates === 1 ? 'y was' : 'ies were'} detected.`,
      );
    }

    const result: CredentialImportPreview = {
      format,
      fileName: input.fileName?.trim() || null,
      scope,
      entries,
      errors: [...new Set(errors)],
      warnings: [...new Set(warnings)],
      importable,
      replacements,
      duplicates,
      unsupported,
      requiresConfirmation: replacements > 0,
      encryptionConfigured: Boolean(key),
    };
    repository.recordEvent({
      id: generateId(),
      ownerId,
      credentialId: null,
      batchId: null,
      providerId: null,
      variableName: 'preview',
      operation: 'preview',
      outcome: result.errors.length > 0 ? 'failure' : 'info',
      actor: 'owner',
      requestId: null,
      detail: {
        format,
        scope,
        detected: result.entries.length,
        importable: result.importable,
        replacements: result.replacements,
        unsupported: result.unsupported,
      },
      createdAt: now(),
    });
    await publish(WATERFLOW_TOPICS.credentialPreviewed, {
      format,
      scope,
      detected: result.entries.length,
      importable: result.importable,
      replacements: result.replacements,
    });
    await audit({
      operation: 'preview',
      outcome: result.errors.length > 0 ? 'failure' : 'info',
      variableName: 'preview',
      providerId: null,
      detail: {
        detected: result.entries.length,
        importable: result.importable,
        replacements: result.replacements,
      },
    });
    return result;
  }

  async function importCredentials(
    ownerId: string,
    input: CredentialImportInput & {
      selected: string[];
      confirmReplace?: boolean;
      confirmReplacements?: string[];
    },
  ): Promise<CredentialImportResult> {
    const key = encryptionKey();
    if (!key) {
      throw new ConfigurationError(
        'A_E_TOKEN_ENCRYPTION_KEY is required before credentials can be stored.',
      );
    }
    const preview = await previewImport(ownerId, input);
    if (preview.errors.length > 0 && preview.importable === 0) {
      await audit({
        operation: 'reject',
        outcome: 'failure',
        variableName: 'import',
        providerId: null,
        detail: { errors: preview.errors.slice(0, 5) },
      });
      await publish(WATERFLOW_TOPICS.credentialImportFailed, {
        errors: preview.errors.slice(0, 5),
      });
      throw new ValidationError('The credential import was rejected.', {
        errors: preview.errors,
      });
    }

    const selected = [...new Set(input.selected.map((name) => name.trim()).filter(Boolean))];
    if (selected.length === 0)
      throw new ValidationError('Select at least one credential to import.');
    const entriesByName = new Map(preview.entries.map((entry) => [entry.name, entry]));
    const selectedEntries: CredentialPreviewEntry[] = [];
    for (const name of selected) {
      const entry = entriesByName.get(name);
      if (!entry) throw new ValidationError(`${name} was not detected in this import.`);
      if (!entry.supported) throw new ValidationError(`${name} is not a supported credential.`);
      if (entry.duplicateInFile) {
        throw new ValidationError(`${name} is duplicated in the file and cannot be imported.`);
      }
      if (entry.issues.length > 0) {
        throw new ValidationError(`${name} is not valid.`, { issues: entry.issues });
      }
      selectedEntries.push(entry);
    }

    const replacements = selectedEntries
      .filter((entry) => entry.willReplace)
      .map((entry) => entry.name)
      .sort();
    if (replacements.length > 0) {
      if (!input.confirmReplace) {
        throw new ValidationError(
          'Replacing existing credentials requires explicit confirmation.',
          {
            requiresConfirmation: true,
            replacements,
          },
        );
      }
      const confirmed = [...new Set(input.confirmReplacements ?? [])].sort();
      if (
        confirmed.length !== replacements.length ||
        confirmed.some((name, index) => name !== replacements[index])
      ) {
        throw new ValidationError('Confirm the exact credentials being replaced.', {
          expected: replacements,
          provided: confirmed,
        });
      }
    }

    const parsedValues = new Map(
      parseCredentialText(input.content, { maxBytes: maxImportBytes }).entries.map((entry) => [
        entry.name,
        entry.value,
      ]),
    );
    const scope = preview.scope;
    const source = preview.format;
    const batchId = generateId();
    const createdAt = now();
    const keyId = keyFingerprint(key);
    const existingRows = new Map(
      repository
        .list(ownerId, false)
        .filter((row) => row.scope === scope)
        .map((row) => [row.variable_name, row]),
    );

    const prepared = selectedEntries.map((entry) => {
      const value = parsedValues.get(entry.name);
      if (value === undefined) {
        throw new ValidationError(`${entry.name} could not be read from the import content.`);
      }
      const existing = existingRows.get(entry.name);
      return {
        entry,
        value,
        existing,
        revision: (existing?.revision ?? 0) + 1,
        ciphertext: encryptSecret(value, key),
        valueFingerprint: valueFingerprint(key, entry.name, value),
        keyFingerprint: keyId,
      };
    });

    const providers = [...new Set(selectedEntries.map((entry) => entry.providerId))];

    repository.transaction(() => {
      repository.createBatch({
        id: batchId,
        ownerId,
        source,
        fileName: preview.fileName,
        scope,
        importedCount: selectedEntries.length,
        replacedCount: replacements.length,
        skippedCount: Math.max(0, preview.entries.length - selectedEntries.length),
        rejectedCount: preview.entries.filter(
          (entry) => !entry.supported || entry.issues.length > 0,
        ).length,
        createdAt,
      });
      for (const item of prepared) {
        if (item.existing) {
          repository.markReplaced(ownerId, item.existing.id, createdAt);
        }
        const created = repository.createCredential({
          id: generateId(),
          ownerId,
          providerId: item.entry.providerId,
          variableName: item.entry.name,
          scope,
          ciphertext: item.ciphertext,
          keyFingerprint: item.keyFingerprint,
          valueFingerprint: item.valueFingerprint,
          maskedHint: maskedValue(item.value),
          source,
          batchId,
          revision: item.revision,
          createdAt,
        });
        repository.recordEvent({
          id: generateId(),
          ownerId,
          credentialId: created.id,
          batchId,
          providerId: item.entry.providerId,
          variableName: item.entry.name,
          operation: item.existing ? 'replace' : 'import',
          outcome: 'success',
          actor: 'owner',
          requestId: null,
          detail: {
            source,
            scope,
            revision: item.revision,
            replaced: Boolean(item.existing),
          },
          createdAt,
        });
        if (item.existing) {
          void publish(WATERFLOW_TOPICS.credentialReplaced, {
            providerId: item.entry.providerId,
            variableName: item.entry.name,
            revision: item.revision,
          });
        }
      }
    });

    const imported = selectedEntries
      .filter((entry) => !entry.willReplace)
      .map((entry) => entry.name);
    await publish(WATERFLOW_TOPICS.credentialImported, {
      batchId,
      providers,
      variables: selectedEntries.map((entry) => entry.name),
      imported: imported.length,
      replaced: replacements.length,
      source,
      scope,
    });
    await publish(WATERFLOW_TOPICS.providerConfigurationChanged, {
      providers,
      scope,
      batchId,
    });
    for (const providerId of providers) {
      await audit({
        operation: replacements.length > 0 ? 'replace' : 'import',
        outcome: 'success',
        variableName: selectedEntries
          .filter((entry) => entry.providerId === providerId)
          .map((entry) => entry.name)
          .join(','),
        providerId,
        detail: { batchId, variables: selectedEntries.length, replaced: replacements.length },
      });
    }

    return {
      batchId,
      imported,
      replaced: replacements,
      skipped: preview.entries
        .filter((entry) => !selected.includes(entry.name))
        .map((entry) => entry.name),
      rejected: preview.entries
        .filter((entry) => !entry.supported || entry.issues.length > 0)
        .map((entry) => entry.name),
      providers,
    };
  }

  async function revokeCredential(
    ownerId: string,
    variableName: string,
    input: { confirmation: string },
  ): Promise<void> {
    const name = variableName.trim();
    if (!CREDENTIAL_VARIABLE_BY_NAME.has(name)) {
      throw new ValidationError('That credential variable is not supported.');
    }
    if (input.confirmation !== name) {
      await audit({
        operation: 'revoke',
        outcome: 'denied',
        variableName: name,
        providerId: CREDENTIAL_VARIABLE_BY_NAME.get(name)?.providerId ?? null,
        detail: { reason: 'confirmation_mismatch' },
      });
      throw new ValidationError('Type the exact variable name to confirm revocation.');
    }
    const row = repository.findActive(ownerId, name, deploymentScope());
    if (!row) throw new NotFoundError('That credential is not stored in the vault.');
    const revokedAt = now();
    repository.revoke(ownerId, row.id, revokedAt);
    repository.recordEvent({
      id: generateId(),
      ownerId,
      credentialId: row.id,
      batchId: null,
      providerId: row.provider_id,
      variableName: name,
      operation: 'revoke',
      outcome: 'success',
      actor: 'owner',
      requestId: null,
      detail: { scope: row.scope },
      createdAt: revokedAt,
    });
    await publish(WATERFLOW_TOPICS.credentialRevoked, {
      providerId: row.provider_id,
      variableName: name,
      scope: row.scope,
    });
    await publish(WATERFLOW_TOPICS.providerConfigurationChanged, {
      providers: [row.provider_id],
      scope: row.scope,
    });
    await audit({
      operation: 'revoke',
      outcome: 'success',
      variableName: name,
      providerId: row.provider_id,
      detail: { scope: row.scope },
    });
  }

  function providerHealth(ownerId: string): Promise<ProviderHealth[]> {
    const scope = deploymentScope();
    const rows = new Map(
      repository
        .list(ownerId, false)
        .filter((row) => row.scope === scope)
        .map((row) => [row.variable_name, row]),
    );
    const key = encryptionKey();

    return Promise.resolve(
      VAULT_PROVIDERS.map((provider) => {
        const allNames = [...provider.requiredCredentials, ...provider.optionalCredentials];
        const values: Array<{ name: string; value: string }> = [];
        const configuredCredentials: string[] = [];
        const environmentManaged: string[] = [];
        const vaultManaged: string[] = [];
        const overriddenByEnvironment: string[] = [];
        const missingCredentials: string[] = [];

        for (const name of allNames) {
          const resolved = resolveForService(ownerId, name, scope);
          if (resolved) {
            values.push({ name, value: resolved.value });
            configuredCredentials.push(name);
            if (resolved.source === 'environment') environmentManaged.push(name);
            else vaultManaged.push(name);
          } else if (provider.requiredCredentials.includes(name)) {
            missingCredentials.push(name);
          }
          if (rows.has(name) && process.env[name]?.trim()) overriddenByEnvironment.push(name);
        }

        const configured = missingCredentials.length === 0;
        const fingerprint = fingerprintValues(key, values);
        const validation = repository.getValidation(ownerId, provider.id);
        const validationStale =
          validation?.state === 'VALIDATING' &&
          Date.now() - Date.parse(validation.checked_at) > 120_000;
        const validationCurrent = Boolean(
          validation && !validationStale && validation.credential_fingerprint === fingerprint,
        );
        const state: ProviderHealthState = !configured
          ? 'NOT_CONFIGURED'
          : validationCurrent && validation
            ? validation.state
            : 'CONFIGURED';
        const verified = configured && validationCurrent && validation?.verified === 1;
        const detail = !configured
          ? `Missing required credential${missingCredentials.length === 1 ? '' : 's'}: ${missingCredentials.join(', ')}.`
          : !validation
            ? 'Credentials are stored or present. A live validation has not run.'
            : validationStale
              ? 'The previous validation was interrupted before it completed. Validate the provider again.'
              : !validationCurrent
                ? 'Credentials changed since the last validation. Validate the provider again.'
                : validation.detail;

        return {
          providerId: provider.id,
          name: provider.name,
          category: provider.category,
          adapterState: provider.adapterState,
          adapterNote: provider.adapterNote,
          validationMethod: provider.validation,
          state,
          configured,
          verified,
          usable:
            verified && provider.adapterState === 'implemented' && provider.id !== 'google-oauth',
          detail,
          errorCode: validationCurrent ? (validation?.error_code ?? null) : null,
          checkedAt: validation?.checked_at ?? null,
          lastVerifiedAt: validation?.last_success_at ?? null,
          latencyMs: validationCurrent ? (validation?.latency_ms ?? null) : null,
          requiredCredentials: provider.requiredCredentials,
          optionalCredentials: provider.optionalCredentials,
          missingCredentials,
          configuredCredentials,
          environmentManaged,
          vaultManaged,
          overriddenByEnvironment,
          capabilities: provider.capabilities,
          documentationUrl: provider.documentationUrl,
          restartRequired: environmentManaged.length > 0,
        } satisfies ProviderHealth;
      }),
    );
  }

  async function runValidator(
    provider: VaultProviderDefinition,
    ownerId: string,
  ): Promise<ValidationOutcome> {
    const injected = options.validators?.[provider.validation];
    if (injected) return injected();
    const started = Date.now();

    if (provider.validation === 'gemini') {
      try {
        const { getDefaultProvider } = await import('@/lib/modules/intelligence');
        const result = await getDefaultProvider().verify();
        return {
          state: result.status.state === 'connected' ? 'VERIFIED' : 'DEGRADED',
          verified: result.status.state === 'connected',
          detail: result.status.detail,
          errorCode: result.status.state === 'connected' ? null : result.status.state,
          latencyMs: result.latencyMs,
        };
      } catch (error) {
        const code =
          typeof error === 'object' && error !== null && 'code' in error
            ? String(error.code)
            : null;
        return {
          state: stateFromCode(code),
          verified: false,
          detail: safeErrorDetail(error),
          errorCode: code,
          latencyMs: Date.now() - started,
        };
      }
    }

    if (provider.validation === 'google_oauth') {
      try {
        const { verifyGoogleOAuthConfiguration } = await import('@/lib/modules/google');
        const result = await verifyGoogleOAuthConfiguration();
        return {
          state: result.verified
            ? 'VERIFIED'
            : result.status === 'invalid'
              ? 'AUTH_FAILED'
              : 'DEGRADED',
          verified: result.verified,
          detail: result.detail,
          errorCode: result.lastErrorCode,
          latencyMs: Date.now() - started,
        };
      } catch (error) {
        return {
          state: 'PROVIDER_UNAVAILABLE',
          verified: false,
          detail: safeErrorDetail(error),
          errorCode: 'validation_failed',
          latencyMs: Date.now() - started,
        };
      }
    }

    if (provider.validation === 'tavily') {
      try {
        const { createTavilySearchProvider } = await import('@/lib/modules/research/providers');
        const key = resolveForService(ownerId, 'TAVILY_API_KEY')?.value;
        if (!key) {
          return {
            state: 'NOT_CONFIGURED',
            verified: false,
            detail: 'TAVILY_API_KEY is not configured.',
            errorCode: 'unconfigured',
            latencyMs: Date.now() - started,
          };
        }
        const status = await createTavilySearchProvider({ apiKey: key }).verify();
        return {
          state: status.verified
            ? 'VERIFIED'
            : status.state === 'degraded'
              ? 'DEGRADED'
              : 'PROVIDER_UNAVAILABLE',
          verified: status.verified,
          detail: status.detail,
          errorCode: status.verified ? null : status.state,
          latencyMs: Date.now() - started,
        };
      } catch (error) {
        return {
          state: 'PROVIDER_UNAVAILABLE',
          verified: false,
          detail: safeErrorDetail(error),
          errorCode: 'validation_failed',
          latencyMs: Date.now() - started,
        };
      }
    }

    if (provider.validation === 'github_oauth') {
      const clientId = resolveForService(ownerId, 'GITHUB_CLIENT_ID')?.value;
      const clientSecret = resolveForService(ownerId, 'GITHUB_CLIENT_SECRET')?.value;
      if (!clientId || !clientSecret) {
        return {
          state: 'NOT_CONFIGURED',
          verified: false,
          detail: 'GitHub OAuth client credentials are not configured.',
          errorCode: 'unconfigured',
          latencyMs: Date.now() - started,
        };
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      try {
        const response = await fetcher('https://github.com/login/oauth/access_token', {
          method: 'POST',
          headers: {
            accept: 'application/json',
            'content-type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams({
            client_id: clientId,
            client_secret: clientSecret,
            code: 'a-e-configuration-probe',
          }),
          signal: controller.signal,
        });
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        const errorCode = payload.error ?? (response.status === 401 ? 'invalid_client' : 'unknown');
        if (errorCode === 'bad_verification_code') {
          return {
            state: 'VERIFIED',
            verified: true,
            detail:
              'GitHub accepted the OAuth client credentials. User consent is still required, and no GitHub data adapter is installed.',
            errorCode: null,
            latencyMs: Date.now() - started,
          };
        }
        if (errorCode === 'invalid_client' || response.status === 401) {
          return {
            state: 'AUTH_FAILED',
            verified: false,
            detail: 'GitHub rejected the OAuth client ID or secret.',
            errorCode,
            latencyMs: Date.now() - started,
          };
        }
        return {
          state: 'DEGRADED',
          verified: false,
          detail: `GitHub returned "${errorCode}". The credentials remain unverified.`,
          errorCode,
          latencyMs: Date.now() - started,
        };
      } catch {
        return {
          state: 'PROVIDER_UNAVAILABLE',
          verified: false,
          detail: 'GitHub could not be reached. The credentials remain stored but unverified.',
          errorCode: 'network_error',
          latencyMs: Date.now() - started,
        };
      } finally {
        clearTimeout(timer);
      }
    }

    if (provider.validation === 'cloudflare') {
      const token = resolveForService(ownerId, 'CLOUDFLARE_API_TOKEN')?.value;
      if (!token) {
        return {
          state: 'NOT_CONFIGURED',
          verified: false,
          detail: 'CLOUDFLARE_API_TOKEN is not configured.',
          errorCode: 'unconfigured',
          latencyMs: Date.now() - started,
        };
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      try {
        const response = await fetcher('https://api.cloudflare.com/client/v4/user/tokens/verify', {
          method: 'GET',
          headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
          signal: controller.signal,
        });
        if (response.status === 401 || response.status === 403) {
          return {
            state: 'AUTH_FAILED',
            verified: false,
            detail: 'Cloudflare rejected the API token.',
            errorCode: 'authentication_failed',
            latencyMs: Date.now() - started,
          };
        }
        if (!response.ok) {
          return {
            state: 'PROVIDER_UNAVAILABLE',
            verified: false,
            detail: `Cloudflare returned HTTP ${response.status}.`,
            errorCode: 'provider_unavailable',
            latencyMs: Date.now() - started,
          };
        }
        const payload = (await response.json().catch(() => ({}))) as {
          success?: boolean;
          result?: { status?: string };
        };
        if (payload.success === true && payload.result?.status === 'active') {
          return {
            state: 'VERIFIED',
            verified: true,
            detail:
              'Cloudflare verified the API token. No Cloudflare capability adapter is installed.',
            errorCode: null,
            latencyMs: Date.now() - started,
          };
        }
        return {
          state: 'DEGRADED',
          verified: false,
          detail: 'Cloudflare returned a response that did not confirm an active token.',
          errorCode: 'invalid_response',
          latencyMs: Date.now() - started,
        };
      } catch {
        return {
          state: 'PROVIDER_UNAVAILABLE',
          verified: false,
          detail: 'Cloudflare could not be reached. The token remains stored but unverified.',
          errorCode: 'network_error',
          latencyMs: Date.now() - started,
        };
      } finally {
        clearTimeout(timer);
      }
    }

    if (provider.validation === 'google_maps') {
      try {
        const { getGoogleDigitalService } = await import('@/lib/modules/google-digital');
        const result = await getGoogleDigitalService().verify(ownerId, 'maps');
        return {
          state: result.verified ? 'VERIFIED' : 'AUTH_FAILED',
          verified: result.verified,
          detail: result.detail,
          errorCode: result.verified ? null : 'authentication_failed',
          latencyMs: Date.now() - started,
        };
      } catch (error) {
        return {
          state: 'PROVIDER_UNAVAILABLE',
          verified: false,
          detail: safeErrorDetail(error),
          errorCode: 'validation_failed',
          latencyMs: Date.now() - started,
        };
      }
    }

    return {
      state: 'CONFIGURED',
      verified: false,
      detail:
        'Credentials are stored. This provider has no live validation endpoint configured, so it remains unverified.',
      errorCode: null,
      latencyMs: 0,
    };
  }

  async function validateProvider(ownerId: string, providerId: string): Promise<ProviderHealth> {
    const provider = VAULT_PROVIDER_BY_ID.get(providerId);
    if (!provider) throw new NotFoundError('Unknown credential provider.');
    const before = (await providerHealth(ownerId)).find((entry) => entry.providerId === providerId);
    if (!before) throw new NotFoundError('Provider health is unavailable.');
    if (!before.configured) return before;

    const key = encryptionKey();
    const values: Array<{ name: string; value: string }> = [];
    for (const name of [...provider.requiredCredentials, ...provider.optionalCredentials]) {
      const resolved = resolveForService(ownerId, name);
      if (resolved) values.push({ name, value: resolved.value });
    }
    const fingerprint = fingerprintValues(key, values);
    const previous = repository.getValidation(ownerId, providerId);
    const checkedAt = now();
    repository.saveValidation({
      id: previous?.id ?? generateId(),
      ownerId,
      providerId,
      state: 'VALIDATING',
      verified: false,
      detail: 'A bounded live validation is in progress.',
      errorCode: null,
      latencyMs: null,
      credentialFingerprint: fingerprint,
      checkedAt,
      lastSuccessAt: previous?.last_success_at ?? null,
      metadata: {},
    });
    await publish(WATERFLOW_TOPICS.credentialValidationStarted, {
      providerId,
      validationMethod: provider.validation,
    });

    let outcome: ValidationOutcome;
    try {
      outcome = await runValidator(provider, ownerId);
    } catch (error) {
      logger.warn('vault.provider_validation_failed', { providerId, error });
      outcome = {
        state: 'PROVIDER_UNAVAILABLE',
        verified: false,
        detail: safeErrorDetail(error),
        errorCode: 'validation_failed',
        latencyMs: null,
      };
    }

    const completedAt = now();
    repository.saveValidation({
      id: previous?.id ?? generateId(),
      ownerId,
      providerId,
      state: outcome.state,
      verified: outcome.verified,
      detail: outcome.detail,
      errorCode: outcome.errorCode,
      latencyMs: outcome.latencyMs,
      credentialFingerprint: fingerprint,
      checkedAt: completedAt,
      lastSuccessAt: outcome.verified ? completedAt : (previous?.last_success_at ?? null),
      metadata: outcome.metadata ?? {},
    });
    repository.recordEvent({
      id: generateId(),
      ownerId,
      credentialId: null,
      batchId: null,
      providerId,
      variableName: provider.requiredCredentials.join(','),
      operation: 'validate',
      outcome: outcome.verified ? 'success' : 'failure',
      actor: 'owner',
      requestId: null,
      detail: {
        state: outcome.state,
        errorCode: outcome.errorCode,
        latencyMs: outcome.latencyMs,
      },
      createdAt: completedAt,
    });
    await publish(
      outcome.verified
        ? WATERFLOW_TOPICS.credentialValidationCompleted
        : WATERFLOW_TOPICS.credentialValidationFailed,
      {
        providerId,
        state: outcome.state,
        errorCode: outcome.errorCode,
        latencyMs: outcome.latencyMs,
      },
    );
    await publish(
      outcome.verified ? WATERFLOW_TOPICS.providerActivated : WATERFLOW_TOPICS.providerDeactivated,
      { providerId, state: outcome.state },
    );
    await audit({
      operation: 'validate',
      outcome: outcome.verified ? 'success' : 'failure',
      variableName: provider.requiredCredentials.join(','),
      providerId,
      detail: { state: outcome.state, errorCode: outcome.errorCode },
    });

    const after = (await providerHealth(ownerId)).find((entry) => entry.providerId === providerId);
    if (!after) throw new NotFoundError('Provider health is unavailable.');
    return after;
  }

  function environmentStatus(ownerId: string): Promise<VaultEnvironmentStatus> {
    const scope = deploymentScope();
    const stored = new Set(
      repository
        .list(ownerId, false)
        .filter((row) => row.scope === scope)
        .map((row) => row.variable_name),
    );
    return Promise.resolve(applyVaultPresence(readVaultEnvironmentStatus(), stored));
  }

  return {
    status,
    listCredentials,
    previewImport,
    importCredentials,
    revokeCredential,
    providerHealth,
    validateProvider,
    environmentStatus,
    resolveCredential: (ownerId, name) =>
      Promise.resolve(resolveForService(ownerId, name)?.value ?? null),
    credentialRevision: (ownerId, name) =>
      Promise.resolve(resolveForService(ownerId, name)?.revision ?? 0),
  };
}

let service: VaultService | null = null;

export function getVaultService(): VaultService {
  service ??= createVaultService();
  return service;
}

export function resetVaultServiceForTests(): void {
  service = null;
}

export function vaultProviderCount(): number {
  return VAULT_PROVIDERS.length;
}

export function credentialVariableCount(): number {
  return CREDENTIAL_VARIABLES.length;
}

export function variableDefinition(name: string) {
  return CREDENTIAL_VARIABLE_BY_NAME.get(name) ?? null;
}

export function providerDefinitions(): readonly VaultProviderDefinition[] {
  return VAULT_PROVIDERS;
}

export function providerVariableNames(providerId: string): string[] {
  return variablesForProvider(providerId).map((entry) => entry.name);
}
