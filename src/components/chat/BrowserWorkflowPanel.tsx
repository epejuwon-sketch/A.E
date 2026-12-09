'use client';

import { useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import { StatusPill } from '@/components/ui/StatusPill';

interface BrowserSession {
  id: string;
  status: string;
  targetOrigin: string;
  currentTitle: string | null;
}

interface ProposalStep {
  key: string;
  action: string;
  description: string;
  risk?: string;
  approvalRequired?: boolean;
}

interface Proposal {
  state: 'proposed' | 'blocked';
  detail?: string;
  description?: string;
  steps?: ProposalStep[];
  provider?: string;
  model?: string;
  notes?: string[];
}

interface Workflow {
  id: string;
  status: string;
  risk: string;
  approvalRequired: boolean;
  targetOrigin: string;
  description: string;
  steps: ProposalStep[];
  latestRun: {
    status: string;
    assertions: Array<{ passed: boolean; actual: string }>;
    evidence: Array<{ id: string; path: string; hash: string }>;
    failureReason: string | null;
  } | null;
}

function message(error: unknown): string {
  return error instanceof ApiError ? error.message : 'The browser request failed.';
}

export function BrowserWorkflowPanel({ conversationId }: { conversationId: string }) {
  const [sessions, setSessions] = useState<BrowserSession[]>([]);
  const [sessionId, setSessionId] = useState('');
  const [request, setRequest] = useState('');
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [workflow, setWorkflow] = useState<Workflow | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [visual, setVisual] = useState<{
    text: string;
    attachment: { url: string; name: string };
  } | null>(null);
  const [loaded, setLoaded] = useState(false);

  async function loadSessions(): Promise<void> {
    if (loaded) return;
    setLoaded(true);
    try {
      const result = await api.get<{ items: BrowserSession[] }>('/api/browser/sessions');
      const ready = result.items.filter((session) => session.status === 'ready');
      setSessions(ready);
      if (ready[0]) setSessionId(ready[0].id);
    } catch {
      setSessions([]);
    }
  }

  async function run(action: () => Promise<string>): Promise<void> {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setNotice(await action());
    } catch (caught) {
      setError(message(caught));
    } finally {
      setBusy(false);
    }
  }

  async function analyseScreenshot(): Promise<void> {
    if (!sessionId) return;
    await run(async () => {
      const result = await api.post<{
        analysis: { text: string };
        attachment: { url: string; name: string };
      }>(`/api/browser/sessions/${sessionId}/analyse`, {
        conversationId,
        request: request.trim() || 'Identify visible interface problems.',
      });
      setVisual({ text: result.analysis.text, attachment: result.attachment });
      return 'Screenshot captured and analysed by Gemini. No project file was changed.';
    });
  }

  async function plan(): Promise<void> {
    if (!sessionId || request.trim().length < 3) {
      setError('Choose a browser session and describe the task.');
      return;
    }
    await run(async () => {
      const result = await api.post<{ proposal: Proposal }>('/api/browser/workflows/plan', {
        sessionId,
        request: request.trim(),
      });
      setProposal(result.proposal);
      if (result.proposal.state === 'blocked')
        return result.proposal.detail ?? 'Planning is blocked.';
      return `Gemini proposed ${result.proposal.steps?.length ?? 0} steps. Review the risk before creating a workflow.`;
    });
  }

  async function create(): Promise<void> {
    if (!proposal || proposal.state !== 'proposed' || !proposal.steps) return;
    await run(async () => {
      const result = await api.post<{ workflow: Workflow }>('/api/browser/workflows', {
        sessionId,
        description: proposal.description ?? 'Browser verification',
        steps: proposal.steps,
        expectedOutcomes: [],
        timeoutMs: 30000,
      });
      setWorkflow(result.workflow);
      return result.workflow.approvalRequired
        ? 'Workflow created and awaiting explicit approval.'
        : 'Workflow created and ready to execute.';
    });
  }

  async function approve(): Promise<void> {
    if (!workflow) return;
    await run(async () => {
      const result = await api.post<{ workflow: Workflow }>(
        `/api/browser/workflows/${workflow.id}/approve`,
        { decision: 'approve' },
      );
      setWorkflow(result.workflow);
      return 'Workflow approved for this exact payload.';
    });
  }

  async function execute(): Promise<void> {
    if (!workflow) return;
    await run(async () => {
      const result = await api.post<{ workflow: Workflow }>(
        `/api/browser/workflows/${workflow.id}/execute`,
        {},
      );
      setWorkflow(result.workflow);
      return result.workflow.latestRun
        ? `Workflow ${result.workflow.status}. Evidence is listed below.`
        : `Workflow ${result.workflow.status}.`;
    });
  }

  return (
    <details
      className="ae-browser-chat"
      onToggle={(event) => {
        if (event.currentTarget.open) void loadSessions();
      }}
    >
      <summary className="ae-browser-chat__summary">
        <span>Browser workflow</span>
        <span className="ae-fineprint">Plan, approve and verify in an isolated session</span>
      </summary>
      <div className="ae-browser-chat__body">
        {sessions.length === 0 ? (
          <p className="ae-fineprint">
            Start an isolated browser session in Settings before asking A E to test an interface.
          </p>
        ) : (
          <>
            <label className="ae-field">
              <span className="ae-field__label">Browser session</span>
              <select
                className="ae-input"
                value={sessionId}
                onChange={(event) => setSessionId(event.target.value)}
                disabled={busy}
              >
                {sessions.map((session) => (
                  <option key={session.id} value={session.id}>
                    {session.targetOrigin} · {session.currentTitle ?? session.id.slice(0, 8)}
                  </option>
                ))}
              </select>
            </label>
            <label className="ae-field">
              <span className="ae-field__label">What should A E verify?</span>
              <input
                className="ae-input"
                value={request}
                onChange={(event) => setRequest(event.target.value)}
                maxLength={1000}
                placeholder="Test the registration flow without purchasing"
                disabled={busy}
              />
            </label>
            <div className="ae-inline">
              <button
                type="button"
                className="ae-button ae-button--sm"
                onClick={() => void plan()}
                disabled={busy || !sessionId || request.trim().length < 3}
              >
                {busy ? 'Working…' : 'Plan with Gemini'}
              </button>
              {proposal?.state === 'proposed' ? (
                <button
                  type="button"
                  className="ae-button ae-button--sm ae-button--primary"
                  onClick={() => void create()}
                  disabled={busy}
                >
                  Create workflow
                </button>
              ) : null}
              <button
                type="button"
                className="ae-button ae-button--sm ae-button--quiet"
                onClick={() => void analyseScreenshot()}
                disabled={busy || !sessionId}
              >
                Analyse screenshot
              </button>
            </div>
            {visual ? (
              <div className="ae-browser-chat__proposal">
                <p className="ae-fineprint">
                  Screenshot evidence: {visual.attachment.name} · stored as an owner-only
                  attachment.
                </p>
                <p>{visual.text}</p>
              </div>
            ) : null}
            {proposal ? (
              <div className="ae-browser-chat__proposal">
                {proposal.state === 'blocked' ? (
                  <p className="ae-fineprint">{proposal.detail}</p>
                ) : (
                  <>
                    <p>
                      <strong>{proposal.description}</strong>
                    </p>
                    <p className="ae-fineprint">
                      {proposal.steps?.length ?? 0} steps · {proposal.provider ?? 'gemini'} ·{' '}
                      {proposal.model ?? 'unknown model'}
                    </p>
                    <ol className="ae-browser-chat__steps">
                      {proposal.steps?.map((step) => (
                        <li key={step.key}>
                          <span className="ae-mono">{step.action}</span> {step.description}
                          <span className="ae-fineprint">
                            {' '}
                            · {step.risk ?? 'low'} risk
                            {step.approvalRequired ? ' · approval required' : ''}
                          </span>
                        </li>
                      ))}
                    </ol>
                    {proposal.notes?.map((note) => (
                      <p className="ae-fineprint" key={note}>
                        {note}
                      </p>
                    ))}
                  </>
                )}
              </div>
            ) : null}
            {workflow ? (
              <div className="ae-browser-chat__workflow">
                <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
                  <span className="ae-fineprint">
                    {workflow.description} · {workflow.risk} risk · {workflow.targetOrigin}
                  </span>
                  <StatusPill tone={workflow.status === 'passed' ? 'positive' : 'neutral'}>
                    {workflow.status}
                  </StatusPill>
                </div>
                <div className="ae-inline">
                  {workflow.approvalRequired && workflow.status === 'pending_approval' ? (
                    <button
                      type="button"
                      className="ae-button ae-button--sm"
                      onClick={() => void approve()}
                      disabled={busy}
                    >
                      Approve exact workflow
                    </button>
                  ) : null}
                  {!workflow.approvalRequired || ['approved', 'ready'].includes(workflow.status) ? (
                    <button
                      type="button"
                      className="ae-button ae-button--sm ae-button--primary"
                      onClick={() => void execute()}
                      disabled={busy || workflow.status === 'running'}
                    >
                      Execute
                    </button>
                  ) : null}
                </div>
                {workflow.latestRun ? (
                  <div className="ae-fineprint">
                    <p>
                      Run {workflow.latestRun.status} ·{' '}
                      {workflow.latestRun.assertions.filter((assertion) => assertion.passed).length}{' '}
                      of {workflow.latestRun.assertions.length} assertions passed.
                    </p>
                    {workflow.latestRun.failureReason ? (
                      <p role="alert">{workflow.latestRun.failureReason}</p>
                    ) : null}
                    {workflow.latestRun.evidence.map((evidence) => (
                      <p className="ae-mono" key={evidence.id}>
                        {evidence.path} · sha256 {evidence.hash.slice(0, 16)}…
                      </p>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </>
        )}
        {error ? (
          <p className="ae-form-error" role="alert">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="ae-fineprint" role="status">
            {notice}
          </p>
        ) : null}
        <p className="ae-fineprint">
          Visual analysis never edits files. Implementation changes use the existing plan, approval,
          workspace revision and verification path.
        </p>
        <span className="ae-visually-hidden">{conversationId}</span>
      </div>
    </details>
  );
}
