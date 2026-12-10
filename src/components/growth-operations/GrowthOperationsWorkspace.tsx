'use client';

import { type FormEvent, useState } from 'react';
import { StatusPill } from '@/components/ui/StatusPill';
import { ApiError, api } from '@/lib/client/api';
import type {
  GrowthAnalytics,
  GrowthExternalAnalytics,
  GrowthExternalSyncRunRecord,
  GrowthCampaignRecord,
  GrowthLeadRecord,
  GrowthOverview,
} from '@/lib/modules/growth-operations/types';

const TABS = [
  ['overview', 'Overview'],
  ['objectives', 'Objectives'],
  ['segments', 'Audiences'],
  ['campaigns', 'Campaigns'],
  ['content', 'Content'],
  ['leads', 'Leads'],
  ['experiments', 'Experiments'],
  ['sources', 'Sources'],
  ['analytics', 'Analytics'],
] as const;
type Tab = (typeof TABS)[number][0];
type Tone = 'positive' | 'neutral' | 'warning' | 'danger';
const KINDS = [
  'campaign_brief',
  'social_post',
  'email',
  'landing_page',
  'product_announcement',
  'article',
  'advertising_copy',
  'onboarding',
  'follow_up',
];
const METRICS = [
  'impressions',
  'reach',
  'clicks',
  'website_visits',
  'leads',
  'qualified_leads',
  'conversions',
  'revenue',
  'cost',
];
const CHANNELS = [
  'email',
  'organic_social',
  'search',
  'website',
  'product_announcement',
  'customer_education',
  'referral',
  'partnership',
  'event',
  'retention',
];
function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value.trim() : '';
}
function optional(form: FormData, key: string): string | null {
  const value = text(form, key);
  return value || null;
}
function label(value: string): string {
  return value.replaceAll('_', ' ');
}
function tone(status: string): Tone {
  if (
    ['approved', 'scheduled', 'running', 'completed', 'converted', 'verified', 'granted'].includes(
      status,
    )
  )
    return 'positive';
  if (['failed', 'cancelled', 'suppressed', 'withdrawn', 'mixed'].includes(status)) return 'danger';
  if (['draft', 'ready_for_approval', 'paused', 'manual', 'unverified', 'unknown'].includes(status))
    return 'warning';
  return 'neutral';
}

export function GrowthOperationsWorkspace({ initial }: { initial: GrowthOverview }) {
  const [overview, setOverview] = useState(initial);
  const [tab, setTab] = useState<Tab>('overview');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [analytics, setAnalytics] = useState<GrowthAnalytics | null>(null);
  const [externalAnalytics, setExternalAnalytics] = useState<GrowthExternalAnalytics | null>(null);
  const [externalLoading, setExternalLoading] = useState(false);
  const [analyticsCampaign, setAnalyticsCampaign] = useState('');
  const [sourceProvider, setSourceProvider] = useState('google_analytics_4');
  const organisation = overview.organisations[0];
  const orgId = organisation?.id ?? '';

  async function reload() {
    const result = await api.get<{ overview: GrowthOverview }>(
      `/api/growth-operations/overview${orgId ? `?organisationId=${encodeURIComponent(orgId)}` : ''}`,
    );
    setOverview(result.overview);
  }
  async function run(action: () => Promise<string | null>) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const note = await action();
      await reload();
      if (note) setMessage(note);
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : 'The growth operation could not be completed.',
      );
    } finally {
      setBusy(false);
    }
  }
  async function createObjective(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    await run(async () => {
      await api.post('/api/growth-operations/objectives', {
        organisationId: orgId,
        title: text(values, 'title'),
        objective: text(values, 'objective'),
        metric: text(values, 'metric'),
        baselineValue: text(values, 'baselineValue') ? Number(text(values, 'baselineValue')) : null,
        targetValue: text(values, 'targetValue') ? Number(text(values, 'targetValue')) : null,
        unit: text(values, 'unit'),
        periodStart: text(values, 'periodStart'),
        periodEnd: text(values, 'periodEnd'),
      });
      form.reset();
      return 'Growth objective saved as a draft.';
    });
  }
  async function createSegment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    await run(async () => {
      await api.post('/api/growth-operations/segments', {
        organisationId: orgId,
        name: text(values, 'name'),
        description: text(values, 'description'),
        criteria: [
          {
            field: text(values, 'field') || 'kind',
            operator: 'equals',
            value: text(values, 'value') || 'lead',
          },
        ],
        consentRequired: values.get('consentRequired') === 'on',
      });
      form.reset();
      return 'Audience segment saved. Membership is not proof of consent.';
    });
  }
  async function createCampaign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    await run(async () => {
      await api.post('/api/growth-operations/campaigns', {
        organisationId: orgId,
        title: text(values, 'title'),
        objective: text(values, 'objective'),
        valueProposition: text(values, 'valueProposition'),
        channel: text(values, 'channel') || 'email',
        segmentId: optional(values, 'segmentId'),
        objectiveId: optional(values, 'objectiveId'),
        budgetEstimateMinor: text(values, 'budget')
          ? Math.round(Number(text(values, 'budget')) * 100)
          : null,
        successMetrics: text(values, 'successMetrics')
          .split(',')
          .map((entry) => entry.trim())
          .filter(Boolean),
        measurementSource: text(values, 'measurementSource'),
      });
      form.reset();
      return 'Campaign draft created. A draft is not live.';
    });
  }
  async function campaignAction(
    campaign: GrowthCampaignRecord,
    action: 'version' | 'approval' | 'status',
    status?: string,
  ) {
    await run(async () => {
      if (action === 'version') {
        await api.post(`/api/growth-operations/campaigns/${campaign.id}/versions`, {
          contentAssetIds: [],
        });
        return 'Immutable campaign version created.';
      }
      if (action === 'approval') {
        const result = await api.post<{ request: { detail: string } }>(
          `/api/growth-operations/campaigns/${campaign.id}/request-approval`,
          {},
        );
        return result.request.detail;
      }
      const result = await api.post<{ execution: { detail: string } }>(
        `/api/growth-operations/campaigns/${campaign.id}/status`,
        { status },
      );
      return result.execution.detail;
    });
  }
  async function createContent(event: FormEvent<HTMLFormElement>, generated: boolean) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    await run(async () => {
      const payload = {
        organisationId: orgId,
        campaignId: optional(values, 'campaignId'),
        kind: text(values, 'kind') || 'social_post',
        title: text(values, 'title'),
        body: text(values, 'body') || text(values, 'brief'),
        brief: text(values, 'brief'),
        brandVoice: text(values, 'brandVoice'),
        sourceRefs: text(values, 'sourceRefs')
          .split('\n')
          .map((entry) => entry.trim())
          .filter(Boolean),
      };
      await api.post(
        generated ? '/api/growth-operations/content/generate' : '/api/growth-operations/content',
        payload,
      );
      form.reset();
      return generated
        ? 'Provider-generated draft saved. Review factual claims before approval.'
        : 'Content draft saved. It is not published or approved.';
    });
  }
  async function createLead(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    await run(async () => {
      const result = await api.post<{ result: { detail: string } }>(
        '/api/growth-operations/leads',
        {
          organisationId: orgId,
          campaignId: optional(values, 'campaignId'),
          name: text(values, 'name'),
          email: optional(values, 'email'),
          company: optional(values, 'company'),
          source: text(values, 'source') || 'growth',
          consentStatus: text(values, 'consentStatus') || 'unknown',
          consentSource: text(values, 'consentSource'),
          followUpDueAt: optional(values, 'followUpDueAt'),
        },
      );
      form.reset();
      return result.result.detail;
    });
  }
  async function convertLead(lead: GrowthLeadRecord) {
    await run(async () => {
      await api.post(`/api/growth-operations/leads/${lead.id}/convert`, {});
      return 'Conversion recorded against an existing CRM opportunity.';
    });
  }
  async function createExperiment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    await run(async () => {
      await api.post('/api/growth-operations/experiments', {
        organisationId: orgId,
        campaignId: optional(values, 'campaignId'),
        title: text(values, 'title'),
        hypothesis: text(values, 'hypothesis'),
        intervention: text(values, 'intervention'),
        controlMethod: text(values, 'controlMethod'),
        primaryMetric: text(values, 'primaryMetric') || 'conversions',
        sampleSizeLimitations: text(values, 'sampleSizeLimitations'),
      });
      form.reset();
      return 'Experiment planned. A hypothesis is not a result.';
    });
  }
  async function addObservation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const experimentId = text(values, 'experimentId');
    await run(async () => {
      await api.post(`/api/growth-operations/experiments/${experimentId}/observations`, {
        metric: text(values, 'metric') || 'conversions',
        value: text(values, 'value') ? Number(text(values, 'value')) : null,
        unit: text(values, 'unit') || 'count',
        source: text(values, 'source'),
        periodStart: text(values, 'periodStart'),
        periodEnd: text(values, 'periodEnd'),
        verificationStatus: text(values, 'verificationStatus') || 'manual',
      });
      form.reset();
      return 'Observation recorded with provenance. Missing remains missing.';
    });
  }
  async function completeExperiment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const experimentId = text(values, 'experimentId');
    await run(async () => {
      await api.post(`/api/growth-operations/experiments/${experimentId}/complete`, {
        result: text(values, 'result'),
        decision: text(values, 'decision'),
      });
      form.reset();
      return 'Experiment completed with recorded observations.';
    });
  }
  async function connectSource(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    await run(async () => {
      await api.post('/api/growth-integrations/connections', {
        organisationId: orgId,
        provider: text(values, 'provider') || sourceProvider,
        propertyRef: text(values, 'propertyRef'),
      });
      form.reset();
      return 'Source connected after a real provider validation call.';
    });
  }
  async function verifySource(connectionId: string) {
    await run(async () => {
      const result = await api.post<{ verification: { verified: boolean; detail: string } }>(
        `/api/growth-integrations/connections/${connectionId}/verify`,
        {},
      );
      return result.verification.verified
        ? result.verification.detail
        : `Validation failed: ${result.verification.detail}`;
    });
  }
  async function disconnectSource(connectionId: string) {
    await run(async () => {
      await api.delete(`/api/growth-integrations/connections/${connectionId}`);
      return 'Source disconnected. The Google OAuth grant remains in Integrations until revoked there.';
    });
  }
  async function syncSource(event: FormEvent<HTMLFormElement>, connectionId: string) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    await run(async () => {
      const result = await api.post<{ run: GrowthExternalSyncRunRecord }>(
        `/api/growth-integrations/connections/${connectionId}/sync`,
        {
          ...(text(values, 'startDate') ? { startDate: text(values, 'startDate') } : {}),
          ...(text(values, 'endDate') ? { endDate: text(values, 'endDate') } : {}),
          mode: 'manual',
        },
      );
      return result.run.status === 'completed'
        ? `Sync completed: ${result.run.recordsWritten} observation(s) written, ${result.run.recordsDeduplicated} duplicate(s) skipped.`
        : `Sync ${result.run.status}: ${result.run.errorDetail ?? 'Check the sync history.'}`;
    });
  }

  async function loadAnalytics() {
    if (!analyticsCampaign) {
      setError('Choose a campaign first.');
      return;
    }
    await run(async () => {
      const result = await api.get<{ analytics: GrowthAnalytics }>(
        `/api/growth-operations/analytics?organisationId=${encodeURIComponent(orgId)}&campaignId=${encodeURIComponent(analyticsCampaign)}`,
      );
      setAnalytics(result.analytics);
      return null;
    });
  }

  async function loadExternalAnalytics() {
    if (!orgId) return;
    setExternalLoading(true);
    setError(null);
    try {
      const result = await api.get<{ external: GrowthExternalAnalytics }>(
        `/api/growth-integrations/analytics?organisationId=${encodeURIComponent(orgId)}`,
      );
      setExternalAnalytics(result.external);
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : 'Provider analytics could not be loaded.',
      );
    } finally {
      setExternalLoading(false);
    }
  }

  if (!organisation)
    return (
      <section className="ae-card ae-growth">
        <div className="ae-card__body">
          <h2 className="ae-subtitle">Growth operations</h2>
          <p className="ae-muted">
            Create a business organisation in Business Operations before planning growth.
          </p>
        </div>
      </section>
    );

  return (
    <section className="ae-card ae-growth" aria-labelledby="growth-title">
      <div className="ae-card__body">
        <header className="ae-growth__header">
          <div>
            <p className="ae-kicker">Growth operations</p>
            <h2 className="ae-subtitle" id="growth-title">
              Campaigns, audiences and measured outcomes
            </h2>
            <p className="ae-muted">
              Drafts, approvals, internal execution and stored measurements stay separate. Missing
              metrics are not zero.
            </p>
          </div>
          <StatusPill tone={overview.status.storage.state === 'ready' ? 'positive' : 'danger'}>
            {overview.status.storage.state === 'ready' ? 'Storage ready' : 'Storage unavailable'}
          </StatusPill>
        </header>
        <div className="ae-growth__tabs" role="tablist" aria-label="Growth sections">
          {TABS.map(([value, name]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              className={tab === value ? 'ae-growth__tab is-active' : 'ae-growth__tab'}
              onClick={() => {
                setTab(value);
                if (value === 'analytics') void loadExternalAnalytics();
              }}
            >
              {name}
            </button>
          ))}
        </div>
        {error ? (
          <p className="ae-form__error" role="alert">
            {error}
          </p>
        ) : null}
        {message ? (
          <p className="ae-form__success" role="status">
            {message}
          </p>
        ) : null}
        {busy ? (
          <p className="ae-muted" role="status">
            Working…
          </p>
        ) : null}
        {tab === 'overview' ? (
          <div className="ae-growth__stack">
            <div className="ae-growth__stats">
              <div>
                <strong>{overview.status.campaigns}</strong>
                <span>Campaigns</span>
              </div>
              <div>
                <strong>{overview.status.activeCampaigns}</strong>
                <span>Active</span>
              </div>
              <div>
                <strong>{overview.status.leads}</strong>
                <span>Leads</span>
              </div>
              <div>
                <strong>{overview.status.convertedLeads}</strong>
                <span>Converted</span>
              </div>
              <div>
                <strong>{overview.status.verifiedMetrics}</strong>
                <span>Verified metrics</span>
              </div>
            </div>
            <div className="ae-growth__grid">
              <article className="ae-growth__panel">
                <h3>Execution boundary</h3>
                <p>
                  Internal actions run through Business Execution. Job worker:{' '}
                  <strong>{overview.capabilities.jobWorker}</strong>.
                </p>
                <p className="ae-muted">{overview.capabilities.contentGeneration.detail}</p>
              </article>
              <article className="ae-growth__panel">
                <h3>External channels</h3>
                {overview.capabilities.externalChannels.map((channel) => (
                  <p key={channel.channel}>
                    <StatusPill tone="warning">{label(channel.channel)}</StatusPill>{' '}
                    <span className="ae-muted">{channel.detail}</span>
                  </p>
                ))}
              </article>
            </div>
            <article className="ae-growth__panel">
              <h3>Approval queue</h3>
              {overview.executions.filter((entry) => entry.status === 'awaiting_approval')
                .length === 0 ? (
                <p className="ae-muted">No growth approval is waiting.</p>
              ) : (
                overview.executions
                  .filter((entry) => entry.status === 'awaiting_approval')
                  .map((entry) => (
                    <p key={entry.id}>
                      <StatusPill tone="warning">{label(entry.status)}</StatusPill>{' '}
                      {entry.objective}
                    </p>
                  ))
              )}
              <p className="ae-muted">
                Approve and start exact actions in the Business Execution workspace below.
              </p>
            </article>
            <article className="ae-growth__panel">
              <h3>Execution history</h3>
              {overview.executions.length === 0 ? (
                <p className="ae-muted">No growth execution yet.</p>
              ) : (
                overview.executions.slice(0, 10).map((entry) => (
                  <p key={entry.id}>
                    <StatusPill tone={tone(entry.status)}>{label(entry.status)}</StatusPill>{' '}
                    {entry.objective}
                  </p>
                ))
              )}
            </article>
          </div>
        ) : null}
        {tab === 'objectives' ? (
          <div className="ae-growth__stack">
            <form className="ae-form ae-growth__form" onSubmit={createObjective}>
              <h3>New objective</h3>
              <div className="ae-form__grid">
                <label>
                  Title
                  <input name="title" required maxLength={300} />
                </label>
                <label>
                  Metric
                  <input name="metric" required placeholder="qualified leads" />
                </label>
                <label>
                  Baseline
                  <input name="baselineValue" type="number" step="any" />
                </label>
                <label>
                  Target
                  <input name="targetValue" type="number" step="any" />
                </label>
                <label>
                  Unit
                  <input name="unit" placeholder="leads" />
                </label>
                <label>
                  Period start
                  <input name="periodStart" type="date" required />
                </label>
                <label>
                  Period end
                  <input name="periodEnd" type="date" required />
                </label>
              </div>
              <label>
                Objective
                <textarea name="objective" required rows={3} />
              </label>
              <button className="ae-button" disabled={busy}>
                Save objective
              </button>
            </form>
            {overview.objectives.map((entry) => (
              <article className="ae-growth__panel" key={entry.id}>
                <h3>
                  {entry.title}{' '}
                  <StatusPill tone={tone(entry.status)}>{label(entry.status)}</StatusPill>
                </h3>
                <p>{entry.objective}</p>
                <p className="ae-muted">
                  {entry.metric}: {entry.baselineValue ?? 'not recorded'} →{' '}
                  {entry.targetValue ?? 'not recorded'} {entry.unit} · {entry.periodStart} to{' '}
                  {entry.periodEnd}
                </p>
              </article>
            ))}
          </div>
        ) : null}
        {tab === 'segments' ? (
          <div className="ae-growth__stack">
            <form className="ae-form ae-growth__form" onSubmit={createSegment}>
              <h3>New audience segment</h3>
              <div className="ae-form__grid">
                <label>
                  Name
                  <input name="name" required maxLength={200} />
                </label>
                <label>
                  Criteria field
                  <select name="field">
                    <option value="kind">CRM kind</option>
                    <option value="status">Status</option>
                    <option value="source">Source</option>
                    <option value="company">Company</option>
                    <option value="has_email">Has email</option>
                    <option value="lifecycle_stage">Lifecycle stage</option>
                  </select>
                </label>
                <label>
                  Equals value
                  <input name="value" placeholder="lead" />
                </label>
              </div>
              <label>
                Description
                <textarea name="description" rows={2} />
              </label>
              <label className="ae-checkbox">
                <input name="consentRequired" type="checkbox" defaultChecked /> Require recorded
                consent for inclusion
              </label>
              <button className="ae-button" disabled={busy}>
                Save segment
              </button>
            </form>
            {overview.segments.map((entry) => (
              <article className="ae-growth__panel" key={entry.id}>
                <h3>{entry.name}</h3>
                <p>{entry.description || 'No description.'}</p>
                <p className="ae-muted">
                  Source: {entry.source}. Freshness: {entry.dataFreshness}. Criteria:{' '}
                  {entry.criteria
                    .map((rule) => `${rule.field} ${rule.operator} ${String(rule.value ?? '')}`)
                    .join(', ')}
                </p>
                <p className="ae-muted">Segment membership is not proof of marketing consent.</p>
              </article>
            ))}
          </div>
        ) : null}
        {tab === 'campaigns' ? (
          <div className="ae-growth__stack">
            <form className="ae-form ae-growth__form" onSubmit={createCampaign}>
              <h3>New campaign draft</h3>
              <div className="ae-form__grid">
                <label>
                  Title
                  <input name="title" required maxLength={300} />
                </label>
                <label>
                  Channel
                  <select name="channel">
                    {CHANNELS.map((value) => (
                      <option key={value} value={value}>
                        {label(value)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Objective
                  <select name="objectiveId">
                    <option value="">No linked objective</option>
                    {overview.objectives.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Audience
                  <select name="segmentId">
                    <option value="">No linked segment</option>
                    {overview.segments.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Budget estimate
                  <input name="budget" type="number" step="0.01" min="0" />
                </label>
                <label>
                  Measurement source
                  <input name="measurementSource" placeholder="provider export or manual log" />
                </label>
              </div>
              <label>
                Objective
                <textarea name="objective" required rows={2} />
              </label>
              <label>
                Value proposition
                <textarea name="valueProposition" required rows={2} />
              </label>
              <label>
                Success metrics (comma separated)
                <input name="successMetrics" placeholder="leads, conversions" />
              </label>
              <button className="ae-button" disabled={busy}>
                Save campaign draft
              </button>
              <p className="ae-muted">
                Budget is an estimate. A draft or schedule is not a live campaign.
              </p>
            </form>
            {overview.campaigns.map((campaign) => (
              <article className="ae-growth__panel" key={campaign.id}>
                <h3>
                  {campaign.title}{' '}
                  <StatusPill tone={tone(campaign.status)}>{label(campaign.status)}</StatusPill>
                </h3>
                <p>{campaign.objective}</p>
                <p className="ae-muted">
                  {label(campaign.channel)} · {campaign.currency}{' '}
                  {campaign.budgetEstimateMinor === null
                    ? 'budget not recorded'
                    : (campaign.budgetEstimateMinor / 100).toFixed(2)}{' '}
                  (estimate) · version {campaign.currentVersionId ? 'created' : 'not created'}
                </p>
                <div className="ae-growth__actions">
                  <button
                    type="button"
                    className="ae-button ae-button--secondary"
                    disabled={
                      busy || ['running', 'completed', 'cancelled'].includes(campaign.status)
                    }
                    onClick={() => void campaignAction(campaign, 'version')}
                  >
                    Create version
                  </button>
                  <button
                    type="button"
                    className="ae-button ae-button--secondary"
                    disabled={
                      busy ||
                      !campaign.currentVersionId ||
                      !['draft', 'ready_for_approval'].includes(campaign.status)
                    }
                    onClick={() => void campaignAction(campaign, 'approval')}
                  >
                    Request approval
                  </button>
                  {campaign.status === 'approved' ? (
                    <button
                      type="button"
                      className="ae-button ae-button--secondary"
                      disabled={busy}
                      onClick={() => void campaignAction(campaign, 'status', 'running')}
                    >
                      Start
                    </button>
                  ) : null}
                  {campaign.status === 'running' ? (
                    <button
                      type="button"
                      className="ae-button ae-button--secondary"
                      disabled={busy}
                      onClick={() => void campaignAction(campaign, 'status', 'completed')}
                    >
                      Complete
                    </button>
                  ) : null}
                  {['approved', 'scheduled', 'running'].includes(campaign.status) ? (
                    <button
                      type="button"
                      className="ae-button ae-button--secondary"
                      disabled={busy}
                      onClick={() => void campaignAction(campaign, 'status', 'cancelled')}
                    >
                      Cancel
                    </button>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        ) : null}
        {tab === 'content' ? (
          <div className="ae-growth__stack">
            <div className="ae-growth__grid">
              <form
                className="ae-form ae-growth__form"
                onSubmit={(event) => void createContent(event, false)}
              >
                <h3>Manual draft</h3>
                <label>
                  Title
                  <input name="title" required />
                </label>
                <label>
                  Kind
                  <select name="kind">
                    {KINDS.map((value) => (
                      <option key={value} value={value}>
                        {label(value)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Campaign
                  <select name="campaignId">
                    <option value="">No campaign</option>
                    {overview.campaigns.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Brand voice
                  <input name="brandVoice" />
                </label>
                <label>
                  Source references (one per line)
                  <textarea name="sourceRefs" rows={2} />
                </label>
                <label>
                  Body
                  <textarea name="body" required rows={6} />
                </label>
                <button className="ae-button" disabled={busy}>
                  Save draft
                </button>
              </form>
              <form
                className="ae-form ae-growth__form"
                onSubmit={(event) => void createContent(event, true)}
              >
                <h3>Provider draft</h3>
                <p className="ae-muted">{overview.capabilities.contentGeneration.detail}</p>
                <label>
                  Title
                  <input name="title" required />
                </label>
                <label>
                  Kind
                  <select name="kind">
                    {KINDS.map((value) => (
                      <option key={value} value={value}>
                        {label(value)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Campaign
                  <select name="campaignId">
                    <option value="">No campaign</option>
                    {overview.campaigns.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Brief
                  <textarea name="brief" required rows={5} />
                </label>
                <label>
                  Source references (one per line)
                  <textarea name="sourceRefs" rows={2} />
                </label>
                <button
                  className="ae-button"
                  disabled={busy || !overview.capabilities.contentGeneration.available}
                >
                  Generate draft
                </button>
              </form>
            </div>
            {overview.content.map((entry) => (
              <article className="ae-growth__panel" key={entry.id}>
                <h3>
                  {entry.title}{' '}
                  <StatusPill tone={tone(entry.status)}>{label(entry.status)}</StatusPill>
                </h3>
                <p className="ae-muted">
                  {label(entry.kind)} · v{entry.version} ·{' '}
                  {entry.generatedBy === 'provider'
                    ? `provider draft (${entry.providerModel ?? 'model not recorded'})`
                    : 'owner draft'}
                </p>
                <p className="ae-growth__body">{entry.body}</p>
                {entry.sourceRefs.length ? (
                  <p className="ae-muted">Sources: {entry.sourceRefs.join(', ')}</p>
                ) : (
                  <p className="ae-muted">No source references were supplied.</p>
                )}
              </article>
            ))}
          </div>
        ) : null}
        {tab === 'leads' ? (
          <div className="ae-growth__stack">
            <form className="ae-form ae-growth__form" onSubmit={createLead}>
              <h3>Record a lead</h3>
              <div className="ae-form__grid">
                <label>
                  Name
                  <input name="name" required />
                </label>
                <label>
                  Email
                  <input name="email" type="email" />
                </label>
                <label>
                  Company
                  <input name="company" />
                </label>
                <label>
                  Source
                  <input name="source" placeholder="event, referral, utm" />
                </label>
                <label>
                  Campaign
                  <select name="campaignId">
                    <option value="">No campaign</option>
                    {overview.campaigns.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Consent
                  <select name="consentStatus">
                    <option value="unknown">Unknown</option>
                    <option value="granted">Granted</option>
                    <option value="withdrawn">Withdrawn</option>
                    <option value="not_required">Not required</option>
                  </select>
                </label>
                <label>
                  Consent source
                  <input name="consentSource" />
                </label>
                <label>
                  Follow-up due
                  <input name="followUpDueAt" type="date" />
                </label>
              </div>
              <button className="ae-button" disabled={busy}>
                Record lead
              </button>
              <p className="ae-muted">
                Creating a lead never sends a message. Unknown consent is shown honestly and is not
                treated as granted.
              </p>
            </form>
            {overview.leads.map((lead) => (
              <article className="ae-growth__panel" key={lead.id}>
                <h3>
                  Lead <StatusPill tone={tone(lead.status)}>{label(lead.status)}</StatusPill>
                </h3>
                <p className="ae-muted">
                  Source: {lead.source} · attribution: {label(lead.attributionMethod)} · consent:{' '}
                  <StatusPill tone={tone(lead.consentStatus)}>
                    {label(lead.consentStatus)}
                  </StatusPill>
                </p>
                {lead.status !== 'converted' && lead.status !== 'suppressed' ? (
                  <button
                    type="button"
                    className="ae-button ae-button--secondary"
                    disabled={busy}
                    onClick={() => void convertLead(lead)}
                  >
                    Record conversion
                  </button>
                ) : null}
              </article>
            ))}
          </div>
        ) : null}
        {tab === 'experiments' ? (
          <div className="ae-growth__stack">
            <form className="ae-form ae-growth__form" onSubmit={createExperiment}>
              <h3>New experiment</h3>
              <div className="ae-form__grid">
                <label>
                  Title
                  <input name="title" required />
                </label>
                <label>
                  Campaign
                  <select name="campaignId">
                    <option value="">No campaign</option>
                    {overview.campaigns.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Primary metric
                  <select name="primaryMetric">
                    {METRICS.map((value) => (
                      <option key={value} value={value}>
                        {label(value)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label>
                Hypothesis
                <textarea name="hypothesis" required rows={2} />
              </label>
              <label>
                Intervention
                <textarea name="intervention" required rows={2} />
              </label>
              <label>
                Control or comparison method
                <textarea name="controlMethod" rows={2} />
              </label>
              <label>
                Sample size and evidence limitations
                <textarea name="sampleSizeLimitations" rows={2} />
              </label>
              <button className="ae-button" disabled={busy}>
                Plan experiment
              </button>
            </form>
            <div className="ae-growth__grid">
              <form className="ae-form ae-growth__form" onSubmit={addObservation}>
                <h3>Record observation</h3>
                <label>
                  Experiment
                  <select name="experimentId" required>
                    {overview.experiments.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Metric
                  <select name="metric">
                    {METRICS.map((value) => (
                      <option key={value} value={value}>
                        {label(value)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Value
                  <input name="value" type="number" step="any" />
                </label>
                <label>
                  Unit
                  <input name="unit" placeholder="count" />
                </label>
                <label>
                  Source
                  <input name="source" required />
                </label>
                <label>
                  Period start
                  <input name="periodStart" type="date" required />
                </label>
                <label>
                  Period end
                  <input name="periodEnd" type="date" required />
                </label>
                <label>
                  Verification
                  <select name="verificationStatus">
                    <option value="manual">Manual</option>
                    <option value="unverified">Unverified</option>
                    <option value="provider_reported">Provider reported</option>
                    <option value="verified">Verified</option>
                  </select>
                </label>
                <button className="ae-button" disabled={busy || overview.experiments.length === 0}>
                  Record observation
                </button>
              </form>
              <form className="ae-form ae-growth__form" onSubmit={completeExperiment}>
                <h3>Complete experiment</h3>
                <label>
                  Experiment
                  <select name="experimentId" required>
                    {overview.experiments.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Result
                  <textarea name="result" required rows={3} />
                </label>
                <label>
                  Decision
                  <textarea name="decision" rows={2} />
                </label>
                <button className="ae-button" disabled={busy || overview.experiments.length === 0}>
                  Complete
                </button>
                <p className="ae-muted">
                  Completion requires a result and at least one recorded observation.
                </p>
              </form>
            </div>
            {overview.experiments.map((experiment) => (
              <article className="ae-growth__panel" key={experiment.id}>
                <h3>
                  {experiment.title}{' '}
                  <StatusPill tone={tone(experiment.status)}>{label(experiment.status)}</StatusPill>
                </h3>
                <p>{experiment.hypothesis}</p>
                <p className="ae-muted">
                  Primary metric: {label(experiment.primaryMetric)} · control:{' '}
                  {experiment.controlMethod || 'not recorded'}
                </p>
                <p className="ae-muted">
                  {experiment.sampleSizeLimitations || 'No sample-size limitation was recorded.'}
                </p>
                {experiment.result ? (
                  <p>
                    <strong>Result:</strong> {experiment.result}
                  </p>
                ) : (
                  <p className="ae-muted">No result recorded. A hypothesis is not a finding.</p>
                )}
              </article>
            ))}
          </div>
        ) : null}
        {tab === 'sources' ? (
          <div className="ae-growth__stack">
            <article className="ae-growth__panel">
              <h3>Verified analytics sources</h3>
              <p className="ae-muted">
                A source is added only after the existing Google connection returns a real GA4 or
                Search Console report for that property. Read-only scopes are requested. This page
                never asks for Google credentials and never touches CARAVAN data.
              </p>
              <form className="ae-growth__actions" onSubmit={(event) => void connectSource(event)}>
                <label>
                  Provider
                  <select
                    name="provider"
                    value={sourceProvider}
                    onChange={(event) => setSourceProvider(event.target.value)}
                  >
                    <option value="google_analytics_4">Google Analytics 4</option>
                    <option value="google_search_console">Google Search Console</option>
                  </select>
                </label>
                <label>
                  Property id or site URL
                  <input name="propertyRef" required placeholder="GA4 ID or Search Console site" />
                </label>
                <button type="submit" className="ae-button" disabled={busy}>
                  Connect and validate
                </button>
              </form>
            </article>
            {overview.externalSources.length === 0 ? (
              <p className="ae-muted">
                No external growth source is connected. Stored metrics remain manual until a source
                is verified and synced.
              </p>
            ) : (
              overview.externalSources.map((source) => {
                const connection = source.connection;
                const runs = overview.externalSyncRuns.filter(
                  (entry) => entry.connectionId === connection.id,
                );
                return (
                  <article key={connection.id} className="ae-growth__panel">
                    <div className="ae-growth__actions">
                      <h3>
                        {connection.provider === 'google_analytics_4'
                          ? 'Google Analytics 4'
                          : 'Google Search Console'}{' '}
                        · {connection.propertyLabel}
                      </h3>
                      <StatusPill
                        tone={
                          source.state === 'verified'
                            ? 'positive'
                            : source.state === 'stale' || source.state === 'unverified'
                              ? 'warning'
                              : 'danger'
                        }
                      >
                        {source.state}
                      </StatusPill>
                    </div>
                    <p className="ae-muted">
                      {connection.accountLabel} · {connection.propertyRef}
                    </p>
                    <p>{source.detail}</p>
                    <p className="ae-muted">
                      Last verified: {connection.lastVerifiedAt ?? 'never'} · Last successful sync:{' '}
                      {connection.lastSuccessAt ?? 'never'} · Freshness:{' '}
                      {source.freshnessDays === null ? 'unknown' : `${source.freshnessDays} day(s)`}
                    </p>
                    <p className="ae-muted">
                      Scopes: {connection.scopes.join(', ') || 'none recorded'}
                    </p>
                    <form
                      className="ae-growth__actions"
                      onSubmit={(event) => void syncSource(event, connection.id)}
                    >
                      <label>
                        Start date
                        <input name="startDate" type="date" />
                      </label>
                      <label>
                        End date
                        <input name="endDate" type="date" />
                      </label>
                      <button type="submit" className="ae-button" disabled={busy}>
                        Sync now
                      </button>
                    </form>
                    <div className="ae-growth__actions">
                      <button
                        type="button"
                        className="ae-button"
                        disabled={busy}
                        onClick={() => void verifySource(connection.id)}
                      >
                        Revalidate
                      </button>
                      <button
                        type="button"
                        className="ae-button"
                        disabled={busy}
                        onClick={() => void disconnectSource(connection.id)}
                      >
                        Disconnect
                      </button>
                    </div>
                    {runs.length > 0 ? (
                      <details>
                        <summary>Sync history</summary>
                        <ul>
                          {runs.map((run) => (
                            <li key={run.id} className="ae-muted">
                              {run.startedAt} · {run.status} · {run.recordsWritten} written ·{' '}
                              {run.recordsDeduplicated} duplicate(s)
                              {run.errorDetail ? ` · ${run.errorDetail}` : ''}
                            </li>
                          ))}
                        </ul>
                      </details>
                    ) : null}
                    <ul>
                      {source.limitations.map((entry) => (
                        <li key={entry} className="ae-muted">
                          {entry}
                        </li>
                      ))}
                    </ul>
                  </article>
                );
              })
            )}
          </div>
        ) : null}
        {tab === 'analytics' ? (
          <div className="ae-growth__stack">
            <div className="ae-growth__actions">
              <label>
                Campaign
                <select
                  value={analyticsCampaign}
                  onChange={(event) => setAnalyticsCampaign(event.target.value)}
                >
                  <option value="">Choose a campaign</option>
                  {overview.campaigns.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.title}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="ae-button"
                disabled={busy}
                onClick={() => void loadAnalytics()}
              >
                Load analytics
              </button>
            </div>
            {analytics ? (
              <article className="ae-growth__panel">
                <h3>Measured performance</h3>
                <p className="ae-muted">{analytics.derived.detail}</p>
                <div className="ae-growth__metrics">
                  {analytics.metrics.map((entry) => (
                    <div key={entry.metric}>
                      <strong>{entry.value === null ? 'Not recorded' : entry.value}</strong>
                      <span>
                        {label(entry.metric)} · {entry.verification}
                      </span>
                      <small>
                        {entry.sources.join(', ') || 'No source'} · {entry.sampleCount} sample(s)
                      </small>
                    </div>
                  ))}
                </div>
                <p className="ae-muted">
                  Conversion rate: {analytics.derived.conversionRate ?? 'unavailable'} · Cost per
                  lead: {analytics.derived.costPerLead ?? 'unavailable'} · CAC:{' '}
                  {analytics.derived.customerAcquisitionCost ?? 'unavailable'} · ROAS:{' '}
                  {analytics.derived.returnOnAdSpend ?? 'unavailable'}
                </p>
                <ul>
                  {analytics.limitations.map((entry) => (
                    <li key={entry} className="ae-muted">
                      {entry}
                    </li>
                  ))}
                </ul>
              </article>
            ) : (
              <p className="ae-muted">
                Choose a campaign and load stored measurements. Missing values remain missing.
              </p>
            )}
            <article className="ae-growth__panel">
              <h3>External provider analytics</h3>
              <p className="ae-muted">
                Provider-reported observations from verified sources. These are kept separate from
                CRM conversions and are never combined across provider definitions.
              </p>
              <button
                type="button"
                className="ae-button"
                disabled={externalLoading}
                onClick={() => void loadExternalAnalytics()}
              >
                {externalLoading ? 'Refreshing…' : 'Refresh provider analytics'}
              </button>
              {externalAnalytics ? (
                externalAnalytics.metrics.length === 0 ? (
                  <p className="ae-muted">
                    No external observations are stored for the last 30 days. Connect a source and
                    run a sync.
                  </p>
                ) : (
                  <div className="ae-growth__metrics">
                    {externalAnalytics.metrics.map((entry) => (
                      <div
                        key={`${entry.provider}:${entry.section}:${entry.metric}:${entry.unit}:${entry.currency ?? ''}`}
                      >
                        <strong>{entry.value === null ? 'Unavailable' : entry.value}</strong>
                        <span>
                          {entry.provider} · {entry.section.replaceAll('_', ' ')} · {entry.metric} ·{' '}
                          {entry.unit || 'unitless'}
                        </span>
                        <small>
                          {entry.verification} · {entry.sampleCount} observation(s) ·{' '}
                          {entry.aggregation}
                          {entry.currency ? ` · ${entry.currency}` : ''}
                        </small>
                      </div>
                    ))}
                  </div>
                )
              ) : (
                <p className="ae-muted">
                  {externalLoading
                    ? 'Loading provider analytics…'
                    : 'Provider analytics have not loaded yet.'}
                </p>
              )}
              {externalAnalytics ? (
                <ul>
                  {externalAnalytics.limitations.map((entry) => (
                    <li key={entry} className="ae-muted">
                      {entry}
                    </li>
                  ))}
                </ul>
              ) : null}
            </article>
          </div>
        ) : null}
      </div>
    </section>
  );
}
