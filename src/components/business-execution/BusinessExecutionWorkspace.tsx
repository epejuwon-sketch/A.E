'use client';

import { useState, type FormEvent } from 'react';

import { StatusPill } from '@/components/ui/StatusPill';
import { ApiError, api } from '@/lib/client/api';
import type {
  ExecutionOverview,
  ExecutionSummary,
  ExecutionView,
} from '@/lib/modules/business-execution';

function tone(status: string): 'positive' | 'neutral' | 'warning' | 'danger' {
  if (status === 'completed') return 'positive';
  if (['failed', 'partially_completed', 'verification_required', 'cancelled'].includes(status))
    return 'danger';
  if (['awaiting_approval', 'queued', 'running', 'approved'].includes(status)) return 'warning';
  return 'neutral';
}
function label(status: string): string {
  return status.replaceAll('_', ' ');
}
function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value.trim() : '';
}

export function BusinessExecutionWorkspace({ initial }: { initial: ExecutionOverview }) {
  const [overview, setOverview] = useState(initial);
  const [orgId, setOrgId] = useState(initial.organisations[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [enabled, setEnabled] = useState<string[]>(
    initial.organisations[0]
      ? (initial.settingsByOrganisation[initial.organisations[0].id]?.enabledCapabilities ?? [])
      : [],
  );
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ExecutionView | null>(null);
  const [stepsJson, setStepsJson] = useState('');

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await action();
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : 'The execution operation could not be completed.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function reload(organisationId = orgId) {
    const result = await api.get<{ overview: ExecutionOverview }>(
      `/api/business-execution/overview${organisationId ? `?organisationId=${encodeURIComponent(organisationId)}` : ''}`,
    );
    setOverview(result.overview);
    setOrgId(organisationId);
    setEnabled(result.overview.settingsByOrganisation[organisationId]?.enabledCapabilities ?? []);
  }

  async function loadDetail(id: string) {
    const result = await api.get<{ execution: ExecutionView }>(
      `/api/business-execution/executions/${id}`,
    );
    setDetail(result.execution);
  }

  async function openDetail(id: string) {
    if (expandedId === id) {
      setExpandedId(null);
      setDetail(null);
      return;
    }
    await run(async () => {
      setExpandedId(id);
      await loadDetail(id);
    });
  }

  async function changeOrganisation(value: string) {
    await run(async () => {
      setExpandedId(null);
      setDetail(null);
      await reload(value);
    });
  }

  async function saveCapabilities() {
    await run(async () => {
      await api.patch('/api/business-execution/settings', {
        organisationId: orgId,
        enabledCapabilities: enabled,
      });
      await reload();
      setMessage('Execution capabilities saved. Disabled actions cannot start.');
    });
  }

  function toggleCapability(capabilityId: string, checked: boolean) {
    setEnabled((current) =>
      checked
        ? [...new Set([...current, capabilityId])]
        : current.filter((entry) => entry !== capabilityId),
    );
  }

  async function createExecution(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    await run(async () => {
      let steps: Array<{ capabilityId: string; input: Record<string, unknown> }> | undefined;
      const raw = stepsJson.trim();
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (!Array.isArray(parsed)) throw new Error('Advanced steps must be a JSON array.');
        steps = parsed as Array<{ capabilityId: string; input: Record<string, unknown> }>;
      }
      const sourceType = text(values, 'sourceType');
      const sourceId = text(values, 'sourceId');
      const result = await api.post<{ execution: ExecutionView }>(
        '/api/business-execution/executions',
        {
          organisationId: orgId,
          objective: text(values, 'objective'),
          ...(sourceType ? { sourceType, sourceId } : {}),
          ...(steps ? { steps } : {}),
        },
      );
      form.reset();
      setStepsJson('');
      setExpandedId(result.execution.execution.id);
      setDetail(result.execution);
      await reload();
      setMessage('Execution plan created. No action has run yet.');
    });
  }

  async function startExecution(id: string) {
    await run(async () => {
      const result = await api.post<{ jobId: string | null; deduplicated: boolean }>(
        `/api/business-execution/executions/${id}/start`,
        {},
      );
      await reload();
      await loadDetail(id);
      setMessage(
        result.deduplicated
          ? 'This execution was already queued. No duplicate job was created.'
          : `Execution queued as job ${result.jobId ?? 'pending'}.`,
      );
    });
  }

  async function cancelExecution(id: string) {
    await run(async () => {
      await api.post(`/api/business-execution/executions/${id}/cancel`, {});
      await reload();
      await loadDetail(id);
      setMessage('Execution cancelled. Completed steps and evidence are preserved.');
    });
  }

  async function retryStep(id: string, stepId: string) {
    await run(async () => {
      await api.post(`/api/business-execution/executions/${id}/retry`, { stepId });
      await reload();
      await loadDetail(id);
      setMessage('Retry accepted. Unsafe or exhausted steps are refused.');
    });
  }

  async function compensateStep(id: string, stepId: string) {
    await run(async () => {
      await api.post(`/api/business-execution/executions/${id}/compensate`, { stepId });
      await reload();
      await loadDetail(id);
      setMessage('Compensation result recorded in the execution history.');
    });
  }

  async function decide(
    id: string,
    planId: string,
    approvalId: string,
    decision: 'approved' | 'rejected',
  ) {
    await run(async () => {
      await api.post(`/api/business-execution/approvals/${planId}/${approvalId}`, { decision });
      await reload();
      await loadDetail(id);
      setMessage(`Approval ${decision}. The exact action payload remains bound to this decision.`);
    });
  }

  if (overview.organisations.length === 0) {
    return (
      <section className="ae-card ae-execution">
        <div className="ae-card__body">
          <h2 className="ae-title">Business execution</h2>
          <p className="ae-lede">
            Create a business organisation first. Execution is owner-scoped and cannot operate on a
            record that does not exist.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="ae-card ae-execution" aria-labelledby="execution-title">
      <div className="ae-card__body ae-execution__body">
        <header className="ae-execution__header">
          <div>
            <p className="ae-eyebrow">Controlled execution</p>
            <h2 className="ae-title" id="execution-title">
              Business execution
            </h2>
            <p className="ae-lede">
              Turn an authorised objective into a plan, approve consequential actions, run durable
              jobs, and verify the stored outcome. A plan, queue entry or provider response is not
              treated as a completed business result.
            </p>
          </div>
          <StatusPill tone={overview.status.storage.state === 'ready' ? 'positive' : 'danger'}>
            {overview.status.storage.state === 'ready' ? 'Storage ready' : 'Storage unavailable'}
          </StatusPill>
        </header>

        <div className="ae-execution__metrics">
          <div className="ae-execution__metric">
            <span>Executions</span>
            <strong>{overview.status.executions}</strong>
          </div>
          <div className="ae-execution__metric">
            <span>Awaiting approval</span>
            <strong>{overview.status.awaitingApproval}</strong>
          </div>
          <div className="ae-execution__metric">
            <span>Active</span>
            <strong>{overview.status.active}</strong>
          </div>
          <div className="ae-execution__metric">
            <span>Verified complete</span>
            <strong>{overview.status.verified}</strong>
          </div>
          <div className="ae-execution__metric">
            <span>Needs recovery</span>
            <strong>{overview.status.failed}</strong>
          </div>
          <div className="ae-execution__metric">
            <span>Job worker</span>
            <strong>{overview.status.jobsWorker}</strong>
          </div>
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

        <div className="ae-execution__grid">
          <form className="ae-execution__panel" onSubmit={createExecution}>
            <h3>New execution request</h3>
            <label className="ae-field">
              <span className="ae-field__label">Organisation</span>
              <select
                className="ae-input"
                value={orgId}
                onChange={(event) => void changeOrganisation(event.target.value)}
              >
                {overview.organisations.map((organisation) => (
                  <option key={organisation.id} value={organisation.id}>
                    {organisation.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="ae-field">
              <span className="ae-field__label">Objective</span>
              <textarea
                className="ae-input ae-execution__textarea"
                name="objective"
                required
                minLength={3}
                maxLength={4000}
                placeholder="Example: Create a launch project for the new support service."
              />
            </label>
            <div className="ae-execution__inline">
              <label className="ae-field">
                <span className="ae-field__label">Source type (optional)</span>
                <select className="ae-input" name="sourceType" defaultValue="">
                  <option value="">None</option>
                  <option value="project">Project</option>
                  <option value="opportunity">Opportunity</option>
                  <option value="workflow">Workflow</option>
                  <option value="sop">SOP</option>
                  <option value="support_ticket">Support ticket</option>
                  <option value="report">Report</option>
                  <option value="business_plan">Business plan</option>
                </select>
              </label>
              <label className="ae-field">
                <span className="ae-field__label">Source id</span>
                <input
                  className="ae-input"
                  name="sourceId"
                  placeholder="Required with source type"
                />
              </label>
            </div>
            <label className="ae-field">
              <span className="ae-field__label">Advanced steps JSON (optional)</span>
              <textarea
                className="ae-input ae-execution__code"
                value={stepsJson}
                onChange={(event) => setStepsJson(event.target.value)}
                placeholder={
                  '[{"capabilityId":"business.project.create","input":{"name":"Launch","objective":"Launch the service","tasks":[{"title":"Prepare launch"}]}}]'
                }
              />
            </label>
            <p className="ae-execution__hint">
              Leave steps empty to infer one conservative action from the objective. A request never
              expands silently beyond the selected actions.
            </p>
            <button className="ae-button ae-button--primary" type="submit" disabled={busy}>
              Create execution plan
            </button>
          </form>

          <div className="ae-execution__panel">
            <h3>Execution controls</h3>
            <p className="ae-execution__hint">
              Only enabled actions may start. Approval-required actions still need an exact owner
              approval, even when enabled.
            </p>
            <div className="ae-execution__checks">
              {overview.actionAvailability.map((action) => (
                <label className="ae-execution__check" key={action.capabilityId}>
                  <input
                    type="checkbox"
                    aria-label={`Enable ${action.name}`}
                    checked={enabled.includes(action.capabilityId)}
                    onChange={(event) =>
                      toggleCapability(action.capabilityId, event.target.checked)
                    }
                  />
                  <span>
                    <strong>{action.name}</strong>
                    <small>
                      {action.risk} risk · {action.permission} ·{' '}
                      {action.approvalRequired ? 'approval required' : 'no extra approval'} ·{' '}
                      {action.supportsCompensation
                        ? 'compensation available'
                        : 'no automatic compensation'}
                    </small>
                  </span>
                </label>
              ))}
            </div>
            <button
              className="ae-button"
              type="button"
              onClick={() => void saveCapabilities()}
              disabled={busy}
            >
              Save capability controls
            </button>
          </div>
        </div>

        <div className="ae-execution__list">
          <div className="ae-execution__list-header">
            <h3>Execution history</h3>
            <span>{overview.executions.length} recent execution(s)</span>
          </div>
          {overview.executions.length === 0 ? (
            <p className="ae-execution__empty">
              No execution has been requested. Create a plan above.
            </p>
          ) : (
            overview.executions.map((execution: ExecutionSummary) => (
              <article className="ae-execution__item" key={execution.id}>
                <div className="ae-execution__item-top">
                  <div>
                    <strong>{execution.objective}</strong>
                    <p>{execution.summary || 'No execution summary recorded.'}</p>
                    <small>
                      {execution.completedStepCount}/{execution.stepCount} completed ·{' '}
                      {execution.verifiedStepCount} verified · {execution.risk} risk ·{' '}
                      {execution.sourceType ? `${execution.sourceType} source` : 'no source link'}
                    </small>
                  </div>
                  <StatusPill tone={tone(execution.status)}>{label(execution.status)}</StatusPill>
                </div>
                <div className="ae-execution__actions">
                  <button
                    className="ae-button ae-button--small"
                    type="button"
                    onClick={() => void openDetail(execution.id)}
                    disabled={busy}
                  >
                    {expandedId === execution.id ? 'Hide evidence' : 'View steps and evidence'}
                  </button>
                  {execution.status === 'approved' ? (
                    <button
                      className="ae-button ae-button--small ae-button--primary"
                      type="button"
                      onClick={() => void startExecution(execution.id)}
                      disabled={busy}
                    >
                      Start execution
                    </button>
                  ) : null}
                  {['awaiting_approval', 'approved', 'queued', 'running'].includes(
                    execution.status,
                  ) ? (
                    <button
                      className="ae-button ae-button--small"
                      type="button"
                      onClick={() => void cancelExecution(execution.id)}
                      disabled={busy}
                    >
                      Cancel
                    </button>
                  ) : null}
                </div>

                {expandedId === execution.id && detail?.execution.id === execution.id ? (
                  <div className="ae-execution__detail">
                    <div className="ae-execution__detail-block">
                      <h4>Steps</h4>
                      {detail.steps.map((step) => (
                        <div className="ae-execution__step" key={step.id}>
                          <div>
                            <strong>
                              {step.sequence}. {step.title}
                            </strong>
                            <small>
                              {step.capabilityId} · {step.status} · verification{' '}
                              {step.verificationStatus} · attempts {step.attemptCount}/
                              {step.maxAttempts} · compensation {step.compensationStatus}
                            </small>
                            {step.errorDetail ? (
                              <p className="ae-form__error">{step.errorDetail}</p>
                            ) : null}
                            {step.result ? (
                              <pre className="ae-execution__pre">
                                {JSON.stringify(step.result, null, 2)}
                              </pre>
                            ) : null}
                          </div>
                          <div className="ae-execution__actions">
                            {step.status === 'verification_required' ||
                            (step.status === 'failed' && step.retrySafe) ? (
                              <button
                                className="ae-button ae-button--small"
                                type="button"
                                onClick={() => void retryStep(execution.id, step.id)}
                                disabled={busy}
                              >
                                {step.status === 'verification_required'
                                  ? 'Re-verify'
                                  : 'Retry safe step'}
                              </button>
                            ) : null}
                            {step.compensationStatus === 'available' ? (
                              <button
                                className="ae-button ae-button--small"
                                type="button"
                                onClick={() => void compensateStep(execution.id, step.id)}
                                disabled={busy}
                              >
                                Compensate
                              </button>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>

                    {detail.approvalPlan ? (
                      <div className="ae-execution__detail-block">
                        <h4>Approval decisions</h4>
                        {detail.approvalPlan.approvals.map((approval) => (
                          <div className="ae-execution__step" key={approval.id}>
                            <div>
                              <strong>{approval.action}</strong>
                              <small>
                                {approval.status} · expires {approval.expiresAt ?? 'not set'} · hash{' '}
                                {approval.payloadHash.slice(0, 12)}…
                              </small>
                            </div>
                            {approval.status === 'pending' ? (
                              <div className="ae-execution__actions">
                                <button
                                  className="ae-button ae-button--small ae-button--primary"
                                  type="button"
                                  onClick={() =>
                                    void decide(
                                      execution.id,
                                      detail.approvalPlan!.id,
                                      approval.id,
                                      'approved',
                                    )
                                  }
                                  disabled={busy}
                                >
                                  Approve exact action
                                </button>
                                <button
                                  className="ae-button ae-button--small"
                                  type="button"
                                  onClick={() =>
                                    void decide(
                                      execution.id,
                                      detail.approvalPlan!.id,
                                      approval.id,
                                      'rejected',
                                    )
                                  }
                                  disabled={busy}
                                >
                                  Reject
                                </button>
                              </div>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    ) : null}

                    <div className="ae-execution__detail-block">
                      <h4>Verification evidence</h4>
                      {detail.verifications.length === 0 ? (
                        <p className="ae-execution__hint">No verification has been recorded.</p>
                      ) : (
                        detail.verifications.map((verification) => (
                          <div className="ae-execution__step" key={verification.id}>
                            <div>
                              <strong>
                                {verification.status} · {verification.sourceService}
                              </strong>
                              <small>{verification.method}</small>
                              <p>{verification.detail}</p>
                              {verification.evidenceRef ? (
                                <small>{verification.evidenceRef}</small>
                              ) : null}
                            </div>
                          </div>
                        ))
                      )}
                    </div>

                    <div className="ae-execution__detail-block">
                      <h4>Attempts and events</h4>
                      {detail.attempts.map((attempt) => (
                        <div className="ae-execution__step" key={attempt.id}>
                          <div>
                            <strong>
                              Attempt {attempt.attemptNumber}: {attempt.status}
                            </strong>
                            <small>
                              {attempt.startedAt} → {attempt.finishedAt ?? 'running'} ·{' '}
                              {attempt.idempotencyKey}
                            </small>
                            {attempt.errorDetail ? (
                              <p className="ae-form__error">{attempt.errorDetail}</p>
                            ) : null}
                          </div>
                        </div>
                      ))}
                      {detail.events.map((event) => (
                        <div className="ae-execution__step" key={event.id}>
                          <div>
                            <strong>{event.eventType}</strong>
                            <small>{event.createdAt}</small>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </article>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
