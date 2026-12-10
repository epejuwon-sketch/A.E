'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import { GOOGLE_SERVICE_FAMILIES } from '@/lib/modules/google/catalog';
import type {
  GoogleIntegrationStatus,
  GoogleServiceConnectionState,
  GoogleServiceView,
} from '@/lib/modules/google/types';

interface Props {
  initialStatus: GoogleIntegrationStatus;
  connectedBanner?: string | null;
}

const STATE_LABELS: Record<GoogleServiceConnectionState, string> = {
  not_connected: 'Not connected',
  awaiting_consent: 'Awaiting consent',
  connected_unverified: 'Connected, unverified',
  connected: 'Connected',
  permission_insufficient: 'Permission insufficient',
  expired: 'Expired',
  revoked: 'Revoked',
  error: 'Error',
};

function stateTone(state: GoogleServiceConnectionState): 'positive' | 'warning' | 'neutral' {
  if (state === 'connected') return 'positive';
  if (
    state === 'connected_unverified' ||
    state === 'permission_insufficient' ||
    state === 'expired'
  ) {
    return 'warning';
  }
  return 'neutral';
}

function implementationLabel(service: GoogleServiceView): string {
  if (service.implementationState === 'implemented') return 'API operation implemented';
  if (service.implementationState === 'contract_only') return 'OAuth contract only';
  return 'Not implemented';
}

function scopeLabel(scope: string): string {
  if (scope === 'openid') return 'Sign-in identity';
  if (scope.includes('userinfo.email')) return 'Email address';
  if (scope.includes('userinfo.profile')) return 'Basic profile';
  return scope.split('/').filter(Boolean).at(-1) ?? scope;
}

export function GoogleIntegrationHub({ initialStatus, connectedBanner }: Props) {
  const router = useRouter();
  const [status, setStatus] = useState(initialStatus);
  const [clientId, setClientId] = useState(status.config.clientId ?? '');
  const [clientSecret, setClientSecret] = useState('');
  const [redirectUri, setRedirectUri] = useState(status.config.redirectUri ?? '');
  const [search, setSearch] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(connectedBanner ?? null);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return status.services;
    return status.services.filter((service) =>
      [service.name, service.description, service.family, ...service.requiredApis]
        .join(' ')
        .toLowerCase()
        .includes(query),
    );
  }, [search, status.services]);

  const grouped = useMemo(() => {
    const groups = new Map<string, GoogleServiceView[]>();
    for (const service of filtered) {
      const bucket = groups.get(service.family) ?? [];
      bucket.push(service);
      groups.set(service.family, bucket);
    }
    return groups;
  }, [filtered]);

  async function refresh(nextMessage?: string) {
    const result = await api.get<{ status: GoogleIntegrationStatus }>(
      '/api/integrations/google/status',
    );
    setStatus(result.status);
    setClientId(result.status.config.clientId ?? '');
    setRedirectUri(result.status.config.redirectUri ?? '');
    if (nextMessage) setMessage(nextMessage);
    router.refresh();
  }

  async function saveConfig(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending('config');
    setError(null);
    setMessage(null);
    try {
      await api.put('/api/integrations/google/config', {
        clientId,
        clientSecret,
        redirectUri,
      });
      setClientSecret('');
      await refresh('OAuth application saved. It remains unverified until Google accepts it.');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Configuration could not be saved.');
    } finally {
      setPending(null);
    }
  }

  async function verifyConfig() {
    if (pending) return;
    setPending('verify-config');
    setError(null);
    setMessage(null);
    try {
      const result = await api.post<{ verified: boolean; detail: string }>(
        '/api/integrations/google/config/verify',
      );
      await refresh(result.detail);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Verification could not run.');
    } finally {
      setPending(null);
    }
  }

  async function deleteConfig() {
    if (pending) return;
    setPending('delete-config');
    setError(null);
    try {
      await api.delete('/api/integrations/google/config');
      await refresh('Stored OAuth application credentials deleted.');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Configuration could not be deleted.');
    } finally {
      setPending(null);
    }
  }

  async function connect(service: GoogleServiceView) {
    if (pending) return;
    setPending(service.id);
    setError(null);
    setMessage(null);
    try {
      const result = await api.post<{ authorizationUrl: string }>(
        '/api/integrations/google/connect',
        { serviceId: service.id },
      );
      window.location.assign(result.authorizationUrl);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Google consent could not start.');
      setPending(null);
    }
  }

  async function verifyService(service: GoogleServiceView) {
    if (pending) return;
    setPending(service.id);
    setError(null);
    try {
      if (
        ['google-drive', 'google-docs', 'google-sheets', 'google-slides', 'google-forms'].includes(
          service.id,
        )
      ) {
        const result = await api.post<{ result: { verified: boolean; detail: string } }>(
          '/api/workspace/verify',
          { serviceId: service.id },
        );
        await refresh(result.result.detail);
        return;
      }
      await api.post(`/api/integrations/google/services/${encodeURIComponent(service.id)}/verify`);
      await refresh(`${service.name} verification completed.`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Verification failed.');
    } finally {
      setPending(null);
    }
  }

  async function disconnectService(service: GoogleServiceView) {
    if (pending) return;
    setPending(service.id);
    setError(null);
    try {
      await api.post(
        `/api/integrations/google/services/${encodeURIComponent(service.id)}/disconnect`,
      );
      await refresh(`${service.name} disconnected. Other services keep their access.`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Disconnect failed.');
    } finally {
      setPending(null);
    }
  }

  async function disconnectAccount() {
    if (pending) return;
    setPending('account');
    setError(null);
    try {
      await api.post('/api/integrations/google/disconnect');
      await refresh(
        'Google account disconnected. Stored tokens were revoked locally; remote revocation was attempted.',
      );
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Google account disconnect failed.');
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="ae-google" id="google-hub">
      <div className="ae-card ae-google__intro">
        <div>
          <span className="ae-eyebrow">Unified Google ecosystem</span>
          <h2 className="ae-card__title" style={{ marginTop: 'var(--ae-space-2)' }}>
            Google Integrations
          </h2>
          <p className="ae-card__body">
            Configure one Google OAuth application, then connect only the services you choose.
            Catalogue entries are not operational integrations until their API operation exists.
          </p>
        </div>
        <div className="ae-inline">
          <span className="ae-pill ae-pill--neutral">
            {status.counts.connected} connected · {status.counts.verified} verified
          </span>
          <span className="ae-pill ae-pill--neutral">{status.services.length} catalogued</span>
        </div>
      </div>

      {message ? <p className="ae-form-success">{message}</p> : null}
      {error ? (
        <p className="ae-form-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="ae-card ae-google__config">
        <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
          <div>
            <h3 className="ae-card__title">OAuth application</h3>
            <p className="ae-card__body">
              The Client Secret is encrypted on the server and never returned to this browser.
            </p>
          </div>
          <span
            className={`ae-pill ${
              status.config.configured
                ? status.config.status === 'verified'
                  ? 'ae-pill--positive'
                  : 'ae-pill--warning'
                : 'ae-pill--neutral'
            }`}
          >
            {status.config.configured ? status.config.status.replaceAll('_', ' ') : 'unconfigured'}
          </span>
        </div>

        {status.config.missing.length > 0 ? (
          <p className="ae-card__body">
            Missing: {status.config.missing.join(', ')}.{' '}
            {status.config.missing.includes('A_E_TOKEN_ENCRYPTION_KEY')
              ? 'Add the server encryption key before saving the Client Secret.'
              : 'Save the missing values below.'}
          </p>
        ) : null}

        <form className="ae-stack" onSubmit={saveConfig}>
          <div className="ae-owner__grid">
            <label className="ae-field">
              <span className="ae-field__label">OAuth Client ID</span>
              <input
                className="ae-input"
                value={clientId}
                onChange={(event) => setClientId(event.target.value)}
                autoCapitalize="none"
                spellCheck={false}
                required
              />
            </label>
            <label className="ae-field">
              <span className="ae-field__label">OAuth Client Secret</span>
              <input
                className="ae-input"
                type="password"
                value={clientSecret}
                onChange={(event) => setClientSecret(event.target.value)}
                autoComplete="new-password"
                placeholder={status.config.clientSecretConfigured ? 'Re-enter to replace' : ''}
                required
              />
            </label>
            <label className="ae-field">
              <span className="ae-field__label">Authorised redirect URI</span>
              <input
                className="ae-input"
                value={redirectUri}
                onChange={(event) => setRedirectUri(event.target.value)}
                spellCheck={false}
                required
              />
            </label>
          </div>
          <p className="ae-fineprint">
            Add this exact URI to the Google OAuth client. Source:{' '}
            {status.config.source.replaceAll('_', ' ')}. Secret:{' '}
            {status.config.clientSecretConfigured
              ? status.config.clientSecretMasked
              : 'not configured'}
            .
          </p>
          <div className="ae-card__footer">
            <button
              type="submit"
              className="ae-button ae-button--primary"
              disabled={pending !== null}
            >
              {pending === 'config' ? 'Saving…' : 'Save OAuth application'}
            </button>
            <button
              type="button"
              className="ae-button ae-button--sm"
              onClick={() => void verifyConfig()}
              disabled={pending !== null || !status.config.configured}
            >
              {pending === 'verify-config' ? 'Verifying…' : 'Verify with Google'}
            </button>
            {status.config.source === 'database' ? (
              <button
                type="button"
                className="ae-button ae-button--sm ae-button--danger"
                onClick={() => void deleteConfig()}
                disabled={pending !== null}
              >
                Delete stored credentials
              </button>
            ) : null}
          </div>
        </form>
      </div>

      <div className="ae-card ae-google__account">
        <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
          <div>
            <h3 className="ae-card__title">Connected Google account</h3>
            <p className="ae-card__body">
              {status.account.connected
                ? `${status.account.name ?? 'Google account'}${status.account.email ? ` · ${status.account.email}` : ''}`
                : 'No Google account is connected yet.'}
            </p>
          </div>
          {status.account.connected ? (
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--danger"
              onClick={() => void disconnectAccount()}
              disabled={pending !== null}
            >
              {pending === 'account' ? 'Disconnecting…' : 'Disconnect Google account'}
            </button>
          ) : null}
        </div>
        {status.account.connected ? (
          <div className="ae-rows">
            <div className="ae-row">
              <span className="ae-row__label">Scopes</span>
              <span className="ae-row__value ae-inline">
                {status.account.scopes.map((scope) => (
                  <span className="ae-pill ae-pill--neutral" key={scope}>
                    {scopeLabel(scope)}
                  </span>
                ))}
              </span>
            </div>
            <div className="ae-row">
              <span className="ae-row__label">Access</span>
              <span className="ae-row__value">
                {status.account.expired
                  ? 'Access token expired; refresh on use'
                  : 'Access token stored'}
                {status.account.revoked ? ' · revoked' : ''}
              </span>
            </div>
            <div className="ae-row">
              <span className="ae-row__label">Verified</span>
              <span className="ae-row__value">
                {status.account.lastVerifiedAt
                  ? new Date(status.account.lastVerifiedAt).toLocaleString()
                  : 'Account identity not reverified yet'}
              </span>
            </div>
          </div>
        ) : null}
      </div>

      <div className="ae-google__search">
        <label className="ae-field">
          <span className="ae-field__label">Search Google services</span>
          <input
            className="ae-input"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Gmail, Drive, Calendar, Cloud…"
            type="search"
          />
        </label>
      </div>

      {[...grouped.entries()].map(([family, services]) => (
        <section className="ae-section" key={family} aria-labelledby={`google-family-${family}`}>
          <h2 className="ae-section__title" id={`google-family-${family}`}>
            {GOOGLE_SERVICE_FAMILIES[family as keyof typeof GOOGLE_SERVICE_FAMILIES] ?? family}
          </h2>
          <div className="ae-google__grid">
            {services.map((service) => (
              <article className="ae-card ae-google__service" key={service.id}>
                <div className="ae-google__service-head">
                  <div>
                    <h3 className="ae-card__title">{service.name}</h3>
                    <p className="ae-card__body">{service.description}</p>
                  </div>
                  <span className={`ae-pill ae-pill--${stateTone(service.connectionState)}`}>
                    {STATE_LABELS[service.connectionState]}
                  </span>
                </div>
                <p className="ae-google__note">{service.stateDetail}</p>
                <div className="ae-inline">
                  <span className="ae-pill ae-pill--neutral">{implementationLabel(service)}</span>
                  <span className="ae-pill ae-pill--neutral">
                    {service.connectionMethod.replaceAll('_', ' ')}
                  </span>
                  {service.readOnlyDefault ? (
                    <span className="ae-pill ae-pill--neutral">read-only default</span>
                  ) : null}
                </div>
                <details className="ae-google__details">
                  <summary>Permissions and requirements</summary>
                  <p className="ae-fineprint">{service.permissionExplanation}</p>
                  <p className="ae-fineprint">
                    Required APIs: {service.requiredApis.join(', ') || 'None for OAuth consent'}.
                  </p>
                  <p className="ae-fineprint">
                    Scopes:{' '}
                    {service.scopes.length > 0
                      ? service.scopes.map(scopeLabel).join(', ')
                      : 'No OAuth scopes'}
                    .
                  </p>
                  {service.missingScopes.length > 0 ? (
                    <p className="ae-fineprint">
                      Missing now: {service.missingScopes.map(scopeLabel).join(', ')}.
                    </p>
                  ) : null}
                  <ul className="ae-list ae-list--tight">
                    {service.limitations.map((limitation) => (
                      <li key={limitation}>{limitation}</li>
                    ))}
                  </ul>
                  <a
                    className="ae-button ae-button--sm ae-button--quiet"
                    href={service.documentationUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Official documentation
                  </a>
                </details>
                <div className="ae-card__footer">
                  {service.connectionMethod === 'oauth2' &&
                  service.implementationState !== 'not_implemented' ? (
                    <button
                      type="button"
                      className="ae-button ae-button--sm ae-button--primary"
                      onClick={() => void connect(service)}
                      disabled={pending !== null || !status.config.configured}
                    >
                      {pending === service.id
                        ? 'Opening Google…'
                        : service.connectionState === 'connected' ||
                            service.connectionState === 'connected_unverified'
                          ? 'Reconnect'
                          : 'Connect'}
                    </button>
                  ) : null}
                  {service.connectionState === 'connected_unverified' ||
                  service.connectionState === 'permission_insufficient' ||
                  service.connectionState === 'expired' ? (
                    <button
                      type="button"
                      className="ae-button ae-button--sm"
                      onClick={() => void verifyService(service)}
                      disabled={pending !== null}
                    >
                      {pending === service.id ? 'Verifying…' : 'Verify'}
                    </button>
                  ) : null}
                  {service.disconnectSupported &&
                  (service.connectionState === 'connected' ||
                    service.connectionState === 'connected_unverified' ||
                    service.connectionState === 'permission_insufficient' ||
                    service.connectionState === 'expired') ? (
                    <button
                      type="button"
                      className="ae-button ae-button--sm ae-button--quiet"
                      onClick={() => void disconnectService(service)}
                      disabled={pending !== null}
                    >
                      Disconnect
                    </button>
                  ) : null}
                  {service.connectionMethod !== 'oauth2' ? (
                    <span className="ae-fineprint">Configuration method not yet implemented.</span>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}

      {filtered.length === 0 ? (
        <p className="ae-muted">No Google service matches “{search}”.</p>
      ) : null}
    </div>
  );
}
