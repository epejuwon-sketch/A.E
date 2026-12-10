'use client';

import { useState } from 'react';

import { StatusPill } from '@/components/ui/StatusPill';
import { ApiError, api } from '@/lib/client/api';
import {
  BUSINESS_MODEL_LABELS,
  CONFIDENCE_LABELS,
  DIFFICULTY_LABELS,
  EVIDENCE_LEVEL_LABELS,
  EXPERIMENT_CHANNELS,
  MARKET_RESEARCH_LABELS,
  MONITOR_TYPE_LABELS,
  OPPORTUNITY_LABELS,
  REPORT_TYPE_LABELS,
  RESEARCH_EVIDENCE_NOTE,
} from '@/lib/modules/business-intelligence/catalog';
import type {
  BusinessConfidence,
  BusinessModelType,
  BusinessOverview,
  BusinessReportRecord,
  BusinessResearchStatus,
  BusinessWorkspaceRecord,
  CompetitorRecord,
  CreateMarketResearchInput,
  Difficulty,
  EvidenceLevel,
  MarketResearchKind,
  MonitorType,
  OpportunityType,
  ReportType,
} from '@/lib/modules/business-intelligence/types';

const TABS = [
  ['overview', 'Overview'],
  ['markets', 'Markets'],
  ['competitors', 'Competitors'],
  ['customers', 'Customers'],
  ['models', 'Models'],
  ['opportunities', 'Opportunities'],
  ['growth', 'Growth'],
  ['marketing', 'Marketing'],
  ['reports', 'Reports'],
  ['monitors', 'Monitors'],
] as const;

type Tab = (typeof TABS)[number][0];

function values(form: HTMLFormElement): FormData {
  return new FormData(form);
}

function text(data: FormData, key: string): string {
  const value = data.get(key);
  return typeof value === 'string' ? value.trim() : '';
}

function optional(data: FormData, key: string): string | null {
  const value = text(data, key);
  return value ? value : null;
}

function lines(value: string): string[] {
  return value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function comma(value: string): string[] {
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function researchTone(
  status: BusinessResearchStatus,
): 'neutral' | 'positive' | 'warning' | 'danger' {
  if (status === 'completed') return 'positive';
  if (status === 'failed') return 'danger';
  if (status === 'blocked' || status === 'needs_review') return 'warning';
  return 'neutral';
}

function formatDate(value: string | null): string {
  if (!value) return 'not yet';
  try {
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
      new Date(value),
    );
  } catch {
    return value;
  }
}

function priorityTone(priority: string): 'high' | 'medium' | 'low' {
  return priority === 'high' ? 'high' : priority === 'medium' ? 'medium' : 'low';
}

export function BusinessIntelligenceWorkspace({ initial }: { initial: BusinessOverview }) {
  const [data, setData] = useState(initial);
  const [workspaceId, setWorkspaceId] = useState(initial.workspace?.id ?? '');
  const [tab, setTab] = useState<Tab>('overview');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openReport, setOpenReport] = useState<BusinessReportRecord | null>(null);
  const [selectedCompetitors, setSelectedCompetitors] = useState<string[]>([]);
  const [comparison, setComparison] = useState<{
    competitors: Array<{
      competitorId: string;
      name: string;
      positioning: string | null;
      pricingSummary: string | null;
      businessModel: string | null;
      strengths: string[];
      weaknesses: string[];
      risks: string[];
      evidenceLevel: EvidenceLevel;
      observationCount: number;
    }>;
    sources: Array<{ title: string; url: string }>;
    unknowns: string[];
    disclaimer: string;
  } | null>(null);

  async function reload(id = workspaceId) {
    if (!id) return;
    const result = await api.get<{ overview: BusinessOverview }>(
      `/api/business-intelligence/workspaces/${id}`,
    );
    setData(result.overview);
    setWorkspaceId(result.overview.workspace?.id ?? '');
  }

  async function run(key: string, action: () => Promise<void>, success: string) {
    setBusy(key);
    setError(null);
    setMessage(null);
    try {
      await action();
      setMessage(success);
      await reload();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The request could not be completed.');
    } finally {
      setBusy(null);
    }
  }

  const workspace = data.workspace;

  async function createWorkspace(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = values(form);
    await run(
      'workspace',
      async () => {
        const result = await api.post<{ workspace: BusinessWorkspaceRecord }>(
          '/api/business-intelligence/workspaces',
          {
            name: text(formData, 'name'),
            businessName: text(formData, 'businessName'),
            industry: optional(formData, 'industry'),
            geography: optional(formData, 'geography'),
            stage: text(formData, 'stage') || 'idea',
            targetCustomer: optional(formData, 'targetCustomer'),
            description: optional(formData, 'description') ?? undefined,
          },
        );
        form.reset();
        setWorkspaceId(result.workspace.id);
        await reload(result.workspace.id);
      },
      'Business workspace created.',
    );
  }

  async function switchWorkspace(nextId: string) {
    setWorkspaceId(nextId);
    setComparison(null);
    setSelectedCompetitors([]);
    setBusy('workspace-switch');
    setError(null);
    try {
      await reload(nextId);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The workspace could not be loaded.');
    } finally {
      setBusy(null);
    }
  }

  async function createMarketResearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace) return;
    const form = event.currentTarget;
    const formData = values(form);
    const payload: CreateMarketResearchInput = {
      researchKind: text(formData, 'researchKind') as MarketResearchKind,
      industry: optional(formData, 'industry'),
      country: optional(formData, 'country'),
      customerSegment: optional(formData, 'customerSegment'),
      productCategory: optional(formData, 'productCategory'),
      problem: optional(formData, 'problem'),
    };
    await run(
      'market',
      async () => {
        const result = await api.post<{ record: unknown; limitation: string | null }>(
          `/api/business-intelligence/workspaces/${workspace.id}/market-research`,
          payload,
        );
        form.reset();
        if (result.limitation) setError(result.limitation);
      },
      'Market research record saved. Check its status before treating findings as evidence.',
    );
  }

  async function refreshMarketResearch(id: string) {
    await run(
      `refresh-${id}`,
      async () => {
        await api.post(`/api/business-intelligence/market-research/${id}/refresh`);
      },
      'Market research status refreshed from the research engine.',
    );
  }

  async function createCompetitor(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace) return;
    const form = event.currentTarget;
    const formData = values(form);
    await run(
      'competitor',
      async () => {
        await api.post(`/api/business-intelligence/workspaces/${workspace.id}/competitors`, {
          name: text(formData, 'name'),
          websiteUrl: optional(formData, 'websiteUrl'),
          industry: optional(formData, 'industry'),
          geography: optional(formData, 'geography'),
          positioning: optional(formData, 'positioning'),
          pricingSummary: optional(formData, 'pricingSummary'),
          evidenceLevel: text(formData, 'evidenceLevel') as EvidenceLevel,
        });
        form.reset();
      },
      'Competitor profile saved. A profile is not proof of private performance.',
    );
  }

  async function researchCompetitor(id: string) {
    await run(
      `competitor-research-${id}`,
      async () => {
        const result = await api.post<{ limitation: string | null }>(
          `/api/business-intelligence/competitors/${id}/research`,
        );
        if (result.limitation) setError(result.limitation);
      },
      'Competitor research requested. Findings remain evidence, not conclusions.',
    );
  }

  async function addObservation(
    event: React.FormEvent<HTMLFormElement>,
    competitor: CompetitorRecord,
  ) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = values(form);
    await run(
      `observation-${competitor.id}`,
      async () => {
        const result = await api.post<{ duplicate: boolean }>(
          `/api/business-intelligence/competitors/${competitor.id}/observations`,
          {
            observationType: text(formData, 'observationType'),
            title: text(formData, 'title'),
            summary: text(formData, 'summary'),
            sourceUrl: optional(formData, 'sourceUrl'),
            evidenceLevel: text(formData, 'evidenceLevel') as EvidenceLevel,
          },
        );
        form.reset();
        if (result.duplicate)
          setMessage('That observation already exists. Duplicate alert avoided.');
      },
      'Competitor observation recorded.',
    );
  }

  async function compare() {
    if (!workspace || selectedCompetitors.length < 2) return;
    await run(
      'compare',
      async () => {
        const result = await api.post<{ comparison: typeof comparison }>(
          '/api/business-intelligence/competitors/compare',
          { workspaceId: workspace.id, competitorIds: selectedCompetitors },
        );
        setComparison(result.comparison);
      },
      'Comparison generated from stored evidence.',
    );
  }

  async function createCustomer(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace) return;
    const form = event.currentTarget;
    const formData = values(form);
    await run(
      'customer',
      async () => {
        await api.post(`/api/business-intelligence/workspaces/${workspace.id}/customers`, {
          segmentName: text(formData, 'segmentName'),
          geography: optional(formData, 'geography'),
          problemStatement: text(formData, 'problemStatement'),
          evidenceLevel: text(formData, 'evidenceLevel') as EvidenceLevel,
          confidence: text(formData, 'confidence') as BusinessConfidence,
          inferredCharacteristics: comma(text(formData, 'inferredCharacteristics')),
        });
        form.reset();
      },
      'Customer research hypothesis saved.',
    );
  }

  async function createModel(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace) return;
    const form = event.currentTarget;
    const formData = values(form);
    await run(
      'model',
      async () => {
        await api.post(`/api/business-intelligence/workspaces/${workspace.id}/models`, {
          name: text(formData, 'name'),
          modelType: text(formData, 'modelType') as BusinessModelType,
          description: text(formData, 'description'),
          revenueSources: comma(text(formData, 'revenueSources')),
          costStructure: comma(text(formData, 'costStructure')),
          assumptions: lines(text(formData, 'assumptions')),
          risks: comma(text(formData, 'risks')),
          evidenceLevel: text(formData, 'evidenceLevel') as EvidenceLevel,
        });
        form.reset();
      },
      'Business model analysis saved with explicit assumptions.',
    );
  }

  async function createOpportunity(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace) return;
    const form = event.currentTarget;
    const formData = values(form);
    await run(
      'opportunity',
      async () => {
        await api.post(`/api/business-intelligence/workspaces/${workspace.id}/opportunities`, {
          title: text(formData, 'title'),
          description: text(formData, 'description'),
          opportunityType: text(formData, 'opportunityType') as OpportunityType,
          difficulty: text(formData, 'difficulty') as Difficulty,
          confidence: text(formData, 'confidence') as BusinessConfidence,
          market: optional(formData, 'market'),
          customer: optional(formData, 'customer'),
          validationExperiment: text(formData, 'validationExperiment'),
          evidence: lines(text(formData, 'evidence')).map((claim) => ({
            claim,
            sourceUrl: null,
            sourceTitle: null,
            researchId: null,
            evidenceId: null,
          })),
        });
        form.reset();
      },
      'Opportunity saved with a validation priority, not a viability claim.',
    );
  }

  async function convertOpportunity(id: string, mode: 'plan' | 'monitor') {
    await run(
      `convert-${id}`,
      async () => {
        const result = await api.post<{ conversion: { converted: boolean; detail: string } }>(
          `/api/business-intelligence/opportunities/${id}/convert`,
          { mode },
        );
        if (!result.conversion.converted) setError(result.conversion.detail);
        else setMessage(result.conversion.detail);
      },
      'Opportunity converted.',
    );
  }

  async function createGrowthPlan(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace) return;
    const form = event.currentTarget;
    const formData = values(form);
    const milestones = lines(text(formData, 'milestones')).map((line) => {
      const [title, dueAt] = line.split('|').map((part) => part.trim());
      return { title, dueAt: dueAt || null, status: 'pending' as const, verified: false };
    });
    await run(
      'growth',
      async () => {
        await api.post(`/api/business-intelligence/workspaces/${workspace.id}/growth-plans`, {
          title: text(formData, 'title'),
          objective: text(formData, 'objective'),
          horizon: text(formData, 'horizon'),
          milestones,
          targets: comma(text(formData, 'targets')),
          risks: comma(text(formData, 'risks')),
          measurementMethods: comma(text(formData, 'measurementMethods')),
        });
        form.reset();
      },
      'Growth plan saved. Completion remains blocked until milestones are verified.',
    );
  }

  async function setMilestoneVerified(plan: BusinessPlanLike, index: number, verified: boolean) {
    const milestones = plan.milestones.map((milestone, position) =>
      position === index
        ? {
            ...milestone,
            verified,
            status: verified ? ('completed' as const) : ('pending' as const),
          }
        : milestone,
    );
    await run(
      `milestone-${plan.id}-${index}`,
      async () => {
        await api.patch(`/api/business-intelligence/growth-plans/${plan.id}`, { milestones });
      },
      verified ? 'Milestone marked verified.' : 'Milestone verification removed.',
    );
  }

  async function setGrowthStatus(plan: BusinessPlanLike, status: string) {
    await run(
      `growth-status-${plan.id}`,
      async () => {
        await api.patch(`/api/business-intelligence/growth-plans/${plan.id}`, { status });
      },
      `Growth plan marked ${status}.`,
    );
  }

  async function completeGrowthPlan(
    event: React.FormEvent<HTMLFormElement>,
    plan: BusinessPlanLike,
  ) {
    event.preventDefault();
    const formData = values(event.currentTarget);
    await run(
      `complete-growth-${plan.id}`,
      async () => {
        await api.patch(`/api/business-intelligence/growth-plans/${plan.id}`, {
          status: 'completed',
          verifiedResult: text(formData, 'verifiedResult'),
        });
      },
      'Growth plan completed with a verified result.',
    );
  }

  async function createExperiment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace) return;
    const form = event.currentTarget;
    const formData = values(form);
    await run(
      'experiment',
      async () => {
        await api.post(`/api/business-intelligence/workspaces/${workspace.id}/experiments`, {
          title: text(formData, 'title'),
          hypothesis: text(formData, 'hypothesis'),
          targetAudience: text(formData, 'targetAudience'),
          channel: text(formData, 'channel'),
          activity: text(formData, 'activity'),
          successMetric: text(formData, 'successMetric'),
          measurementPeriod: text(formData, 'measurementPeriod'),
          risks: comma(text(formData, 'risks')),
        });
        form.reset();
      },
      'Experiment planned. Planning is not execution.',
    );
  }

  async function updateExperiment(
    id: string,
    input: { status?: string; resultSummary?: string; resultVerified?: boolean },
  ) {
    await run(
      `experiment-${id}`,
      async () => {
        await api.patch(`/api/business-intelligence/experiments/${id}`, input);
      },
      'Experiment updated.',
    );
  }

  async function completeExperiment(event: React.FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    const formData = values(event.currentTarget);
    await updateExperiment(id, {
      status: 'completed',
      resultSummary: text(formData, 'resultSummary'),
      resultVerified: formData.get('resultVerified') === 'on',
    });
  }

  async function generateReport(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace) return;
    const form = event.currentTarget;
    const formData = values(form);
    await run(
      'report',
      async () => {
        const result = await api.post<{ report: BusinessReportRecord }>(
          `/api/business-intelligence/workspaces/${workspace.id}/reports`,
          {
            reportType: text(formData, 'reportType') as ReportType,
            title: optional(formData, 'title') ?? undefined,
          },
        );
        setOpenReport(result.report);
      },
      'Versioned business report generated from stored evidence.',
    );
  }

  async function createMonitor(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace) return;
    const form = event.currentTarget;
    const formData = values(form);
    await run(
      'monitor',
      async () => {
        const result = await api.post<{ monitor: { errorDetail: string | null } }>(
          `/api/business-intelligence/workspaces/${workspace.id}/monitors`,
          {
            name: text(formData, 'name'),
            monitorType: text(formData, 'monitorType') as MonitorType,
            target: text(formData, 'target'),
            objective: optional(formData, 'objective'),
            cadence: text(formData, 'cadence'),
          },
        );
        form.reset();
        if (result.monitor.errorDetail) setError(result.monitor.errorDetail);
      },
      'Business monitor saved.',
    );
  }

  async function monitorAction(id: string, action: 'pause' | 'resume' | 'archive' | 'refresh') {
    await run(
      `monitor-${id}`,
      async () => {
        await api.post(`/api/business-intelligence/monitors/${id}/action`, { action });
      },
      `Monitor ${action === 'refresh' ? 'refreshed' : `${action}d`}.`,
    );
  }

  return (
    <div className="ae-page ae-business">
      <div className="ae-page__inner ae-page__inner--wide">
        <header className="ae-business__hero">
          <span className="ae-eyebrow">Enterprise intelligence</span>
          <h1 className="ae-title">Business Intelligence</h1>
          <p className="ae-lede">
            Understand markets, test assumptions and grow with evidence. Research remains
            source-backed; opportunities remain hypotheses until validated.
          </p>
          <div className="ae-business__status">
            <StatusPill tone={data.status.research.available ? 'positive' : 'warning'}>
              Research {data.status.research.available ? 'available' : 'not verified'}
            </StatusPill>
            <StatusPill tone="neutral">{data.status.workspaces} workspaces</StatusPill>
            <StatusPill tone="neutral">{data.status.reports} reports</StatusPill>
            <StatusPill tone={data.status.activeMonitors > 0 ? 'positive' : 'neutral'}>
              {data.status.activeMonitors} active monitors
            </StatusPill>
          </div>
          <p className="ae-business__notice">{data.status.detail}</p>
        </header>

        {message ? (
          <p className="ae-business__notice ae-business__notice--ok" role="status">
            {message}
          </p>
        ) : null}
        {error ? (
          <p className="ae-business__notice ae-business__notice--error" role="alert">
            {error}
          </p>
        ) : null}

        {data.workspaces.length > 0 ? (
          <div className="ae-business__workspace-select" style={{ marginTop: 'var(--ae-space-4)' }}>
            <label className="ae-field" style={{ flex: '1 1 16rem' }}>
              <span className="ae-field__label">Workspace</span>
              <select
                className="ae-input"
                value={workspaceId}
                onChange={(event) => void switchWorkspace(event.target.value)}
                disabled={busy === 'workspace-switch'}
              >
                {data.workspaces.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name} — {entry.businessName}
                  </option>
                ))}
              </select>
            </label>
            <details>
              <summary className="ae-button ae-button--sm ae-button--quiet">Add workspace</summary>
              <form
                className="ae-business__form"
                onSubmit={createWorkspace}
                style={{ marginTop: 'var(--ae-space-3)' }}
              >
                <WorkspaceFields />
                <button className="ae-button" type="submit" disabled={busy === 'workspace'}>
                  {busy === 'workspace' ? 'Creating…' : 'Create workspace'}
                </button>
              </form>
            </details>
          </div>
        ) : (
          <section className="ae-section" aria-labelledby="business-start">
            <h2 className="ae-section__title" id="business-start">
              Start with a business workspace
            </h2>
            <div className="ae-card">
              <div className="ae-card__body">
                <p className="ae-lede">
                  A workspace keeps market research, competitor evidence, customer hypotheses,
                  growth plans and reports separate from unrelated personal work.
                </p>
                <form className="ae-business__form" onSubmit={createWorkspace}>
                  <WorkspaceFields />
                  <button className="ae-button" type="submit" disabled={busy === 'workspace'}>
                    {busy === 'workspace' ? 'Creating…' : 'Create workspace'}
                  </button>
                </form>
              </div>
            </div>
          </section>
        )}

        {workspace ? (
          <>
            <div
              className="ae-business__tabs"
              role="tablist"
              aria-label="Business intelligence sections"
            >
              {TABS.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  className="ae-business__tab"
                  onClick={() => setTab(id)}
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === 'overview' ? (
              <OverviewPanel data={data} onGenerateReport={() => setTab('reports')} />
            ) : null}

            {tab === 'markets' ? (
              <section className="ae-business__grid ae-business__grid--two">
                <div className="ae-business__panel">
                  <h3>New market research</h3>
                  <form className="ae-business__form" onSubmit={createMarketResearch}>
                    <label className="ae-field">
                      <span className="ae-field__label">Research focus</span>
                      <select className="ae-input" name="researchKind" defaultValue="industry">
                        {Object.entries(MARKET_RESEARCH_LABELS).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="ae-business__form-row">
                      <Field name="industry" label="Industry" placeholder="Financial technology" />
                      <Field name="country" label="Country or geography" placeholder="Nigeria" />
                    </div>
                    <div className="ae-business__form-row">
                      <Field
                        name="customerSegment"
                        label="Customer segment"
                        placeholder="Small businesses"
                      />
                      <Field
                        name="productCategory"
                        label="Product category"
                        placeholder="Payments software"
                      />
                    </div>
                    <label className="ae-field">
                      <span className="ae-field__label">Problem or question</span>
                      <textarea
                        className="ae-input ae-textarea"
                        name="problem"
                        rows={3}
                        maxLength={1000}
                      />
                    </label>
                    <button className="ae-button" type="submit" disabled={busy === 'market'}>
                      {busy === 'market' ? 'Launching…' : 'Launch research'}
                    </button>
                  </form>
                </div>
                <div className="ae-business__panel">
                  <h3>Market research records</h3>
                  <BusinessList
                    empty="No market research has been launched."
                    items={data.marketResearch}
                    render={(record) => (
                      <li key={record.id} className="ae-business__item">
                        <div className="ae-business__item-head">
                          <h4>{record.title}</h4>
                          <StatusPill tone={researchTone(record.status)}>
                            {record.status}
                          </StatusPill>
                        </div>
                        <p className="ae-business__meta">{record.objective}</p>
                        <div className="ae-business__meta">
                          <span>{MARKET_RESEARCH_LABELS[record.researchKind]}</span>
                          <span>Updated {formatDate(record.updatedAt)}</span>
                          {record.researchId ? (
                            <span>Research linked</span>
                          ) : (
                            <span>No research project</span>
                          )}
                        </div>
                        {record.errorDetail ? (
                          <p className="ae-business__notice ae-business__notice--error">
                            {record.errorDetail}
                          </p>
                        ) : null}
                        <div className="ae-business__actions">
                          <button
                            className="ae-button ae-button--sm ae-button--quiet"
                            type="button"
                            onClick={() => void refreshMarketResearch(record.id)}
                            disabled={busy === `refresh-${record.id}`}
                          >
                            Refresh status
                          </button>
                          {record.researchId ? (
                            <a
                              className="ae-button ae-button--sm ae-button--quiet"
                              href={`/research/${record.researchId}`}
                            >
                              Open research
                            </a>
                          ) : null}
                        </div>
                      </li>
                    )}
                  />
                </div>
              </section>
            ) : null}

            {tab === 'competitors' ? (
              <section className="ae-business__grid ae-business__grid--two">
                <div className="ae-business__panel">
                  <h3>Add competitor</h3>
                  <form className="ae-business__form" onSubmit={createCompetitor}>
                    <Field name="name" label="Competitor name" required />
                    <div className="ae-business__form-row">
                      <Field
                        name="websiteUrl"
                        label="Official website"
                        type="url"
                        placeholder="https://"
                      />
                      <Field name="industry" label="Industry" />
                    </div>
                    <div className="ae-business__form-row">
                      <Field name="geography" label="Geography" placeholder="Nigeria" />
                      <label className="ae-field">
                        <span className="ae-field__label">Evidence level</span>
                        <select className="ae-input" name="evidenceLevel" defaultValue="unknown">
                          {Object.entries(EVIDENCE_LEVEL_LABELS).map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <label className="ae-field">
                      <span className="ae-field__label">Public positioning</span>
                      <textarea
                        className="ae-input ae-textarea"
                        name="positioning"
                        rows={2}
                        maxLength={2000}
                      />
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Public pricing summary</span>
                      <textarea
                        className="ae-input ae-textarea"
                        name="pricingSummary"
                        rows={2}
                        maxLength={2000}
                      />
                    </label>
                    <button className="ae-button" type="submit" disabled={busy === 'competitor'}>
                      {busy === 'competitor' ? 'Saving…' : 'Save competitor'}
                    </button>
                  </form>
                </div>
                <div className="ae-business__panel">
                  <div className="ae-business__item-head">
                    <h3>Competitor profiles</h3>
                    <button
                      className="ae-button ae-button--sm ae-button--quiet"
                      type="button"
                      onClick={() => void compare()}
                      disabled={selectedCompetitors.length < 2 || busy === 'compare'}
                    >
                      Compare selected
                    </button>
                  </div>
                  <BusinessList
                    empty="No competitors recorded."
                    items={data.competitors}
                    render={(competitor) => (
                      <li key={competitor.id} className="ae-business__item">
                        <div className="ae-business__item-head">
                          <label className="ae-business__check">
                            <input
                              type="checkbox"
                              checked={selectedCompetitors.includes(competitor.id)}
                              onChange={(event) =>
                                setSelectedCompetitors((current) =>
                                  event.target.checked
                                    ? [...current, competitor.id]
                                    : current.filter((id) => id !== competitor.id),
                                )
                              }
                            />
                            <h4>{competitor.name}</h4>
                          </label>
                          <span
                            className={`ae-business__tag ae-business__tag--${priorityTone(
                              competitor.evidenceLevel === 'verified' ? 'low' : 'medium',
                            )}`}
                          >
                            {EVIDENCE_LEVEL_LABELS[competitor.evidenceLevel]}
                          </span>
                        </div>
                        <p className="ae-business__meta">
                          {competitor.positioning ?? 'Positioning not recorded.'}
                        </p>
                        <div className="ae-business__meta">
                          <span>Pricing: {competitor.pricingSummary ?? 'unknown'}</span>
                          <span>Updated {formatDate(competitor.updatedAt)}</span>
                        </div>
                        <div className="ae-business__actions">
                          <button
                            className="ae-button ae-button--sm ae-button--quiet"
                            type="button"
                            onClick={() => void researchCompetitor(competitor.id)}
                            disabled={busy === `competitor-research-${competitor.id}`}
                          >
                            Research public profile
                          </button>
                          {competitor.websiteUrl ? (
                            <a
                              className="ae-button ae-button--sm ae-button--quiet"
                              href={competitor.websiteUrl}
                              target="_blank"
                              rel="noreferrer noopener"
                            >
                              Website
                            </a>
                          ) : null}
                        </div>
                        <details style={{ marginTop: 'var(--ae-space-2)' }}>
                          <summary className="ae-button ae-button--sm ae-button--quiet">
                            Add observation
                          </summary>
                          <form
                            className="ae-business__form"
                            onSubmit={(event) => void addObservation(event, competitor)}
                          >
                            <label className="ae-field">
                              <span className="ae-field__label">Observation type</span>
                              <select
                                className="ae-input"
                                name="observationType"
                                defaultValue="announcement"
                              >
                                <option value="announcement">Announcement</option>
                                <option value="product_change">Product change</option>
                                <option value="market_expansion">Market expansion</option>
                                <option value="partnership">Partnership</option>
                                <option value="pricing_change">Pricing change</option>
                                <option value="funding">Funding</option>
                                <option value="other">Other</option>
                              </select>
                            </label>
                            <Field name="title" label="Title" required />
                            <label className="ae-field">
                              <span className="ae-field__label">Summary</span>
                              <textarea
                                className="ae-input ae-textarea"
                                name="summary"
                                rows={2}
                                required
                                maxLength={4000}
                              />
                            </label>
                            <div className="ae-business__form-row">
                              <Field
                                name="sourceUrl"
                                label="Source URL"
                                type="url"
                                placeholder="https://"
                              />
                              <label className="ae-field">
                                <span className="ae-field__label">Evidence level</span>
                                <select
                                  className="ae-input"
                                  name="evidenceLevel"
                                  defaultValue="source_reported"
                                >
                                  {Object.entries(EVIDENCE_LEVEL_LABELS).map(([value, label]) => (
                                    <option key={value} value={value}>
                                      {label}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            </div>
                            <button className="ae-button ae-button--sm" type="submit">
                              Save observation
                            </button>
                          </form>
                        </details>
                      </li>
                    )}
                  />
                  {comparison ? (
                    <div className="ae-business__notice">
                      <strong>Comparison</strong>
                      <div className="ae-business__list" style={{ marginTop: 'var(--ae-space-2)' }}>
                        {comparison.competitors.map((row) => (
                          <div key={row.competitorId} className="ae-business__item">
                            <strong>{row.name}</strong>
                            <p className="ae-business__meta">
                              {row.positioning ?? 'Positioning unknown'} · {row.observationCount}{' '}
                              observations · {EVIDENCE_LEVEL_LABELS[row.evidenceLevel]}
                            </p>
                          </div>
                        ))}
                      </div>
                      {comparison.unknowns.length > 0 ? (
                        <ul className="ae-business__meta">
                          {comparison.unknowns.map((unknown) => (
                            <li key={unknown}>{unknown}</li>
                          ))}
                        </ul>
                      ) : null}
                      <p className="ae-business__meta">{comparison.disclaimer}</p>
                    </div>
                  ) : null}
                </div>
              </section>
            ) : null}

            {tab === 'customers' ? (
              <section className="ae-business__grid ae-business__grid--two">
                <div className="ae-business__panel">
                  <h3>Customer hypothesis</h3>
                  <form className="ae-business__form" onSubmit={createCustomer}>
                    <Field
                      name="segmentName"
                      label="Segment"
                      required
                      placeholder="Small business owners"
                    />
                    <Field name="geography" label="Geography" placeholder="Nigeria" />
                    <label className="ae-field">
                      <span className="ae-field__label">Problem statement</span>
                      <textarea
                        className="ae-input ae-textarea"
                        name="problemStatement"
                        rows={3}
                        required
                      />
                    </label>
                    <div className="ae-business__form-row">
                      <label className="ae-field">
                        <span className="ae-field__label">Evidence level</span>
                        <select className="ae-input" name="evidenceLevel" defaultValue="hypothesis">
                          {Object.entries(EVIDENCE_LEVEL_LABELS).map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="ae-field">
                        <span className="ae-field__label">Confidence</span>
                        <select className="ae-input" name="confidence" defaultValue="unverified">
                          {Object.entries(CONFIDENCE_LABELS).map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <label className="ae-field">
                      <span className="ae-field__label">
                        Inferred characteristics (comma separated)
                      </span>
                      <textarea
                        className="ae-input ae-textarea"
                        name="inferredCharacteristics"
                        rows={2}
                      />
                    </label>
                    <button className="ae-button" type="submit" disabled={busy === 'customer'}>
                      Save hypothesis
                    </button>
                  </form>
                </div>
                <div className="ae-business__panel">
                  <h3>Customer research</h3>
                  <BusinessList
                    empty="No customer research recorded."
                    items={data.customerResearch}
                    render={(record) => (
                      <li key={record.id} className="ae-business__item">
                        <div className="ae-business__item-head">
                          <h4>{record.segmentName}</h4>
                          <StatusPill tone={record.status === 'validated' ? 'positive' : 'warning'}>
                            {record.status}
                          </StatusPill>
                        </div>
                        <p className="ae-business__meta">{record.problemStatement}</p>
                        <div className="ae-business__meta">
                          <span>{EVIDENCE_LEVEL_LABELS[record.evidenceLevel]}</span>
                          <span>{record.observedEvidence.length} observed evidence items</span>
                          <span>
                            {record.inferredCharacteristics.length} inferred characteristics
                          </span>
                        </div>
                      </li>
                    )}
                  />
                </div>
              </section>
            ) : null}

            {tab === 'models' ? (
              <section className="ae-business__grid ae-business__grid--two">
                <div className="ae-business__panel">
                  <h3>Analyse a business model</h3>
                  <form className="ae-business__form" onSubmit={createModel}>
                    <Field name="name" label="Model name" required />
                    <label className="ae-field">
                      <span className="ae-field__label">Model type</span>
                      <select className="ae-input" name="modelType" defaultValue="subscription">
                        {Object.entries(BUSINESS_MODEL_LABELS).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Description</span>
                      <textarea className="ae-input ae-textarea" name="description" rows={2} />
                    </label>
                    <div className="ae-business__form-row">
                      <Field name="revenueSources" label="Revenue sources (comma separated)" />
                      <Field name="costStructure" label="Cost structure (comma separated)" />
                    </div>
                    <label className="ae-field">
                      <span className="ae-field__label">Assumptions (one per line)</span>
                      <textarea className="ae-input ae-textarea" name="assumptions" rows={3} />
                    </label>
                    <Field name="risks" label="Risks (comma separated)" />
                    <button className="ae-button" type="submit" disabled={busy === 'model'}>
                      Save analysis
                    </button>
                  </form>
                </div>
                <div className="ae-business__panel">
                  <h3>Business model records</h3>
                  <BusinessList
                    empty="No business model analysis recorded."
                    items={data.businessModels}
                    render={(record) => (
                      <li key={record.id} className="ae-business__item">
                        <div className="ae-business__item-head">
                          <h4>{record.name}</h4>
                          <span className="ae-business__tag">
                            {BUSINESS_MODEL_LABELS[record.modelType]}
                          </span>
                        </div>
                        <p className="ae-business__meta">
                          {record.description || 'No description.'}
                        </p>
                        <div className="ae-business__meta">
                          <span>{record.assumptions.length} assumptions</span>
                          <span>{record.risks.length} risks</span>
                          <span>{EVIDENCE_LEVEL_LABELS[record.evidenceLevel]}</span>
                        </div>
                      </li>
                    )}
                  />
                </div>
              </section>
            ) : null}

            {tab === 'opportunities' ? (
              <section className="ae-business__grid ae-business__grid--two">
                <div className="ae-business__panel">
                  <h3>Save an opportunity</h3>
                  <form className="ae-business__form" onSubmit={createOpportunity}>
                    <Field name="title" label="Opportunity" required />
                    <label className="ae-field">
                      <span className="ae-field__label">Description</span>
                      <textarea
                        className="ae-input ae-textarea"
                        name="description"
                        rows={2}
                        required
                      />
                    </label>
                    <div className="ae-business__form-row">
                      <label className="ae-field">
                        <span className="ae-field__label">Opportunity type</span>
                        <select
                          className="ae-input"
                          name="opportunityType"
                          defaultValue="underserved_need"
                        >
                          {Object.entries(OPPORTUNITY_LABELS).map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="ae-field">
                        <span className="ae-field__label">Difficulty</span>
                        <select className="ae-input" name="difficulty" defaultValue="medium">
                          {Object.entries(DIFFICULTY_LABELS).map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <div className="ae-business__form-row">
                      <Field name="market" label="Market" />
                      <Field name="customer" label="Customer" />
                    </div>
                    <label className="ae-field">
                      <span className="ae-field__label">Evidence claims (one per line)</span>
                      <textarea className="ae-input ae-textarea" name="evidence" rows={3} />
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Validation experiment</span>
                      <textarea
                        className="ae-input ae-textarea"
                        name="validationExperiment"
                        rows={2}
                        required
                      />
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Confidence</span>
                      <select className="ae-input" name="confidence" defaultValue="unverified">
                        {Object.entries(CONFIDENCE_LABELS).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button className="ae-button" type="submit" disabled={busy === 'opportunity'}>
                      Save opportunity
                    </button>
                  </form>
                </div>
                <div className="ae-business__panel">
                  <h3>Opportunity pipeline</h3>
                  <BusinessList
                    empty="No opportunities saved."
                    items={data.opportunities}
                    render={(opportunity) => (
                      <li key={opportunity.id} className="ae-business__item">
                        <div className="ae-business__item-head">
                          <h4>{opportunity.title}</h4>
                          <span
                            className={`ae-business__tag ae-business__tag--${priorityTone(
                              opportunity.validationPriority,
                            )}`}
                          >
                            {opportunity.validationPriority} validation priority
                          </span>
                        </div>
                        <p className="ae-business__meta">{opportunity.description}</p>
                        <div className="ae-business__meta">
                          <span>{OPPORTUNITY_LABELS[opportunity.opportunityType]}</span>
                          <span>{opportunity.evidence.length} evidence items</span>
                          <span>{CONFIDENCE_LABELS[opportunity.confidence]}</span>
                          <span>{opportunity.status}</span>
                        </div>
                        <p className="ae-business__meta">
                          Validate: {opportunity.validationExperiment}
                        </p>
                        <div className="ae-business__actions">
                          <button
                            className="ae-button ae-button--sm ae-button--quiet"
                            type="button"
                            onClick={() => void convertOpportunity(opportunity.id, 'plan')}
                            disabled={busy === `convert-${opportunity.id}`}
                          >
                            Convert to plan
                          </button>
                          <button
                            className="ae-button ae-button--sm ae-button--quiet"
                            type="button"
                            onClick={() => void convertOpportunity(opportunity.id, 'monitor')}
                            disabled={busy === `convert-${opportunity.id}`}
                          >
                            Create validation monitor
                          </button>
                        </div>
                      </li>
                    )}
                  />
                </div>
              </section>
            ) : null}

            {tab === 'growth' ? (
              <section className="ae-business__grid ae-business__grid--two">
                <div className="ae-business__panel">
                  <h3>New growth plan</h3>
                  <form className="ae-business__form" onSubmit={createGrowthPlan}>
                    <Field name="title" label="Plan title" required />
                    <label className="ae-field">
                      <span className="ae-field__label">Objective</span>
                      <textarea
                        className="ae-input ae-textarea"
                        name="objective"
                        rows={2}
                        required
                      />
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Horizon</span>
                      <select className="ae-input" name="horizon" defaultValue="short">
                        <option value="short">Short term</option>
                        <option value="medium">Medium term</option>
                        <option value="long">Long term</option>
                      </select>
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">
                        Milestones (one per line: title | due date)
                      </span>
                      <textarea
                        className="ae-input ae-textarea"
                        name="milestones"
                        rows={3}
                        required
                      />
                    </label>
                    <div className="ae-business__form-row">
                      <Field name="targets" label="Targets (comma separated)" />
                      <Field name="risks" label="Risks (comma separated)" />
                    </div>
                    <Field
                      name="measurementMethods"
                      label="Measurement methods (comma separated)"
                    />
                    <button className="ae-button" type="submit" disabled={busy === 'growth'}>
                      Save growth plan
                    </button>
                  </form>
                </div>
                <div className="ae-business__panel">
                  <h3>Growth plans</h3>
                  <BusinessList
                    empty="No growth plans recorded."
                    items={data.growthPlans}
                    render={(plan) => (
                      <li key={plan.id} className="ae-business__item">
                        <div className="ae-business__item-head">
                          <h4>{plan.title}</h4>
                          <StatusPill tone={plan.status === 'completed' ? 'positive' : 'neutral'}>
                            {plan.status}
                          </StatusPill>
                        </div>
                        <p className="ae-business__meta">{plan.objective}</p>
                        <div className="ae-business__meta">
                          <span>{plan.horizon} term</span>
                          <span>{plan.progress}% verified progress</span>
                          <span>{plan.milestones.length} milestones</span>
                        </div>
                        <ul
                          className="ae-business__list"
                          style={{ marginTop: 'var(--ae-space-2)' }}
                        >
                          {plan.milestones.map((milestone, index) => (
                            <li key={milestone.id} className="ae-business__check">
                              <input
                                type="checkbox"
                                checked={milestone.verified}
                                onChange={(event) =>
                                  void setMilestoneVerified(plan, index, event.target.checked)
                                }
                              />
                              <span>
                                {milestone.title}{' '}
                                {milestone.verified ? '· verified' : '· unverified'}
                              </span>
                            </li>
                          ))}
                        </ul>
                        <div className="ae-business__actions">
                          <button
                            className="ae-button ae-button--sm ae-button--quiet"
                            type="button"
                            onClick={() => void setGrowthStatus(plan, 'active')}
                          >
                            Mark active
                          </button>
                          <button
                            className="ae-button ae-button--sm ae-button--quiet"
                            type="button"
                            onClick={() => void setGrowthStatus(plan, 'cancelled')}
                          >
                            Cancel
                          </button>
                        </div>
                        <details style={{ marginTop: 'var(--ae-space-2)' }}>
                          <summary className="ae-button ae-button--sm ae-button--quiet">
                            Complete with verified result
                          </summary>
                          <form
                            className="ae-business__form"
                            onSubmit={(event) => void completeGrowthPlan(event, plan)}
                          >
                            <label className="ae-field">
                              <span className="ae-field__label">Verified result</span>
                              <textarea
                                className="ae-input ae-textarea"
                                name="verifiedResult"
                                rows={2}
                                required
                              />
                            </label>
                            <button className="ae-button ae-button--sm" type="submit">
                              Mark plan complete
                            </button>
                          </form>
                        </details>
                      </li>
                    )}
                  />
                </div>
              </section>
            ) : null}

            {tab === 'marketing' ? (
              <section className="ae-business__grid ae-business__grid--two">
                <div className="ae-business__panel">
                  <h3>Plan a marketing experiment</h3>
                  <form className="ae-business__form" onSubmit={createExperiment}>
                    <Field name="title" label="Experiment title" required />
                    <label className="ae-field">
                      <span className="ae-field__label">Hypothesis</span>
                      <textarea
                        className="ae-input ae-textarea"
                        name="hypothesis"
                        rows={2}
                        required
                      />
                    </label>
                    <div className="ae-business__form-row">
                      <Field name="targetAudience" label="Target audience" required />
                      <label className="ae-field">
                        <span className="ae-field__label">Channel</span>
                        <select
                          className="ae-input"
                          name="channel"
                          defaultValue={EXPERIMENT_CHANNELS[0]}
                        >
                          {EXPERIMENT_CHANNELS.map((channel) => (
                            <option key={channel} value={channel}>
                              {channel}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <label className="ae-field">
                      <span className="ae-field__label">Activity</span>
                      <textarea
                        className="ae-input ae-textarea"
                        name="activity"
                        rows={2}
                        required
                      />
                    </label>
                    <div className="ae-business__form-row">
                      <Field name="successMetric" label="Success metric" required />
                      <Field
                        name="measurementPeriod"
                        label="Measurement period"
                        required
                        placeholder="4 weeks"
                      />
                    </div>
                    <button className="ae-button" type="submit" disabled={busy === 'experiment'}>
                      Save experiment
                    </button>
                  </form>
                </div>
                <div className="ae-business__panel">
                  <h3>Experiments</h3>
                  <BusinessList
                    empty="No marketing experiments planned."
                    items={data.experiments}
                    render={(experiment) => (
                      <li key={experiment.id} className="ae-business__item">
                        <div className="ae-business__item-head">
                          <h4>{experiment.title}</h4>
                          <StatusPill
                            tone={experiment.status === 'completed' ? 'positive' : 'neutral'}
                          >
                            {experiment.status}
                          </StatusPill>
                        </div>
                        <p className="ae-business__meta">{experiment.hypothesis}</p>
                        <div className="ae-business__meta">
                          <span>{experiment.channel}</span>
                          <span>Metric: {experiment.successMetric}</span>
                          <span>{experiment.measurementPeriod}</span>
                        </div>
                        <div className="ae-business__actions">
                          <button
                            className="ae-button ae-button--sm ae-button--quiet"
                            type="button"
                            onClick={() =>
                              void updateExperiment(experiment.id, { status: 'running' })
                            }
                          >
                            Mark running
                          </button>
                          <button
                            className="ae-button ae-button--sm ae-button--quiet"
                            type="button"
                            onClick={() =>
                              void updateExperiment(experiment.id, { status: 'cancelled' })
                            }
                          >
                            Cancel
                          </button>
                        </div>
                        <details style={{ marginTop: 'var(--ae-space-2)' }}>
                          <summary className="ae-button ae-button--sm ae-button--quiet">
                            Record verified result
                          </summary>
                          <form
                            className="ae-business__form"
                            onSubmit={(event) => void completeExperiment(event, experiment.id)}
                          >
                            <label className="ae-field">
                              <span className="ae-field__label">Result summary</span>
                              <textarea
                                className="ae-input ae-textarea"
                                name="resultSummary"
                                rows={2}
                                required
                              />
                            </label>
                            <label className="ae-business__check">
                              <input type="checkbox" name="resultVerified" /> I have verified this
                              measurement
                            </label>
                            <button className="ae-button ae-button--sm" type="submit">
                              Mark completed
                            </button>
                          </form>
                        </details>
                      </li>
                    )}
                  />
                </div>
              </section>
            ) : null}

            {tab === 'reports' ? (
              <section className="ae-business__grid ae-business__grid--two">
                <div className="ae-business__panel">
                  <h3>Generate executive report</h3>
                  <form className="ae-business__form" onSubmit={generateReport}>
                    <label className="ae-field">
                      <span className="ae-field__label">Report type</span>
                      <select
                        className="ae-input"
                        name="reportType"
                        defaultValue="market_intelligence"
                      >
                        {Object.entries(REPORT_TYPE_LABELS).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Field name="title" label="Title (optional)" />
                    <p className="ae-business__meta">{RESEARCH_EVIDENCE_NOTE}</p>
                    <button className="ae-button" type="submit" disabled={busy === 'report'}>
                      Generate report
                    </button>
                  </form>
                </div>
                <div className="ae-business__panel">
                  <h3>Reports</h3>
                  <BusinessList
                    empty="No reports generated."
                    items={data.reports}
                    render={(report) => (
                      <li key={report.id} className="ae-business__item">
                        <div className="ae-business__item-head">
                          <h4>{report.title}</h4>
                          <span className="ae-business__tag">v{report.version}</span>
                        </div>
                        <p className="ae-business__meta">{report.executiveSummary}</p>
                        <div className="ae-business__meta">
                          <span>{REPORT_TYPE_LABELS[report.reportType]}</span>
                          <span>{report.citations.length} citations</span>
                          <span>{formatDate(report.generatedAt)}</span>
                        </div>
                        <div className="ae-business__actions">
                          <button
                            className="ae-button ae-button--sm ae-button--quiet"
                            type="button"
                            onClick={() => setOpenReport(report)}
                          >
                            View report
                          </button>
                          <a
                            className="ae-button ae-button--sm ae-button--quiet"
                            href={`/api/business-intelligence/reports/${report.id}`}
                          >
                            JSON
                          </a>
                        </div>
                      </li>
                    )}
                  />
                </div>
              </section>
            ) : null}

            {tab === 'monitors' ? (
              <section className="ae-business__grid ae-business__grid--two">
                <div className="ae-business__panel">
                  <h3>Create business monitor</h3>
                  <form className="ae-business__form" onSubmit={createMonitor}>
                    <Field name="name" label="Monitor name" required />
                    <div className="ae-business__form-row">
                      <label className="ae-field">
                        <span className="ae-field__label">Monitor type</span>
                        <select
                          className="ae-input"
                          name="monitorType"
                          defaultValue="competitor_announcements"
                        >
                          {Object.entries(MONITOR_TYPE_LABELS).map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="ae-field">
                        <span className="ae-field__label">Cadence</span>
                        <select className="ae-input" name="cadence" defaultValue="weekly">
                          <option value="manual">Manual</option>
                          <option value="daily">Daily</option>
                          <option value="weekly">Weekly</option>
                        </select>
                      </label>
                    </div>
                    <Field
                      name="target"
                      label="Target"
                      required
                      placeholder="Competitor name, industry or topic"
                    />
                    <label className="ae-field">
                      <span className="ae-field__label">Focus (optional)</span>
                      <textarea className="ae-input ae-textarea" name="objective" rows={2} />
                    </label>
                    <button className="ae-button" type="submit" disabled={busy === 'monitor'}>
                      Create monitor
                    </button>
                  </form>
                </div>
                <div className="ae-business__panel">
                  <h3>Monitors</h3>
                  <BusinessList
                    empty="No business monitors configured."
                    items={data.monitors}
                    render={(monitor) => (
                      <li key={monitor.id} className="ae-business__item">
                        <div className="ae-business__item-head">
                          <h4>{monitor.name}</h4>
                          <StatusPill tone={monitor.status === 'active' ? 'positive' : 'warning'}>
                            {monitor.status}
                          </StatusPill>
                        </div>
                        <p className="ae-business__meta">{monitor.objective}</p>
                        <div className="ae-business__meta">
                          <span>{MONITOR_TYPE_LABELS[monitor.monitorType]}</span>
                          <span>{monitor.cadence}</span>
                          <span>Checked {formatDate(monitor.lastCheckedAt)}</span>
                        </div>
                        {monitor.errorDetail ? (
                          <p className="ae-business__notice ae-business__notice--error">
                            {monitor.errorDetail}
                          </p>
                        ) : null}
                        <div className="ae-business__actions">
                          <button
                            className="ae-button ae-button--sm ae-button--quiet"
                            type="button"
                            onClick={() => void monitorAction(monitor.id, 'refresh')}
                          >
                            Run now
                          </button>
                          <button
                            className="ae-button ae-button--sm ae-button--quiet"
                            type="button"
                            onClick={() =>
                              void monitorAction(
                                monitor.id,
                                monitor.status === 'paused' ? 'resume' : 'pause',
                              )
                            }
                          >
                            {monitor.status === 'paused' ? 'Resume' : 'Pause'}
                          </button>
                          <button
                            className="ae-button ae-button--sm ae-button--quiet"
                            type="button"
                            onClick={() => void monitorAction(monitor.id, 'archive')}
                          >
                            Archive
                          </button>
                        </div>
                      </li>
                    )}
                  />
                </div>
              </section>
            ) : null}

            {openReport ? (
              <section className="ae-section" aria-labelledby="open-report">
                <div className="ae-business__item-head">
                  <h2 className="ae-section__title" id="open-report">
                    {openReport.title}
                  </h2>
                  <button
                    className="ae-button ae-button--sm ae-button--quiet"
                    type="button"
                    onClick={() => setOpenReport(null)}
                  >
                    Close
                  </button>
                </div>
                <pre className="ae-business__report">{openReport.markdown}</pre>
              </section>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}

function WorkspaceFields() {
  return (
    <>
      <div className="ae-business__form-row">
        <Field name="name" label="Workspace name" required placeholder="Main business" />
        <Field name="businessName" label="Business name" required />
      </div>
      <div className="ae-business__form-row">
        <Field name="industry" label="Industry" />
        <Field name="geography" label="Primary geography" placeholder="Nigeria" />
      </div>
      <div className="ae-business__form-row">
        <label className="ae-field">
          <span className="ae-field__label">Stage</span>
          <select className="ae-input" name="stage" defaultValue="idea">
            <option value="idea">Idea</option>
            <option value="early">Early</option>
            <option value="growth">Growth</option>
            <option value="mature">Mature</option>
          </select>
        </label>
        <Field name="targetCustomer" label="Target customer" />
      </div>
      <label className="ae-field">
        <span className="ae-field__label">Business description</span>
        <textarea className="ae-input ae-textarea" name="description" rows={2} />
      </label>
    </>
  );
}

function Field({
  name,
  label,
  type = 'text',
  placeholder,
  required,
}: {
  name: string;
  label: string;
  type?: string;
  placeholder?: string;
  required?: boolean;
}) {
  return (
    <label className="ae-field">
      <span className="ae-field__label">{label}</span>
      <input
        className="ae-input"
        name={name}
        type={type}
        placeholder={placeholder}
        required={required}
        maxLength={type === 'url' ? 2000 : 500}
      />
    </label>
  );
}

function BusinessList<T>({
  items,
  empty,
  render,
}: {
  items: T[];
  empty: string;
  render: (item: T) => React.ReactElement;
}) {
  if (items.length === 0) return <p className="ae-business__empty">{empty}</p>;
  return <ul className="ae-business__list">{items.map(render)}</ul>;
}

type BusinessPlanLike = {
  id: string;
  milestones: Array<{
    id: string;
    title: string;
    dueAt: string | null;
    status: string;
    verified: boolean;
    verificationNote: string | null;
  }>;
};

function OverviewPanel({
  data,
  onGenerateReport,
}: {
  data: BusinessOverview;
  onGenerateReport: () => void;
}) {
  const latestReport = data.reports[0] ?? null;
  return (
    <section className="ae-business__grid ae-business__grid--two">
      <div className="ae-business__panel">
        <h3>Business at a glance</h3>
        <div className="ae-business__metrics">
          <Metric label="Competitors" value={data.competitors.length} />
          <Metric label="Market research" value={data.marketResearch.length} />
          <Metric label="Customer hypotheses" value={data.customerResearch.length} />
          <Metric label="Opportunities" value={data.opportunities.length} />
          <Metric label="Growth plans" value={data.growthPlans.length} />
          <Metric label="Reports" value={data.reports.length} />
        </div>
        <p className="ae-business__notice">
          {data.workspace?.businessName} operates in{' '}
          {data.workspace?.industry ?? 'an unspecified industry'} with a focus on{' '}
          {data.workspace?.geography ?? 'Nigeria'}. External research is{' '}
          {data.status.research.available ? 'available' : 'not verified'}.
        </p>
      </div>
      <div className="ae-business__panel">
        <h3>Latest intelligence</h3>
        {latestReport ? (
          <>
            <h4>{latestReport.title}</h4>
            <p className="ae-business__meta">{latestReport.executiveSummary}</p>
            <div className="ae-business__meta">
              <span>v{latestReport.version}</span>
              <span>{latestReport.citations.length} citations</span>
              <span>{formatDate(latestReport.generatedAt)}</span>
            </div>
          </>
        ) : (
          <p className="ae-business__empty">No reports generated yet.</p>
        )}
        <div className="ae-business__actions">
          <button className="ae-button ae-button--sm" type="button" onClick={onGenerateReport}>
            Generate report
          </button>
        </div>
        <p className="ae-business__notice">{RESEARCH_EVIDENCE_NOTE}</p>
      </div>
    </section>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="ae-business__metric">
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}
