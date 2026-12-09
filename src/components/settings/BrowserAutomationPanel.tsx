'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import { StatusPill } from '@/components/ui/StatusPill';

interface BrowserStatus {
  state: 'ready' | 'blocked';
  detail: string;
  provider: string;
  image: string;
  browserVersion: string | null;
  isolation: string[];
  activeSessions: number;
  activeWorkflows: number;
}

interface PreviewSummary {
  id: string;
  state: string;
  healthStatus: string;
  workspaceId: string;
}

interface BrowserSession {
  id: string;
  status: string;
  scope: string;
  previewId: string | null;
  targetOrigin: string;
  browserVersion: string | null;
  currentUrl: string | null;
  currentTitle: string | null;
  createdAt: string;
  lastActivityAt: string;
  expiresAt: string;
  failureReason: string | null;
}

interface BrowserPageElement {
  tag: string;
  role: string | null;
  name: string;
  text: string;
  href: string | null;
  sensitive: boolean;
}

interface BrowserPageSnapshot {
  page: {
    url: string;
    title: string;
    language: string | null;
    visibleText: string;
    headings: Array<{ level: number; text: string }>;
    links: BrowserPageElement[];
    buttons: BrowserPageElement[];
    inputs: BrowserPageElement[];
    counts: Record<string, number>;
    truncated: boolean;
  };
  console: Array<{ type: string; text: string; location: string | null }>;
  pageErrors: string[];
  network: Array<{ method: string; url: string; status: number | null; failure: string | null }>;
  accessibility: Array<{
    rule: string;
    severity: string;
    element: string;
    evidence: string;
    suggestedCorrection: string;
  }>;
}

interface BrowserWorkflowRun {
  id: string;
  status: string;
  startedAt: string;
  completedAt: string | null;
  stepResults: Array<{
    stepKey: string;
    action: string;
    status: string;
    actual: string | null;
    failureReason: string | null;
  }>;
  assertions: Array<{ passed: boolean; actual: string }>;
  console: Array<{ type: string; text: string }>;
  network: Array<{ url: string; status: number | null; failure: string | null }>;
  pageErrors: string[];
  accessibility: Array<{ rule: string; severity: string; element: string }>;
  evidence: Array<{ id: string; path: string; hash: string }>;
  finalUrl: string | null;
  finalTitle: string | null;
  failureReason: string | null;
}

interface BrowserPlanProposal {
  state: 'proposed' | 'blocked';
  detail?: string;
  description?: string;
  steps?: Array<Record<string, unknown>>;
  expectedOutcomes?: Array<Record<string, unknown>>;
  provider?: string;
  model?: string;
  notes?: string[];
}

interface BrowserWorkflow {
  id: string;
  sessionId: string;
  description: string;
  status: string;
  risk: string;
  approvalRequired: boolean;
  targetOrigin: string;
  steps: Array<{ key: string; action: string; description: string }>;
  approvals: Array<{ id: string; status: string; expiresAt: string }>;
  runs: BrowserWorkflowRun[];
  latestRun: BrowserWorkflowRun | null;
}

const VIEWPORTS = [
  { name: 'iphone-xr', width: 414, height: 896 },
  { name: 'android-phone', width: 360, height: 800 },
  { name: 'ipad', width: 768, height: 1024 },
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'landscape', width: 896, height: 414 },
];

const DEFAULT_STEPS = JSON.stringify(
  [
    {
      key: 'inspect',
      action: 'inspect',
      description: 'Inspect the current page',
      expected: [],
      timeoutMs: 5000,
      risk: 'low',
      approvalRequired: false,
      continueOnFailure: false,
    },
  ],
  null,
  2,
);

function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : 'The browser request failed.';
}

function tone(status: string): 'positive' | 'warning' | 'neutral' {
  if (['ready', 'passed', 'healthy', 'operational'].includes(status)) return 'positive';
  if (['blocked', 'failed', 'expired', 'revoked', 'cancelled'].includes(status)) return 'warning';
  return 'neutral';
}

function formatTime(value: string | null): string {
  if (!value) return 'not recorded';
  return new Date(value).toLocaleString();
}

export function BrowserAutomationPanel({ authenticated }: { authenticated: boolean }) {
  const [status, setStatus] = useState<BrowserStatus | null>(null);
  const [sessions, setSessions] = useState<BrowserSession[]>([]);
  const [previews, setPreviews] = useState<PreviewSummary[]>([]);
  const [workflows, setWorkflows] = useState<BrowserWorkflow[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState('');
  const [viewport, setViewport] = useState('iphone-xr');
  const [page, setPage] = useState<BrowserPageSnapshot | null>(null);
  const [description, setDescription] = useState('Inspect the generated application');
  const [stepsText, setStepsText] = useState(DEFAULT_STEPS);
  const [plannerRequest, setPlannerRequest] = useState(
    'Test the main navigation and report broken controls',
  );
  const [proposal, setProposal] = useState<BrowserPlanProposal | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectedSession = useMemo(
    () => sessions.find((session) => session.id === selectedSessionId) ?? null,
    [sessions, selectedSessionId],
  );
  const selectedWorkflow = useMemo(
    () => workflows.find((workflow) => workflow.id === selectedWorkflowId) ?? null,
    [workflows, selectedWorkflowId],
  );

  const refresh = useCallback(async () => {
    try {
      const [statusResult, sessionsResult, workflowsResult, previewsResult] = await Promise.all([
        api.get<{ status: BrowserStatus }>('/api/browser/status'),
        api.get<{ items: BrowserSession[] }>('/api/browser/sessions'),
        api.get<{ items: BrowserWorkflow[] }>('/api/browser/workflows'),
        api.get<{ items: PreviewSummary[] }>('/api/previews'),
      ]);
      setStatus(statusResult.status);
      setSessions(sessionsResult.items);
      setWorkflows(workflowsResult.items);
      setPreviews(
        previewsResult.items.filter((preview) =>
          ['running', 'healthy', 'unhealthy'].includes(preview.state),
        ),
      );
      if (!selectedSessionId && sessionsResult.items[0]) {
        setSelectedSessionId(sessionsResult.items[0].id);
      }
      if (!selectedWorkflowId && workflowsResult.items[0]) {
        setSelectedWorkflowId(workflowsResult.items[0].id);
      }
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }, [selectedSessionId, selectedWorkflowId]);

  useEffect(() => {
    if (!authenticated) return;
    queueMicrotask(() => {
      void refresh();
    });
  }, [authenticated, refresh]);

  async function run(action: () => Promise<string>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setNotice(await action());
      await refresh();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function startSession() {
    await run(async () => {
      const chosen = VIEWPORTS.find((entry) => entry.name === viewport) ?? VIEWPORTS[0];
      const result = await api.post<{ session: BrowserSession; page: BrowserPageSnapshot | null }>(
        '/api/browser/sessions',
        {
          ...(previewId ? { previewId } : {}),
          viewport: chosen,
          ttlMinutes: 30,
        },
      );
      setSelectedSessionId(result.session.id);
      setPage(result.page);
      return `Browser session ${result.session.status} with ${result.session.browserVersion ?? 'Chromium'}.`;
    });
  }

  async function inspectSession() {
    if (!selectedSession) return;
    await run(async () => {
      const result = await api.post<{ page: BrowserPageSnapshot }>(
        `/api/browser/sessions/${selectedSession.id}/inspect`,
        {},
      );
      setPage(result.page);
      return `Inspected ${result.page.page.title || 'untitled page'}: ${result.page.page.counts.buttons ?? 0} buttons, ${result.page.page.counts.inputs ?? 0} inputs, ${result.page.console.length} console events.`;
    });
  }

  async function captureScreenshot() {
    if (!selectedSession) return;
    await run(async () => {
      const result = await api.post<{ evidence: { path: string } }>(
        `/api/browser/sessions/${selectedSession.id}/screenshot`,
        {},
      );
      return `Screenshot stored at ${result.evidence.path}.`;
    });
  }

  async function stopSession(revoke = false) {
    if (!selectedSession) return;
    await run(async () => {
      const result = await api.post<{ session: BrowserSession }>(
        `/api/browser/sessions/${selectedSession.id}/${revoke ? 'revoke' : 'stop'}`,
        {},
      );
      return `Browser session ${result.session.status}.`;
    });
  }

  async function planWorkflow() {
    if (!selectedSession) {
      setError('Start or select a browser session first.');
      return;
    }
    if (plannerRequest.trim().length < 3) {
      setError('Describe the browser task in at least three characters.');
      return;
    }
    await run(async () => {
      const result = await api.post<{ proposal: BrowserPlanProposal }>(
        '/api/browser/workflows/plan',
        { sessionId: selectedSession.id, request: plannerRequest.trim() },
      );
      setProposal(result.proposal);
      if (result.proposal.state === 'blocked')
        return result.proposal.detail ?? 'Planning is blocked.';
      if (result.proposal.description) setDescription(result.proposal.description);
      if (result.proposal.steps) setStepsText(JSON.stringify(result.proposal.steps, null, 2));
      return `Gemini proposed ${result.proposal.steps?.length ?? 0} validated steps. Review the risk and create the workflow explicitly.`;
    });
  }

  async function createWorkflow() {
    if (!selectedSession) {
      setError('Start or select a browser session first.');
      return;
    }
    await run(async () => {
      let steps: unknown;
      try {
        steps = JSON.parse(stepsText);
      } catch {
        throw new Error('Workflow steps must be valid JSON.');
      }
      const result = await api.post<{ workflow: BrowserWorkflow }>('/api/browser/workflows', {
        sessionId: selectedSession.id,
        description,
        steps,
        expectedOutcomes: [],
        timeoutMs: 30000,
      });
      setSelectedWorkflowId(result.workflow.id);
      return result.workflow.approvalRequired
        ? 'Workflow created and awaiting an explicit owner approval.'
        : 'Workflow created and ready to execute.';
    });
  }

  async function approveWorkflow(decision: 'approve' | 'reject') {
    if (!selectedWorkflow) return;
    await run(async () => {
      const result = await api.post<{ workflow: BrowserWorkflow }>(
        `/api/browser/workflows/${selectedWorkflow.id}/approve`,
        { decision },
      );
      return `Workflow ${result.workflow.status}.`;
    });
  }

  async function executeWorkflow() {
    if (!selectedWorkflow) return;
    await run(async () => {
      const result = await api.post<{ workflow: BrowserWorkflow }>(
        `/api/browser/workflows/${selectedWorkflow.id}/execute`,
        {},
      );
      const latest = result.workflow.latestRun;
      return latest
        ? `Workflow ${result.workflow.status}: ${latest.stepResults.filter((step) => step.status === 'passed').length}/${latest.stepResults.length} steps passed.`
        : `Workflow ${result.workflow.status}.`;
    });
  }

  async function cancelWorkflow() {
    if (!selectedWorkflow) return;
    await run(async () => {
      const result = await api.post<{ workflow: BrowserWorkflow }>(
        `/api/browser/workflows/${selectedWorkflow.id}/cancel`,
        {},
      );
      return `Workflow ${result.workflow.status}.`;
    });
  }

  return (
    <div className="ae-card ae-browser">
      <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
        <div>
          <h3 className="ae-card__title">Browser automation</h3>
          <p className="ae-fineprint">
            Isolated Chromium sessions inspect and test generated applications. No host browser
            fallback and no unrestricted internet browsing.
          </p>
        </div>
        <StatusPill tone={status?.state === 'ready' ? 'positive' : 'warning'}>
          {status?.state ?? 'checking'}
        </StatusPill>
      </div>

      {status ? (
        <div className="ae-rows ae-browser__status">
          <div className="ae-row">
            <span className="ae-row__label">Runtime</span>
            <span className="ae-row__value">{status.detail}</span>
          </div>
          <div className="ae-row">
            <span className="ae-row__label">Browser</span>
            <span className="ae-row__value ae-row__value--mono">
              {status.browserVersion ?? 'not verified'}
            </span>
          </div>
          <div className="ae-row">
            <span className="ae-row__label">Isolation</span>
            <span className="ae-row__value">{status.isolation.join(', ')}</span>
          </div>
        </div>
      ) : null}

      {error ? (
        <p className="ae-error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="ae-notice" role="status">
          {notice}
        </p>
      ) : null}

      <div className="ae-browser__controls">
        <label className="ae-field">
          <span className="ae-field__label">Running preview</span>
          <select
            className="ae-input"
            value={previewId}
            onChange={(event) => setPreviewId(event.target.value)}
            disabled={busy || status?.state !== 'ready'}
          >
            <option value="">Select a preview</option>
            {previews.map((preview) => (
              <option key={preview.id} value={preview.id}>
                {preview.id.slice(0, 8)} · {preview.state} · {preview.healthStatus}
              </option>
            ))}
          </select>
        </label>
        <label className="ae-field">
          <span className="ae-field__label">Viewport</span>
          <select
            className="ae-input"
            value={viewport}
            onChange={(event) => setViewport(event.target.value)}
            disabled={busy}
          >
            {VIEWPORTS.map((entry) => (
              <option key={entry.name} value={entry.name}>
                {entry.name} · {entry.width}×{entry.height}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="ae-button ae-button--primary ae-button--sm"
          onClick={() => void startSession()}
          disabled={busy || !previewId || status?.state !== 'ready'}
        >
          Start browser session
        </button>
      </div>

      <div className="ae-browser__grid">
        <section aria-labelledby="browser-sessions">
          <h4 className="ae-browser__title" id="browser-sessions">
            Sessions
          </h4>
          {sessions.length === 0 ? (
            <p className="ae-fineprint">No browser sessions yet.</p>
          ) : (
            <ul className="ae-list ae-browser__list">
              {sessions.map((session) => (
                <li key={session.id}>
                  <button
                    type="button"
                    className={`ae-browser__item ${selectedSessionId === session.id ? 'ae-browser__item--active' : ''}`}
                    onClick={() => {
                      setSelectedSessionId(session.id);
                      setPage(null);
                    }}
                  >
                    <span className="ae-inline" style={{ justifyContent: 'space-between' }}>
                      <span className="ae-mono">{session.id.slice(0, 8)}</span>
                      <StatusPill tone={tone(session.status)}>{session.status}</StatusPill>
                    </span>
                    <span className="ae-fineprint">
                      {session.currentTitle || 'No page title'} · expires{' '}
                      {formatTime(session.expiresAt)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {selectedSession ? (
            <div className="ae-browser__actions">
              <button
                type="button"
                className="ae-button ae-button--sm"
                onClick={() => void inspectSession()}
                disabled={busy || selectedSession.status !== 'ready'}
              >
                Inspect page
              </button>
              <button
                type="button"
                className="ae-button ae-button--sm"
                onClick={() => void captureScreenshot()}
                disabled={busy || selectedSession.status !== 'ready'}
              >
                Screenshot
              </button>
              <button
                type="button"
                className="ae-button ae-button--sm ae-button--quiet"
                onClick={() => void stopSession(false)}
                disabled={busy || selectedSession.status === 'stopped'}
              >
                Stop
              </button>
              <button
                type="button"
                className="ae-button ae-button--sm ae-button--danger"
                onClick={() => void stopSession(true)}
                disabled={busy || selectedSession.status === 'revoked'}
              >
                Revoke
              </button>
            </div>
          ) : null}
        </section>

        <section aria-labelledby="browser-page">
          <h4 className="ae-browser__title" id="browser-page">
            Page evidence
          </h4>
          {!page ? (
            <p className="ae-fineprint">Inspect a session to see a structured page summary.</p>
          ) : (
            <div className="ae-browser__page">
              <p className="ae-row__value ae-row__value--mono">{page.page.url}</p>
              <p>
                <strong>{page.page.title || 'Untitled page'}</strong> ·{' '}
                {page.page.language ?? 'no language'}
              </p>
              <p className="ae-fineprint">
                {page.page.counts.links ?? 0} links · {page.page.counts.buttons ?? 0} buttons ·{' '}
                {page.page.counts.inputs ?? 0} inputs · {page.console.length} console events ·{' '}
                {page.network.length} network events
                {page.page.truncated ? ' · summary truncated' : ''}
              </p>
              {page.page.headings.length > 0 ? (
                <ul className="ae-list ae-list--tight">
                  {page.page.headings.slice(0, 8).map((heading) => (
                    <li key={`${heading.level}-${heading.text}`}>
                      h{heading.level} · {heading.text}
                    </li>
                  ))}
                </ul>
              ) : null}
              {page.accessibility.length > 0 ? (
                <details>
                  <summary>{page.accessibility.length} accessibility findings</summary>
                  <ul className="ae-list ae-list--tight">
                    {page.accessibility.slice(0, 12).map((finding, index) => (
                      <li key={`${finding.rule}-${index}`}>
                        {finding.severity} · {finding.rule} · {finding.element}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
              {page.console.length > 0 ? (
                <details>
                  <summary>{page.console.length} console events</summary>
                  <ul className="ae-list ae-list--tight">
                    {page.console.slice(0, 12).map((event, index) => (
                      <li key={`${event.type}-${index}`}>
                        {event.type} · {event.text}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
              {page.network.some((event) => event.failure) ? (
                <details>
                  <summary>Network failures</summary>
                  <ul className="ae-list ae-list--tight">
                    {page.network
                      .filter((event) => event.failure)
                      .slice(0, 12)
                      .map((event, index) => (
                        <li key={`${event.url}-${index}`}>
                          {event.method} {event.url} · {event.failure}
                        </li>
                      ))}
                  </ul>
                </details>
              ) : null}
            </div>
          )}
        </section>
      </div>

      <section aria-labelledby="browser-workflows">
        <h4 className="ae-browser__title" id="browser-workflows">
          Workflows
        </h4>
        <div className="ae-browser__controls">
          <div className="ae-browser__planner">
            <label className="ae-field">
              <span className="ae-field__label">Ask Gemini to plan a browser workflow</span>
              <input
                className="ae-input"
                value={plannerRequest}
                onChange={(event) => setPlannerRequest(event.target.value)}
                maxLength={1000}
                placeholder="Test the registration flow without purchasing"
                disabled={busy || !selectedSession}
              />
            </label>
            <button
              type="button"
              className="ae-button ae-button--sm"
              onClick={() => void planWorkflow()}
              disabled={busy || !selectedSession || status?.state !== 'ready'}
            >
              Plan with Gemini
            </button>
          </div>
          {proposal ? (
            <div className="ae-browser__proposal" role="status">
              {proposal.state === 'blocked' ? (
                <p className="ae-fineprint">{proposal.detail}</p>
              ) : (
                <>
                  <p>
                    <strong>{proposal.description}</strong>
                  </p>
                  <p className="ae-fineprint">
                    {proposal.steps?.length ?? 0} steps · target {selectedSession?.targetOrigin} ·
                    risk is shown on each step and revalidated when the workflow is created.
                  </p>
                  <p className="ae-fineprint">
                    Provider: {proposal.provider ?? 'gemini'} · {proposal.model ?? 'unknown model'}.
                    No step has executed.
                  </p>
                  {proposal.notes?.map((note) => (
                    <p className="ae-fineprint" key={note}>
                      {note}
                    </p>
                  ))}
                </>
              )}
            </div>
          ) : null}
          <label className="ae-field">
            <span className="ae-field__label">Description</span>
            <input
              className="ae-input"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={500}
              disabled={busy}
            />
          </label>
          <label className="ae-field ae-browser__steps">
            <span className="ae-field__label">Steps (JSON)</span>
            <textarea
              className="ae-input ae-textarea"
              value={stepsText}
              onChange={(event) => setStepsText(event.target.value)}
              rows={10}
              spellCheck={false}
              disabled={busy}
            />
          </label>
          <button
            type="button"
            className="ae-button ae-button--sm ae-button--primary"
            onClick={() => void createWorkflow()}
            disabled={busy || !selectedSession}
          >
            Create workflow
          </button>
        </div>

        {workflows.length === 0 ? (
          <p className="ae-fineprint">No browser workflows yet.</p>
        ) : (
          <div className="ae-browser__grid">
            <ul className="ae-list ae-browser__list">
              {workflows.map((workflow) => (
                <li key={workflow.id}>
                  <button
                    type="button"
                    className={`ae-browser__item ${selectedWorkflowId === workflow.id ? 'ae-browser__item--active' : ''}`}
                    onClick={() => setSelectedWorkflowId(workflow.id)}
                  >
                    <span className="ae-inline" style={{ justifyContent: 'space-between' }}>
                      <span>{workflow.description}</span>
                      <StatusPill tone={tone(workflow.status)}>{workflow.status}</StatusPill>
                    </span>
                    <span className="ae-fineprint">
                      {workflow.risk} risk · {workflow.steps.length} steps
                      {workflow.approvalRequired ? ' · approval required' : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="ae-browser__run">
              {!selectedWorkflow ? (
                <p className="ae-fineprint">Select a workflow to inspect its evidence.</p>
              ) : (
                <>
                  <div className="ae-browser__actions">
                    {selectedWorkflow.approvals.some(
                      (approval) => approval.status === 'pending',
                    ) ? (
                      <>
                        <button
                          type="button"
                          className="ae-button ae-button--sm ae-button--primary"
                          onClick={() => void approveWorkflow('approve')}
                          disabled={busy}
                        >
                          Approve exact workflow
                        </button>
                        <button
                          type="button"
                          className="ae-button ae-button--sm ae-button--danger"
                          onClick={() => void approveWorkflow('reject')}
                          disabled={busy}
                        >
                          Reject
                        </button>
                      </>
                    ) : null}
                    <button
                      type="button"
                      className="ae-button ae-button--sm"
                      onClick={() => void executeWorkflow()}
                      disabled={
                        busy ||
                        !['ready', 'awaiting_approval'].includes(selectedWorkflow.status) ||
                        (selectedWorkflow.approvalRequired &&
                          !selectedWorkflow.approvals.some(
                            (approval) => approval.status === 'approved',
                          ))
                      }
                    >
                      Execute
                    </button>
                    <button
                      type="button"
                      className="ae-button ae-button--sm ae-button--quiet"
                      onClick={() => void cancelWorkflow()}
                      disabled={
                        busy || ['passed', 'failed', 'cancelled'].includes(selectedWorkflow.status)
                      }
                    >
                      Cancel
                    </button>
                  </div>
                  {selectedWorkflow.latestRun ? (
                    <div className="ae-browser__evidence">
                      <p>
                        <StatusPill tone={tone(selectedWorkflow.latestRun.status)}>
                          {selectedWorkflow.latestRun.status}
                        </StatusPill>{' '}
                        ·{' '}
                        {
                          selectedWorkflow.latestRun.stepResults.filter(
                            (step) => step.status === 'passed',
                          ).length
                        }{' '}
                        passed ·{' '}
                        {
                          selectedWorkflow.latestRun.assertions.filter((entry) => entry.passed)
                            .length
                        }{' '}
                        assertions passed
                      </p>
                      <ul className="ae-list ae-list--tight">
                        {selectedWorkflow.latestRun.stepResults.map((step) => (
                          <li key={step.stepKey}>
                            {step.stepKey} · {step.action} · {step.status}
                            {step.failureReason ? ` · ${step.failureReason}` : ''}
                          </li>
                        ))}
                      </ul>
                      {selectedWorkflow.latestRun.evidence.length > 0 ? (
                        <div className="ae-browser__shots">
                          {selectedWorkflow.latestRun.evidence.map((evidence) => (
                            <img
                              key={evidence.id}
                              src={`/api/browser/evidence/${evidence.path}`}
                              alt={`Browser evidence ${evidence.path}`}
                              loading="lazy"
                            />
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <p className="ae-fineprint">This workflow has not produced a run yet.</p>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
