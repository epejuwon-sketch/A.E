'use client';

import { useMemo, useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import type {
  CredentialImportPreview,
  CredentialImportResult,
  ProviderHealth,
  VaultCredentialMetadata,
  VaultEnvironmentStatus,
  VaultStatus,
} from '@/lib/modules/vault/types';
import { StatusPill, type StatusTone } from '@/components/ui/StatusPill';

interface Props {
  initialStatus: VaultStatus;
  initialCredentials: VaultCredentialMetadata[];
  initialProviders: ProviderHealth[];
  initialEnvironment: VaultEnvironmentStatus;
}

interface VaultPayload {
  status: VaultStatus;
  credentials: VaultCredentialMetadata[];
  providers: ProviderHealth[];
  environment: VaultEnvironmentStatus;
}

function toneForState(state: ProviderHealth['state']): StatusTone {
  if (state === 'VERIFIED') return 'positive';
  if (state === 'AUTH_FAILED' || state === 'PROVIDER_UNAVAILABLE') return 'danger';
  if (state === 'CONFIGURED' || state === 'DEGRADED' || state === 'VALIDATING') return 'warning';
  return 'neutral';
}

function stateLabel(state: ProviderHealth['state']): string {
  return state.replaceAll('_', ' ');
}

function sourceLabel(source: VaultCredentialMetadata['source']): string {
  if (source === 'env_file') return '.env import';
  if (source === 'txt_file') return '.txt import';
  if (source === 'manual') return 'manual entry';
  return 'pasted';
}

function formatDate(value: string | null): string {
  if (!value) return 'never';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
}

export function CredentialManager({
  initialStatus,
  initialCredentials,
  initialProviders,
  initialEnvironment,
}: Props) {
  const [status, setStatus] = useState(initialStatus);
  const maxFileBytes = status.maxImportBytes;
  const [credentials, setCredentials] = useState(initialCredentials);
  const [providers, setProviders] = useState(initialProviders);
  const [environment, setEnvironment] = useState(initialEnvironment);
  const [content, setContent] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [preview, setPreview] = useState<CredentialImportPreview | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [revokeConfirmation, setRevokeConfirmation] = useState('');

  const importable = useMemo(
    () =>
      (preview?.entries ?? []).filter(
        (entry) => entry.supported && entry.issues.length === 0 && !entry.duplicateInFile,
      ),
    [preview],
  );
  const replacements = useMemo(
    () =>
      (preview?.entries ?? [])
        .filter((entry) => selected.includes(entry.name) && entry.willReplace)
        .map((entry) => entry.name)
        .sort(),
    [preview, selected],
  );
  const selectedValid = selected.filter((name) => importable.some((entry) => entry.name === name));
  const activeCredentials = credentials.filter((entry) => entry.status === 'active');

  async function refresh(): Promise<void> {
    const payload = await api.get<VaultPayload>('/api/vault/credentials');
    setStatus(payload.status);
    setCredentials(payload.credentials);
    setProviders(payload.providers);
    setEnvironment(payload.environment);
  }

  function clearImport(): void {
    setContent('');
    setFileName(null);
    setPreview(null);
    setSelected([]);
    setConfirmReplace(false);
  }

  async function readFile(event: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    if (!file) return;
    setError(null);
    setMessage(null);
    if (!/\.(env|txt)$/i.test(file.name)) {
      setError('Only .env and .txt credential files are supported.');
      event.target.value = '';
      return;
    }
    if (file.size > maxFileBytes) {
      setError(`The file is larger than the ${maxFileBytes}-byte import limit.`);
      event.target.value = '';
      return;
    }
    try {
      const text = await file.text();
      setContent(text);
      setFileName(file.name);
      setPreview(null);
      setSelected([]);
      setConfirmReplace(false);
    } catch {
      setError('The selected file could not be read.');
    }
  }

  async function runPreview(): Promise<void> {
    if (!content.trim()) {
      setError('Paste or select a credential file first.');
      return;
    }
    setPending('preview');
    setError(null);
    setMessage(null);
    try {
      const result = await api.post<{ preview: CredentialImportPreview }>(
        '/api/vault/credentials/preview',
        { content, fileName, format: fileName ? undefined : 'paste' },
      );
      setPreview(result.preview);
      setSelected(
        result.preview.entries
          .filter((entry) => entry.supported && entry.issues.length === 0 && !entry.duplicateInFile)
          .map((entry) => entry.name),
      );
      setConfirmReplace(false);
      setMessage(
        `Detected ${result.preview.entries.length} variable${result.preview.entries.length === 1 ? '' : 's'} · ${result.preview.importable} importable · ${result.preview.replacements} replacement${result.preview.replacements === 1 ? '' : 's'}.`,
      );
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The import preview failed.');
    } finally {
      setPending(null);
    }
  }

  async function importSelected(): Promise<void> {
    if (!preview) return;
    if (selectedValid.length === 0) {
      setError('Select at least one importable credential.');
      return;
    }
    if (replacements.length > 0 && !confirmReplace) {
      setError('Confirm the exact credentials being replaced before importing.');
      return;
    }
    setPending('import');
    setError(null);
    setMessage(null);
    try {
      const result = await api.post<{ result: CredentialImportResult }>(
        '/api/vault/credentials/import',
        {
          content,
          fileName,
          format: fileName ? undefined : 'paste',
          selected: selectedValid,
          confirmReplace: replacements.length > 0 ? confirmReplace : false,
          confirmReplacements: replacements,
        },
      );
      await refresh();
      clearImport();
      setMessage(
        `Imported ${result.result.imported.length} credential${result.result.imported.length === 1 ? '' : 's'}${
          result.result.replaced.length > 0 ? ` and replaced ${result.result.replaced.length}` : ''
        }. Validate each provider before relying on it.`,
      );
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The credentials were not imported.');
    } finally {
      setPending(null);
    }
  }

  async function validateProvider(providerId: string): Promise<void> {
    setPending(`validate:${providerId}`);
    setError(null);
    setMessage(null);
    try {
      const result = await api.post<{ provider: ProviderHealth }>(
        `/api/vault/providers/${encodeURIComponent(providerId)}/validate`,
      );
      await refresh();
      setMessage(`${result.provider.name}: ${result.provider.state}. ${result.provider.detail}`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Validation could not run.');
    } finally {
      setPending(null);
    }
  }

  async function revokeCredential(name: string): Promise<void> {
    setPending(`revoke:${name}`);
    setError(null);
    setMessage(null);
    try {
      await api.post(`/api/vault/credentials/${encodeURIComponent(name)}/revoke`, {
        confirmation: revokeConfirmation,
      });
      setRevoking(null);
      setRevokeConfirmation('');
      await refresh();
      setMessage(
        `${name} was revoked. Dependent capabilities remain blocked until configured again.`,
      );
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The credential was not revoked.');
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="ae-vault">
      {message ? <p className="ae-form-success">{message}</p> : null}
      {error ? (
        <p className="ae-form-error" role="alert">
          {error}
        </p>
      ) : null}

      <section className="ae-card ae-vault__summary" aria-labelledby="vault-summary">
        <div>
          <span className="ae-eyebrow">Encrypted at rest</span>
          <h2 className="ae-card__title" id="vault-summary">
            One credential file, honest provider states
          </h2>
          <p className="ae-card__body">
            Import only the providers you use. A E stores values with AES-256-GCM and never returns
            a secret to the browser after import. A saved credential is not a verified connection.
          </p>
        </div>
        <div className="ae-vault__summary-grid">
          <div>
            <span className="ae-vault__metric">{status.activeCredentials}</span>
            <span className="ae-vault__metric-label">active credentials</span>
          </div>
          <div>
            <span className="ae-vault__metric">{status.providersConfigured}</span>
            <span className="ae-vault__metric-label">configured providers</span>
          </div>
          <div>
            <span className="ae-vault__metric">{status.providersVerified}</span>
            <span className="ae-vault__metric-label">verified providers</span>
          </div>
          <div>
            <span className="ae-vault__metric">{environment.scope}</span>
            <span className="ae-vault__metric-label">active scope</span>
          </div>
        </div>
        <p className="ae-fineprint">{status.detail}</p>
      </section>

      <section className="ae-section" aria-labelledby="vault-import">
        <h2 className="ae-section__title" id="vault-import">
          Import credentials
        </h2>
        <div className="ae-card ae-vault__import">
          <div className="ae-vault__import-grid">
            <label className="ae-field">
              <span className="ae-field__label">Upload .env or .txt</span>
              <input
                className="ae-input ae-vault__file"
                type="file"
                accept=".env,.txt,text/plain"
                onChange={(event) => void readFile(event)}
                disabled={pending !== null}
              />
              <span className="ae-fineprint">
                Parsed locally in the server request. The file is never executed. Maximum{' '}
                {Math.round(status.maxImportBytes / 1024)} KB.
              </span>
            </label>
            <label className="ae-field ae-field--grow">
              <span className="ae-field__label">Or paste KEY=value assignments</span>
              <textarea
                className="ae-input ae-vault__textarea"
                value={content}
                onChange={(event) => {
                  setContent(event.target.value);
                  setFileName(null);
                  setPreview(null);
                  setSelected([]);
                  setConfirmReplace(false);
                }}
                placeholder={
                  'GEMINI_API_KEY=...\nGOOGLE_OAUTH_CLIENT_ID=...\nGOOGLE_OAUTH_CLIENT_SECRET=...'
                }
                spellCheck={false}
                autoCapitalize="none"
                rows={8}
              />
            </label>
          </div>
          <div className="ae-card__footer">
            <button
              type="button"
              className="ae-button ae-button--primary"
              onClick={() => void runPreview()}
              disabled={pending !== null || !content.trim()}
            >
              {pending === 'preview' ? 'Reading…' : 'Preview detected variables'}
            </button>
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--quiet"
              onClick={clearImport}
              disabled={pending !== null || (!content && !preview)}
            >
              Clear
            </button>
            {fileName ? <span className="ae-fineprint">Selected: {fileName}</span> : null}
          </div>
        </div>

        {preview ? (
          <div className="ae-card ae-card--flush ae-vault__preview" aria-live="polite">
            <div className="ae-card__head ae-vault__preview-head">
              <div>
                <h3 className="ae-card__title">Detected variables</h3>
                <p className="ae-card__body">
                  Nothing is stored until you import. Values are masked here and are not returned by
                  the credential list API.
                </p>
              </div>
              <StatusPill
                tone={
                  preview.errors.length > 0
                    ? 'danger'
                    : preview.requiresConfirmation
                      ? 'warning'
                      : 'positive'
                }
              >
                {preview.importable} importable
              </StatusPill>
            </div>
            {preview.errors.length > 0 ? (
              <div className="ae-alert ae-alert--warning ae-vault__alerts" role="alert">
                <strong>Import issues</strong>
                <ul>
                  {preview.errors.map((entry) => (
                    <li key={entry}>{entry}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {preview.warnings.length > 0 ? (
              <div className="ae-vault__alerts">
                <strong>Warnings</strong>
                <ul>
                  {preview.warnings.map((entry) => (
                    <li key={entry}>{entry}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className="ae-vault__preview-list">
              {preview.entries.map((entry) => {
                const selectable =
                  entry.supported && entry.issues.length === 0 && !entry.duplicateInFile;
                return (
                  <label
                    className={`ae-vault__preview-item${selectable ? '' : ' ae-vault__preview-item--blocked'}`}
                    key={`${entry.name}:${entry.line}`}
                  >
                    <input
                      type="checkbox"
                      checked={selected.includes(entry.name)}
                      disabled={!selectable || pending !== null}
                      onChange={(event) =>
                        setSelected((current) =>
                          event.target.checked
                            ? [...new Set([...current, entry.name])]
                            : current.filter((name) => name !== entry.name),
                        )
                      }
                    />
                    <span className="ae-vault__preview-main">
                      <span className="ae-vault__variable">{entry.name}</span>
                      <span className="ae-fineprint">
                        {entry.providerName} · {entry.label} · line {entry.line} ·{' '}
                        {entry.valueLength} characters
                      </span>
                      <span className="ae-vault__masked">{entry.maskedValue}</span>
                      {entry.issues.map((issue) => (
                        <span className="ae-vault__issue" key={issue}>
                          {issue}
                        </span>
                      ))}
                      {entry.warnings.map((warning) => (
                        <span className="ae-vault__warning" key={warning}>
                          {warning}
                        </span>
                      ))}
                    </span>
                    <span className="ae-vault__preview-badges">
                      {entry.willReplace ? (
                        <StatusPill tone="warning">replaces stored</StatusPill>
                      ) : null}
                      {entry.duplicateInFile ? (
                        <StatusPill tone="danger">duplicate</StatusPill>
                      ) : null}
                      {!entry.supported ? (
                        <StatusPill tone="neutral">unsupported</StatusPill>
                      ) : null}
                      {entry.matchesExistingValue ? (
                        <StatusPill tone="neutral">same value</StatusPill>
                      ) : null}
                    </span>
                  </label>
                );
              })}
            </div>
            <div className="ae-vault__import-actions">
              {replacements.length > 0 ? (
                <label className="ae-check ae-vault__confirm">
                  <input
                    type="checkbox"
                    checked={confirmReplace}
                    onChange={(event) => setConfirmReplace(event.target.checked)}
                  />
                  <span>
                    I understand {replacements.length} stored credential
                    {replacements.length === 1 ? '' : 's'} will be replaced:{' '}
                    <strong>{replacements.join(', ')}</strong>.
                  </span>
                </label>
              ) : null}
              <div className="ae-card__footer">
                <button
                  type="button"
                  className="ae-button ae-button--primary"
                  onClick={() => void importSelected()}
                  disabled={
                    pending !== null ||
                    selectedValid.length === 0 ||
                    (replacements.length > 0 && !confirmReplace)
                  }
                >
                  {pending === 'import' ? 'Importing…' : `Import ${selectedValid.length} selected`}
                </button>
                <span className="ae-fineprint">
                  Unselected and unsupported variables are never stored.
                </span>
              </div>
            </div>
          </div>
        ) : null}
      </section>

      <section className="ae-section" aria-labelledby="vault-providers">
        <h2 className="ae-section__title" id="vault-providers">
          Provider health
        </h2>
        <p className="ae-fineprint">
          NOT_CONFIGURED → CONFIGURED → VALIDATING → VERIFIED. AUTH_FAILED, PROVIDER_UNAVAILABLE and
          DEGRADED are real outcomes, not warnings to hide.
        </p>
        <div className="ae-vault__providers">
          {providers.map((provider) => (
            <article className="ae-card ae-vault__provider" key={provider.providerId}>
              <div className="ae-vault__provider-head">
                <div>
                  <h3 className="ae-card__title">{provider.name}</h3>
                  <p className="ae-card__body">{provider.adapterNote}</p>
                </div>
                <StatusPill tone={toneForState(provider.state)} title={provider.detail}>
                  {stateLabel(provider.state)}
                </StatusPill>
              </div>
              <div className="ae-vault__provider-meta">
                <span>
                  <strong>Required</strong> {provider.requiredCredentials.join(', ')}
                </span>
                <span>
                  <strong>Last checked</strong> {formatDate(provider.checkedAt)}
                </span>
                <span>
                  <strong>Last verified</strong> {formatDate(provider.lastVerifiedAt)}
                </span>
                <span>
                  <strong>Adapter</strong> {provider.adapterState.replaceAll('_', ' ')}
                </span>
              </div>
              <p className="ae-fineprint">{provider.detail}</p>
              {provider.missingCredentials.length > 0 ? (
                <p className="ae-vault__issue">Missing: {provider.missingCredentials.join(', ')}</p>
              ) : null}
              {provider.overriddenByEnvironment.length > 0 ? (
                <p className="ae-vault__warning">
                  Server environment overrides: {provider.overriddenByEnvironment.join(', ')}.
                  Restart is required to change those values.
                </p>
              ) : null}
              {provider.capabilities.length > 0 ? (
                <div className="ae-vault__capabilities">
                  {provider.capabilities.map((capability) => (
                    <span className="ae-pill ae-pill--neutral" key={capability}>
                      {capability}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="ae-fineprint">
                  No capability adapter is activated for this credential set.
                </p>
              )}
              <div className="ae-card__footer">
                <button
                  type="button"
                  className="ae-button ae-button--sm"
                  onClick={() => void validateProvider(provider.providerId)}
                  disabled={
                    pending !== null ||
                    !provider.configured ||
                    provider.validationMethod === 'configuration_only'
                  }
                >
                  {pending === `validate:${provider.providerId}`
                    ? 'Validating…'
                    : 'Validate provider'}
                </button>
                {provider.validationMethod === 'configuration_only' ? (
                  <span className="ae-fineprint">
                    No live validation endpoint is configured; this provider remains unverified.
                  </span>
                ) : null}
                {provider.documentationUrl ? (
                  <a
                    className="ae-button ae-button--sm ae-button--quiet"
                    href={provider.documentationUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Provider docs
                  </a>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="ae-section" aria-labelledby="vault-stored">
        <h2 className="ae-section__title" id="vault-stored">
          Stored credentials
        </h2>
        <p className="ae-fineprint">
          {activeCredentials.length} active. Values are masked. Revocation requires typing the exact
          variable name.
        </p>
        {credentials.length === 0 ? (
          <div className="ae-card">
            <p className="ae-card__body">No credentials are stored in this scope.</p>
          </div>
        ) : (
          <div className="ae-vault__stored">
            {credentials.map((entry) => (
              <article className="ae-card ae-vault__credential" key={entry.id}>
                <div className="ae-vault__credential-head">
                  <div>
                    <span className="ae-vault__variable">{entry.variableName}</span>
                    <span className="ae-fineprint">
                      {entry.providerName} · {entry.label}
                    </span>
                  </div>
                  <StatusPill
                    tone={
                      entry.status === 'active'
                        ? entry.unreadable
                          ? 'danger'
                          : 'positive'
                        : 'neutral'
                    }
                  >
                    {entry.unreadable ? 'unreadable' : entry.status}
                  </StatusPill>
                </div>
                <div className="ae-vault__credential-meta">
                  <span>
                    <strong>Value</strong> {entry.maskedHint}
                  </span>
                  <span>
                    <strong>Source</strong> {sourceLabel(entry.source)}
                  </span>
                  <span>
                    <strong>Revision</strong> {entry.revision}
                  </span>
                  <span>
                    <strong>Updated</strong> {formatDate(entry.updatedAt)}
                  </span>
                </div>
                {entry.overriddenByEnvironment ? (
                  <p className="ae-vault__warning">
                    The server environment overrides this stored value.
                  </p>
                ) : null}
                {entry.unreadable ? (
                  <p className="ae-vault__issue">
                    The current encryption key cannot read this record. Re-import it after restoring
                    the correct key.
                  </p>
                ) : null}
                {entry.status === 'active' ? (
                  revoking === entry.variableName ? (
                    <div className="ae-vault__revoke">
                      <label className="ae-field">
                        <span className="ae-field__label">
                          Type {entry.variableName} to confirm revocation
                        </span>
                        <input
                          className="ae-input"
                          value={revokeConfirmation}
                          onChange={(event) => setRevokeConfirmation(event.target.value)}
                          autoCapitalize="characters"
                          spellCheck={false}
                        />
                      </label>
                      <div className="ae-card__footer">
                        <button
                          type="button"
                          className="ae-button ae-button--danger"
                          onClick={() => void revokeCredential(entry.variableName)}
                          disabled={pending !== null || revokeConfirmation !== entry.variableName}
                        >
                          {pending === `revoke:${entry.variableName}`
                            ? 'Revoking…'
                            : 'Confirm revoke'}
                        </button>
                        <button
                          type="button"
                          className="ae-button ae-button--sm ae-button--quiet"
                          onClick={() => {
                            setRevoking(null);
                            setRevokeConfirmation('');
                          }}
                          disabled={pending !== null}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="ae-card__footer">
                      <button
                        type="button"
                        className="ae-button ae-button--sm ae-button--danger"
                        onClick={() => {
                          setRevoking(entry.variableName);
                          setRevokeConfirmation('');
                        }}
                        disabled={pending !== null}
                      >
                        Revoke credential
                      </button>
                    </div>
                  )
                ) : null}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="ae-section" aria-labelledby="vault-environment">
        <h2 className="ae-section__title" id="vault-environment">
          Environment configuration
        </h2>
        <div className="ae-card ae-card--flush">
          <div className="ae-rows">
            <div className="ae-row">
              <span className="ae-row__label">Scope</span>
              <span className="ae-row__value">
                {environment.scope} · {environment.nodeEnv}
              </span>
            </div>
            <div className="ae-row">
              <span className="ae-row__label">Deployment target</span>
              <span className="ae-row__value">
                {environment.deploymentTarget ?? 'not detected'}
              </span>
            </div>
            <div className="ae-row">
              <span className="ae-row__label">Encryption key</span>
              <span className="ae-row__value">
                <StatusPill tone={environment.encryptionConfigured ? 'positive' : 'danger'}>
                  {environment.encryptionConfigured ? 'configured' : 'missing'}
                </StatusPill>
              </span>
            </div>
            <div className="ae-row">
              <span className="ae-row__label">Deployment-managed secrets</span>
              <span className="ae-row__value">
                {environment.deploymentManagedSecrets
                  ? 'yes'
                  : 'no — A E does not inject vault values into the deployment platform'}
              </span>
            </div>
          </div>
          <p className="ae-fineprint ae-vault__env-detail">{environment.detail}</p>
          {environment.persistentStorageRisk ? (
            <p className="ae-alert ae-alert--warning ae-vault__alerts" role="alert">
              {environment.persistentStorageRisk}
            </p>
          ) : null}
          {environment.applicationIssues.length > 0 ? (
            <div className="ae-vault__alerts">
              <strong>Application configuration issues</strong>
              <ul>
                {environment.applicationIssues.map((entry) => (
                  <li key={`${entry.variable}:${entry.message}`}>
                    {entry.variable}: {entry.message}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="ae-vault__env-list">
            {environment.variables.map((entry) => (
              <div className="ae-vault__env-row" key={entry.name}>
                <div>
                  <span className="ae-vault__variable">{entry.name}</span>
                  <span className="ae-fineprint">
                    {entry.kind}
                    {entry.required ? ' · required' : ''}
                  </span>
                </div>
                <div className="ae-vault__env-state">
                  <StatusPill
                    tone={
                      entry.effectiveSource === 'environment'
                        ? 'positive'
                        : entry.effectiveSource === 'vault'
                          ? 'warning'
                          : 'neutral'
                    }
                  >
                    {entry.effectiveSource === 'environment'
                      ? 'environment'
                      : entry.effectiveSource === 'vault'
                        ? 'vault'
                        : 'not configured'}
                  </StatusPill>
                  {entry.storedInVault ? <span className="ae-fineprint">vault stored</span> : null}
                  {entry.restartRequired ? (
                    <span className="ae-fineprint">restart required for env changes</span>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="ae-section" aria-labelledby="vault-discovery">
        <h2 className="ae-section__title" id="vault-discovery">
          Account discovery foundation
        </h2>
        <div className="ae-card">
          <p className="ae-card__body">
            Email-linked account discovery is not enabled. A E does not read mail for this purpose,
            does not collect passwords, and does not silently link external accounts.
          </p>
          <div className="ae-vault__discovery">
            <div>
              <StatusPill tone="neutral">DISCOVERED</StatusPill>
              <span className="ae-fineprint">
                Evidence of an email association exists. No record is collected today.
              </span>
            </div>
            <div>
              <StatusPill tone="neutral">CONNECTED</StatusPill>
              <span className="ae-fineprint">
                An official integration has been authorised. Separate consent is required.
              </span>
            </div>
            <div>
              <StatusPill tone="neutral">VERIFIED</StatusPill>
              <span className="ae-fineprint">
                An integration passed an actual connection test. No status is inferred.
              </span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
