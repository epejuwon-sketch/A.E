'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';

import { StatusPill, type StatusTone } from '@/components/ui/StatusPill';
import { ApiError, api } from '@/lib/client/api';
import { EMAIL_SERVICE_CATEGORY_LABELS } from '@/lib/modules/email-intelligence/catalog';
import type {
  EmailAccountStatus,
  EmailDiscoveryConfidence,
  EmailDiscoveryGroup,
  EmailDiscoveryStatus,
  EmailIntelligenceStatus,
  EmailScanRecord,
  EmailServiceCategory,
} from '@/lib/modules/email-intelligence/types';

interface Props {
  initialStatus: EmailIntelligenceStatus;
  initialBanner?: string | null;
}

const CONFIDENCE_LABELS: Record<EmailDiscoveryConfidence, string> = {
  strong: 'Strong evidence',
  likely: 'Likely association',
  possible: 'Possible association',
  unverified: 'Unverified',
};

const DISCOVERY_LABELS: Record<EmailDiscoveryStatus, string> = {
  discovered: 'Discovered',
  confirmed: 'Confirmed by owner',
  dismissed: 'Dismissed',
};

const ACCOUNT_LABELS: Record<EmailAccountStatus, string> = {
  connected: 'Connected and verified',
  connected_unverified: 'Authorised, unverified',
  permission_insufficient: 'Permission insufficient',
  expired: 'Expired',
  revoked: 'Revoked',
  error: 'Error',
};

const EVIDENCE_LABELS: Record<string, string> = {
  registration_confirmation: 'Registration confirmation',
  email_verification: 'Email verification',
  welcome_message: 'Welcome message',
  security_notification: 'Security notification',
  purchase_receipt: 'Purchase receipt',
  subscription_confirmation: 'Subscription confirmation',
  account_notification: 'Account notification',
  password_reset: 'Password reset notice',
  marketing: 'Marketing',
  other: 'Other account correspondence',
};

function confidenceTone(confidence: EmailDiscoveryConfidence): StatusTone {
  if (confidence === 'strong') return 'positive';
  if (confidence === 'likely') return 'warning';
  return 'neutral';
}

function discoveryTone(status: EmailDiscoveryStatus): StatusTone {
  if (status === 'confirmed') return 'positive';
  if (status === 'dismissed') return 'neutral';
  return 'warning';
}

function accountTone(status: EmailAccountStatus): StatusTone {
  if (status === 'connected') return 'positive';
  if (status === 'revoked') return 'neutral';
  if (status === 'permission_insufficient' || status === 'expired') return 'warning';
  if (status === 'error') return 'danger';
  return 'neutral';
}

function formatDate(value: string | null): string {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Not recorded';
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

function formatDateTime(value: string | null): string {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Not recorded';
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function scanTone(status: EmailScanRecord['status']): StatusTone {
  if (status === 'completed') return 'positive';
  if (status === 'failed' || status === 'blocked') return 'danger';
  if (status === 'running' || status === 'queued') return 'warning';
  return 'neutral';
}

function accountLabel(status: EmailAccountStatus): string {
  return ACCOUNT_LABELS[status];
}

export function EmailDiscoveryDashboard({ initialStatus, initialBanner }: Props) {
  const [status, setStatus] = useState(initialStatus);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'all' | EmailServiceCategory>('all');
  const [confidence, setConfidence] = useState<'all' | EmailDiscoveryConfidence>('all');
  const [discoveryStatus, setDiscoveryStatus] = useState<'all' | EmailDiscoveryStatus>('all');
  const [sort, setSort] = useState<'confidence' | 'recent' | 'name'>('confidence');
  const [loginHint, setLoginHint] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(initialBanner ?? null);

  async function refresh(silent = false) {
    try {
      const result = await api.get<{ status: EmailIntelligenceStatus }>(
        '/api/integrations/email/status',
      );
      setStatus(result.status);
      if (!silent) setMessage('Status refreshed from the server.');
    } catch (caught) {
      if (!silent) {
        setError(caught instanceof ApiError ? caught.message : 'Status could not be refreshed.');
      }
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(true), 0);
    return () => window.clearTimeout(timer);
    // The server-rendered status is the first paint; this refreshes it once from the API.
  }, []);

  const accountEmail = useMemo(
    () => new Map(status.accounts.map((account) => [account.id, account.emailAddress])),
    [status.accounts],
  );

  const filteredGroups = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = status.groups.filter((group) => {
      if (category !== 'all' && group.category !== category) return false;
      if (confidence !== 'all' && group.confidence !== confidence) return false;
      if (discoveryStatus !== 'all' && group.discoveryStatus !== discoveryStatus) return false;
      if (!query) return true;
      return [
        group.serviceName,
        group.category,
        group.integration.name,
        ...group.emailAddresses,
        ...group.evidenceCategories,
      ]
        .join(' ')
        .toLowerCase()
        .includes(query);
    });
    return [...filtered].sort((left, right) => {
      if (sort === 'name') return left.serviceName.localeCompare(right.serviceName);
      if (sort === 'recent') {
        return (right.lastEmailAt ?? '').localeCompare(left.lastEmailAt ?? '');
      }
      const rank = { strong: 0, likely: 1, possible: 2, unverified: 3 };
      const byConfidence = rank[left.confidence] - rank[right.confidence];
      return byConfidence !== 0 ? byConfidence : left.serviceName.localeCompare(right.serviceName);
    });
  }, [category, confidence, discoveryStatus, search, sort, status.groups]);

  const groupedByCategory = useMemo(() => {
    const groups = new Map<EmailServiceCategory, EmailDiscoveryGroup[]>();
    for (const group of filteredGroups) {
      const bucket = groups.get(group.category) ?? [];
      bucket.push(group);
      groups.set(group.category, bucket);
    }
    return [...groups.entries()];
  }, [filteredGroups]);

  async function runAction(key: string, action: () => Promise<void>) {
    if (pending) return;
    setPending(key);
    setError(null);
    setMessage(null);
    try {
      await action();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The action could not be completed.');
    } finally {
      setPending(null);
    }
  }

  function connect() {
    void runAction('connect', async () => {
      const result = await api.post<{ authorizationUrl: string }>(
        '/api/integrations/email/connect',
        { ...(loginHint.trim() ? { loginHint: loginHint.trim() } : {}) },
      );
      window.location.assign(result.authorizationUrl);
    });
  }

  function scan(accountId: string, mode: 'incremental' | 'full' = 'incremental') {
    void runAction(`scan:${accountId}`, async () => {
      const result = await api.post<{ scan: EmailScanRecord }>(
        `/api/integrations/email/accounts/${encodeURIComponent(accountId)}/scan`,
        { mode },
      );
      await refresh(true);
      setMessage(
        result.scan.status === 'blocked'
          ? 'Scheduled scanning is disabled for this account.'
          : `Scan ${result.scan.status}. ${result.scan.messagesScanned} message(s) inspected.`,
      );
    });
  }

  function verify(accountId: string) {
    void runAction(`verify:${accountId}`, async () => {
      await api.post(`/api/integrations/email/accounts/${encodeURIComponent(accountId)}/verify`);
      await refresh(true);
      setMessage('Gmail API access was verified against the connected account.');
    });
  }

  function updateAccount(
    accountId: string,
    patch: {
      scanFrequency?: 'manual' | 'daily' | 'weekly';
      lookbackDays?: number;
      retentionDays?: number;
    },
  ) {
    void runAction(`settings:${accountId}`, async () => {
      await api.patch(`/api/integrations/email/accounts/${encodeURIComponent(accountId)}`, patch);
      await refresh(true);
      setMessage('Email scan settings updated.');
    });
  }

  function disconnect(accountId: string) {
    if (!window.confirm('Revoke Gmail access for this account? Derived discoveries remain.'))
      return;
    void runAction(`disconnect:${accountId}`, async () => {
      await api.post(
        `/api/integrations/email/accounts/${encodeURIComponent(accountId)}/disconnect`,
      );
      await refresh(true);
      setMessage('Gmail access revoked. Derived discoveries remain until you delete them.');
    });
  }

  function deleteAccount(accountId: string) {
    if (
      !window.confirm(
        'Revoke Gmail access and permanently delete this account’s scans, discoveries and evidence?',
      )
    ) {
      return;
    }
    void runAction(`delete:${accountId}`, async () => {
      await api.delete(`/api/integrations/email/accounts/${encodeURIComponent(accountId)}`);
      await refresh(true);
      setMessage('Email connection and derived discovery data were deleted.');
    });
  }

  function setDiscoveryStatusFor(discoveryId: string, next: 'confirmed' | 'dismissed') {
    void runAction(`${next}:${discoveryId}`, async () => {
      await api.post(
        `/api/integrations/email/discoveries/${encodeURIComponent(discoveryId)}/${next}`,
      );
      await refresh(true);
      setMessage(next === 'confirmed' ? 'Discovery confirmed.' : 'Discovery dismissed.');
    });
  }

  function cleanup() {
    void runAction('cleanup', async () => {
      const result = await api.post<{ removedEvidence: number; removedDiscoveries: number }>(
        '/api/integrations/email/cleanup',
      );
      await refresh(true);
      setMessage(
        `Retention cleanup removed ${result.removedEvidence} evidence row(s) and ${result.removedDiscoveries} discovery row(s).`,
      );
    });
  }

  return (
    <div className="ae-email">
      {message ? <p className="ae-form-success">{message}</p> : null}
      {error ? (
        <p className="ae-form-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="ae-email__summary">
        <div className="ae-email__summary-card">
          <span className="ae-email__summary-value">{status.summary.connectedAccounts}</span>
          <span className="ae-email__summary-label">connected email accounts</span>
        </div>
        <div className="ae-email__summary-card">
          <span className="ae-email__summary-value">{status.summary.discoveredServices}</span>
          <span className="ae-email__summary-label">services discovered</span>
        </div>
        <div className="ae-email__summary-card">
          <span className="ae-email__summary-value">{status.summary.strong}</span>
          <span className="ae-email__summary-label">strong evidence</span>
        </div>
        <div className="ae-email__summary-card">
          <span className="ae-email__summary-value">{status.summary.confirmedServices}</span>
          <span className="ae-email__summary-label">confirmed by you</span>
        </div>
      </div>

      <section className="ae-card ae-email__connect" aria-labelledby="email-connect-title">
        <div className="ae-email__section-head">
          <div>
            <span className="ae-eyebrow">Read-only email intelligence</span>
            <h2 className="ae-card__title" id="email-connect-title">
              Connect Gmail
            </h2>
          </div>
          <StatusPill tone={status.config.configured ? 'positive' : 'warning'}>
            {status.config.configured ? 'OAuth configured' : 'OAuth not configured'}
          </StatusPill>
        </div>
        <p className="ae-card__body">
          A E inspects authorised Gmail metadata to identify services that may be associated with
          your email address. Discovery is not access: A E never signs in to the discovered service.
        </p>
        {!status.config.configured ? (
          <div className="ae-email__notice">
            <p>
              Google OAuth is not ready. Missing:{' '}
              {status.config.missing.join(', ') || 'configuration'}.
            </p>
            <Link href="/settings/integrations/credentials" className="ae-button ae-button--sm">
              Open credential vault
            </Link>
          </div>
        ) : (
          <div className="ae-email__connect-row">
            <label className="ae-email__field">
              <span>Google account email hint (optional)</span>
              <input
                type="email"
                inputMode="email"
                autoComplete="email"
                value={loginHint}
                onChange={(event) => setLoginHint(event.target.value)}
                placeholder="you@gmail.com"
                maxLength={320}
              />
            </label>
            <button
              type="button"
              className="ae-button ae-button--primary"
              onClick={connect}
              disabled={pending !== null}
            >
              {pending === 'connect' ? 'Starting Google consent…' : 'Connect Gmail'}
            </button>
          </div>
        )}
        <details className="ae-email__consent">
          <summary>What A E asks Google to allow</summary>
          <ul>
            {status.consent.scopeExplanations.map((scope) => (
              <li key={scope.scope}>
                <code>{scope.scope}</code>
                <span>{scope.explanation}</span>
              </li>
            ))}
          </ul>
          <p className="ae-fineprint">
            A E reads only the metadata needed for discovery. It never collects your email password,
            never asks you to paste an OAuth token, and never stores message bodies. You can revoke
            access at any time.
          </p>
        </details>
      </section>

      <section className="ae-section" aria-labelledby="email-accounts-title">
        <div className="ae-email__section-head">
          <h2 className="ae-section__title" id="email-accounts-title">
            Connected email accounts
          </h2>
          <div className="ae-inline">
            {status.accounts.length > 0 ? (
              <button
                type="button"
                className="ae-button ae-button--sm ae-button--quiet"
                onClick={cleanup}
                disabled={pending !== null}
              >
                Run retention cleanup
              </button>
            ) : null}
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--quiet"
              onClick={() => void refresh()}
              disabled={pending !== null}
            >
              Refresh status
            </button>
          </div>
        </div>
        {status.accounts.length === 0 ? (
          <div className="ae-card">
            <p className="ae-card__body">
              No email account is connected. Connect Gmail above to authorise a read-only discovery
              scan. Until then, A E has no email evidence and will not invent discoveries.
            </p>
          </div>
        ) : (
          <div className="ae-email__accounts">
            {status.accounts.map((account) => (
              <article className="ae-card ae-email__account" key={account.id}>
                <div className="ae-email__section-head">
                  <div className="ae-email__account-title">
                    <span className="ae-email__account-email">{account.emailAddress}</span>
                    <span className="ae-fineprint">
                      {account.displayName ?? 'Gmail account'} · connected{' '}
                      {formatDate(account.connectedAt)}
                    </span>
                  </div>
                  <StatusPill tone={accountTone(account.status)}>
                    {accountLabel(account.status)}
                  </StatusPill>
                </div>
                <div className="ae-email__meta">
                  <span>Last verified: {formatDateTime(account.lastVerifiedAt)}</span>
                  <span>Last scan: {formatDateTime(account.lastScanAt)}</span>
                  <span>Scope: {account.scopes.length} granted</span>
                  {account.lastErrorCode ? <span>Last error: {account.lastErrorCode}</span> : null}
                </div>
                {account.status === 'revoked' ? (
                  <p className="ae-email__notice">
                    Access is revoked. Derived discoveries remain until you delete this account.
                  </p>
                ) : (
                  <>
                    <div className="ae-email__settings">
                      <label className="ae-email__field">
                        <span>Scan frequency</span>
                        <select
                          value={account.scanFrequency}
                          onChange={(event) =>
                            updateAccount(account.id, {
                              scanFrequency: event.target.value as 'manual' | 'daily' | 'weekly',
                            })
                          }
                          disabled={pending !== null}
                        >
                          <option value="manual">Manual only</option>
                          <option value="daily">Daily</option>
                          <option value="weekly">Weekly</option>
                        </select>
                      </label>
                      <label className="ae-email__field">
                        <span>Accessible history</span>
                        <select
                          value={account.lookbackDays}
                          onChange={(event) =>
                            updateAccount(account.id, {
                              lookbackDays: Number(event.target.value),
                            })
                          }
                          disabled={pending !== null}
                        >
                          <option value={90}>Last 90 days</option>
                          <option value={180}>Last 180 days</option>
                          <option value={365}>Last 365 days</option>
                          <option value={730}>Last 2 years</option>
                        </select>
                      </label>
                      <label className="ae-email__field">
                        <span>Evidence retention</span>
                        <select
                          value={account.retentionDays}
                          onChange={(event) =>
                            updateAccount(account.id, {
                              retentionDays: Number(event.target.value),
                            })
                          }
                          disabled={pending !== null}
                        >
                          <option value={30}>30 days</option>
                          <option value={90}>90 days</option>
                          <option value={180}>180 days</option>
                          <option value={365}>365 days</option>
                        </select>
                      </label>
                    </div>
                    <div className="ae-email__actions">
                      <button
                        type="button"
                        className="ae-button ae-button--sm ae-button--primary"
                        onClick={() => scan(account.id)}
                        disabled={pending !== null}
                      >
                        {pending === `scan:${account.id}` ? 'Scanning…' : 'Rescan now'}
                      </button>
                      <button
                        type="button"
                        className="ae-button ae-button--sm"
                        onClick={() => scan(account.id, 'full')}
                        disabled={pending !== null}
                      >
                        Full rescan
                      </button>
                      <button
                        type="button"
                        className="ae-button ae-button--sm ae-button--quiet"
                        onClick={() => verify(account.id)}
                        disabled={pending !== null}
                      >
                        Verify access
                      </button>
                      <button
                        type="button"
                        className="ae-button ae-button--sm ae-button--quiet"
                        onClick={() => disconnect(account.id)}
                        disabled={pending !== null}
                      >
                        Disconnect
                      </button>
                      <button
                        type="button"
                        className="ae-button ae-button--sm ae-button--danger"
                        onClick={() => deleteAccount(account.id)}
                        disabled={pending !== null}
                      >
                        Revoke and delete data
                      </button>
                    </div>
                  </>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="ae-section" aria-labelledby="email-discoveries-title">
        <div className="ae-email__section-head">
          <div>
            <h2 className="ae-section__title" id="email-discoveries-title">
              Discovered services
            </h2>
            <p className="ae-fineprint">
              “We found that this account is associated with your email address.” This is evidence,
              not access.
            </p>
          </div>
          <StatusPill tone={status.summary.discoveredServices > 0 ? 'positive' : 'neutral'}>
            {status.summary.discoveredServices} service
            {status.summary.discoveredServices === 1 ? '' : 's'}
          </StatusPill>
        </div>

        <div className="ae-card ae-email__filters">
          <label className="ae-email__field ae-email__field--search">
            <span>Search discoveries</span>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="PlayStation, Netflix, email address…"
            />
          </label>
          <label className="ae-email__field">
            <span>Category</span>
            <select
              value={category}
              onChange={(event) => setCategory(event.target.value as 'all' | EmailServiceCategory)}
            >
              <option value="all">All categories</option>
              {Object.entries(EMAIL_SERVICE_CATEGORY_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="ae-email__field">
            <span>Confidence</span>
            <select
              value={confidence}
              onChange={(event) =>
                setConfidence(event.target.value as 'all' | EmailDiscoveryConfidence)
              }
            >
              <option value="all">All confidence levels</option>
              <option value="strong">Strong evidence</option>
              <option value="likely">Likely association</option>
              <option value="possible">Possible association</option>
            </select>
          </label>
          <label className="ae-email__field">
            <span>Status</span>
            <select
              value={discoveryStatus}
              onChange={(event) =>
                setDiscoveryStatus(event.target.value as 'all' | EmailDiscoveryStatus)
              }
            >
              <option value="all">All statuses</option>
              <option value="discovered">Discovered</option>
              <option value="confirmed">Confirmed</option>
              <option value="dismissed">Dismissed</option>
            </select>
          </label>
          <label className="ae-email__field">
            <span>Sort</span>
            <select
              value={sort}
              onChange={(event) => setSort(event.target.value as 'confidence' | 'recent' | 'name')}
            >
              <option value="confidence">Strongest evidence</option>
              <option value="recent">Most recent email</option>
              <option value="name">Service name</option>
            </select>
          </label>
        </div>

        {status.accounts.length === 0 ? (
          <div className="ae-card">
            <p className="ae-card__body">
              Discoveries appear after a Gmail account is connected and scanned. A E does not scan
              an address without explicit authorisation.
            </p>
          </div>
        ) : filteredGroups.length === 0 ? (
          <div className="ae-card">
            <p className="ae-card__body">
              {status.groups.length === 0
                ? 'No services have been discovered yet. Run a scan when you are ready.'
                : 'No discoveries match these filters.'}
            </p>
          </div>
        ) : (
          groupedByCategory.map(([categoryKey, groups]) => (
            <div className="ae-email__category" key={categoryKey}>
              <h3 className="ae-email__category-title">
                {EMAIL_SERVICE_CATEGORY_LABELS[categoryKey]}
              </h3>
              <div className="ae-email__discoveries">
                {groups.map((group) => (
                  <article className="ae-card ae-email__discovery" key={group.serviceKey}>
                    <div className="ae-email__discovery-head">
                      <div className="ae-email__brand">
                        <span className="ae-email__monogram" aria-hidden="true">
                          {group.serviceName.slice(0, 2).toUpperCase()}
                        </span>
                        <div>
                          <h4 className="ae-email__service-name">{group.serviceName}</h4>
                          <span className="ae-fineprint">
                            {EMAIL_SERVICE_CATEGORY_LABELS[group.category]}
                          </span>
                        </div>
                      </div>
                      <div className="ae-inline">
                        <StatusPill tone={confidenceTone(group.confidence)}>
                          {CONFIDENCE_LABELS[group.confidence]}
                        </StatusPill>
                        <StatusPill tone={discoveryTone(group.discoveryStatus)}>
                          {DISCOVERY_LABELS[group.discoveryStatus]}
                        </StatusPill>
                      </div>
                    </div>

                    <p className="ae-email__association">
                      We found that {group.emailAddresses.join(', ')} may be associated with this
                      service.
                    </p>
                    <div className="ae-email__meta">
                      <span>
                        Evidence:{' '}
                        {group.evidenceCategories
                          .map((entry) => EVIDENCE_LABELS[entry] ?? entry)
                          .join(', ')}
                      </span>
                      <span>Emails: {group.emailCount}</span>
                      <span>Discovered: {formatDate(group.firstDiscoveredAt)}</span>
                      <span>Latest email: {formatDate(group.lastEmailAt)}</span>
                    </div>

                    <div className="ae-email__integration">
                      <strong>{group.integration.name}</strong>
                      <span>{group.integration.detail}</span>
                      {group.integration.href ? (
                        <Link href={group.integration.href} className="ae-email__text-link">
                          {group.integration.state === 'unavailable'
                            ? 'Open official service'
                            : 'Review integration'}
                        </Link>
                      ) : null}
                    </div>

                    <p className="ae-email__disclaimer">
                      Discovery does not mean A E can access your {group.serviceName} account.
                    </p>

                    <div className="ae-email__discovery-actions">
                      {group.accounts.map((account) => (
                        <div className="ae-email__account-evidence" key={account.id}>
                          <div className="ae-inline">
                            <span className="ae-email__email-chip">{account.accountEmail}</span>
                            <StatusPill tone={confidenceTone(account.confidence)}>
                              {CONFIDENCE_LABELS[account.confidence]}
                            </StatusPill>
                            <StatusPill tone={discoveryTone(account.discoveryStatus)}>
                              {DISCOVERY_LABELS[account.discoveryStatus]}
                            </StatusPill>
                          </div>
                          <div className="ae-email__actions">
                            <button
                              type="button"
                              className="ae-button ae-button--sm ae-button--quiet"
                              onClick={() => setDiscoveryStatusFor(account.id, 'confirmed')}
                              disabled={pending !== null || account.discoveryStatus === 'confirmed'}
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              className="ae-button ae-button--sm ae-button--quiet"
                              onClick={() => setDiscoveryStatusFor(account.id, 'dismissed')}
                              disabled={pending !== null || account.discoveryStatus === 'dismissed'}
                            >
                              Dismiss
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            </div>
          ))
        )}
      </section>

      <section className="ae-section" aria-labelledby="email-scans-title">
        <h2 className="ae-section__title" id="email-scans-title">
          Discovery history
        </h2>
        {status.scans.length === 0 ? (
          <div className="ae-card">
            <p className="ae-card__body">No scan has run yet.</p>
          </div>
        ) : (
          <div className="ae-card ae-card--flush">
            <ul className="ae-email__scans">
              {status.scans.map((scan) => (
                <li className="ae-email__scan" key={scan.id}>
                  <div>
                    <span className="ae-email__scan-title">
                      {accountEmail.get(scan.accountId) ?? 'Email account'}
                    </span>
                    <span className="ae-fineprint">
                      {scan.trigger} · {scan.mode} · {formatDateTime(scan.startedAt)}
                    </span>
                  </div>
                  <div className="ae-email__scan-counts">
                    <span>{scan.messagesScanned} scanned</span>
                    <span>{scan.servicesFound} services</span>
                    <span>{scan.newServices} new</span>
                  </div>
                  <StatusPill tone={scanTone(scan.status)}>{scan.status}</StatusPill>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
