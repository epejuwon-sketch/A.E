'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import type { PlanApproval, PlanDetail, PlanTask } from '@/lib/modules/planning';
import type { WorkspaceRecord } from '@/lib/modules/development/types';

interface PlanPanelProps {
  conversationId: string;
  initialPlan?: PlanDetail | null;
  refreshKey?: number;
  notice?: string | null;
}

interface PlanListResponse {
  items: Array<{ id: string }>;
}

const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  validating: 'Validating',
  awaiting_approval: 'Awaiting approval',
  approved: 'Approved',
  ready: 'Ready',
  running: 'Running',
  blocked: 'Blocked',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
  rejected: 'Rejected',
  expired: 'Expired',
};

function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status.replaceAll('_', ' ');
}

function taskStatusLabel(status: string): string {
  if (status === 'awaiting_approval') return 'needs action approval';
  if (status === 'pending') return 'waiting on a dependency';
  if (status === 'ready') return 'ready to execute';
  return status;
}

function pendingApproval(plan: PlanDetail, scope: PlanApproval['scope']): PlanApproval | null {
  return (
    plan.approvals.find((approval) => approval.scope === scope && approval.status === 'pending') ??
    null
  );
}

export function PlanPanel({
  conversationId,
  initialPlan = null,
  refreshKey = 0,
  notice,
}: PlanPanelProps) {
  const [plan, setPlan] = useState<PlanDetail | null>(initialPlan);
  const mounted = useRef(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [descriptionDraft, setDescriptionDraft] = useState('');
  const [workspaces, setWorkspaces] = useState<WorkspaceRecord[]>([]);
  const [workspaceId, setWorkspaceId] = useState<string>('');
  const [execution, setExecution] = useState<{
    taskId: string;
    status: string;
    detail: string;
    output: unknown;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.get<PlanListResponse>(
        `/api/plans?conversationId=${encodeURIComponent(conversationId)}&limit=5`,
      );
      const latest = result.items[0];
      if (!latest) {
        setPlan(null);
        return;
      }
      const detail = await api.get<{ plan: PlanDetail }>(`/api/plans/${latest.id}`);
      setPlan(detail.plan);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Plans could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [conversationId]);

  useEffect(() => {
    if (
      !plan?.tasks.some((task) => task.capabilities.some((id) => id.startsWith('development.')))
    ) {
      return;
    }
    void api
      .get<{ items: WorkspaceRecord[] }>('/api/development/workspaces')
      .then((result) => {
        setWorkspaces(result.items.filter((workspace) => workspace.status === 'active'));
        setWorkspaceId((current) => current || result.items[0]?.id || '');
      })
      .catch(() => {
        // The execution attempt will report the missing workspace honestly.
      });
  }, [plan]);

  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      if (refreshKey === 0) return;
    }
    queueMicrotask(() => {
      void load();
    });
  }, [load, refreshKey]);

  async function act(action: () => Promise<{ plan: PlanDetail }>): Promise<void> {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await action();
      setPlan(result.plan);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The plan change was not saved.');
    } finally {
      setBusy(false);
    }
  }

  async function approvePlan(approvalId: string): Promise<void> {
    if (!plan) return;
    await act(() =>
      api.post<{ plan: PlanDetail }>(`/api/plans/${plan.id}/approve`, { approvalId }),
    );
  }

  async function rejectPlan(): Promise<void> {
    if (!plan) return;
    await act(() => api.post<{ plan: PlanDetail }>(`/api/plans/${plan.id}/reject`, {}));
  }

  async function cancelPlan(): Promise<void> {
    if (!plan) return;
    await act(() => api.post<{ plan: PlanDetail }>(`/api/plans/${plan.id}/cancel`, {}));
  }

  async function decideTask(approvalId: string, decision: 'approved' | 'rejected'): Promise<void> {
    if (!plan) return;
    await act(() =>
      api.post<{ plan: PlanDetail }>(`/api/plans/${plan.id}/approvals/${approvalId}`, {
        decision,
      }),
    );
  }

  async function saveTask(task: PlanTask): Promise<void> {
    if (!plan) return;
    const description = descriptionDraft.trim();
    if (description.length === 0 || description === task.description) {
      setEditingTaskId(null);
      return;
    }
    await act(() =>
      api.patch<{ plan: PlanDetail }>(`/api/plans/${plan.id}/steps/${task.id}`, { description }),
    );
    setEditingTaskId(null);
  }

  async function removeTask(task: PlanTask): Promise<void> {
    if (!plan) return;
    await act(() =>
      api.patch<{ plan: PlanDetail }>(`/api/plans/${plan.id}/steps/${task.id}`, { removed: true }),
    );
  }

  async function executeTask(task: PlanTask): Promise<void> {
    if (!plan || busy) return;
    const approval = plan.approvals.find(
      (entry) => entry.scope === 'task' && entry.taskId === task.id && entry.status === 'approved',
    );
    setBusy(true);
    setError(null);
    setExecution(null);
    try {
      const result = await api.post<{
        result: { taskId: string; status: string; detail: string; output?: unknown };
      }>(`/api/plans/${plan.id}/tasks/${task.id}/execute`, {
        idempotencyKey: crypto.randomUUID(),
        approvalId: approval?.id ?? null,
        workspaceId: workspaceId || null,
      });
      setExecution({
        taskId: task.id,
        status: result.result.status,
        detail: result.result.detail,
        output: result.result.output ?? null,
      });
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The task did not execute.');
    } finally {
      setBusy(false);
    }
  }

  async function replan(): Promise<void> {
    if (!plan) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<{ plan: PlanDetail | null }>('/api/plans', {
        request: plan.originalRequest,
        conversationId,
        replanOf: plan.id,
      });
      if (result.plan) setPlan(result.plan);
      else await load();
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'A replacement plan could not be created.',
      );
    } finally {
      setBusy(false);
    }
  }

  if (!plan && !notice && !loading && !error) return null;

  const planApproval = plan ? pendingApproval(plan, 'plan') : null;
  const taskApprovals = plan
    ? plan.approvals.filter(
        (approval) => approval.scope === 'task' && approval.status === 'pending',
      )
    : [];
  const canReview = plan
    ? ['awaiting_approval', 'approved', 'ready', 'blocked'].includes(plan.status)
    : false;

  return (
    <section className="ae-plan" aria-label="Plan">
      <div className="ae-plan__head">
        <div>
          <p className="ae-eyebrow">Planning</p>
          <h2 className="ae-plan__title">{plan ? plan.intendedOutcome : 'Request planning'}</h2>
        </div>
        {plan ? (
          <span className={`ae-plan__status ae-plan__status--${plan.status}`}>
            {statusLabel(plan.status)}
          </span>
        ) : null}
      </div>

      {notice ? <p className="ae-plan__notice">{notice}</p> : null}
      {error ? (
        <p className="ae-form-error" role="alert">
          {error}
        </p>
      ) : null}
      {loading ? <p className="ae-plan__muted">Loading plans…</p> : null}

      {plan ? (
        <>
          <p className="ae-plan__summary">{plan.summary}</p>
          <div className="ae-plan__meta">
            <span>{plan.tasks.length} tasks</span>
            <span>{plan.risk} risk</span>
            <span>
              {plan.executionSupport === 'none'
                ? 'Execution adapters not installed'
                : 'Adapter execution available'}
            </span>
          </div>

          {plan.tasks.some((task) =>
            task.capabilities.some((id) => id.startsWith('development.')),
          ) ? (
            <label className="ae-field ae-plan__workspace">
              <span className="ae-field__label">Development workspace</span>
              <select
                className="ae-input"
                value={workspaceId}
                onChange={(event) => setWorkspaceId(event.target.value)}
              >
                <option value="">Select a workspace</option>
                {workspaces.map((workspace) => (
                  <option key={workspace.id} value={workspace.id}>
                    {workspace.name} ({workspace.projectType})
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {execution ? (
            <div className="ae-plan__execution" role="status">
              <p>
                <strong>{execution.status}</strong> — {execution.detail}
              </p>
              {execution.output ? (
                <pre className="ae-plan__execution-output">
                  {JSON.stringify(execution.output, null, 2).slice(0, 12_000)}
                </pre>
              ) : null}
            </div>
          ) : null}

          {plan.status === 'awaiting_approval' && planApproval ? (
            <div className="ae-plan__approval" role="group" aria-label="Plan approval">
              <p>
                Review this exact plan before it can move forward. Consequential tasks still need
                their own approvals.
              </p>
              <div className="ae-inline">
                <button
                  type="button"
                  className="ae-button ae-button--sm ae-button--primary"
                  onClick={() => void approvePlan(planApproval.id)}
                  disabled={busy}
                >
                  {busy ? 'Approving…' : 'Approve plan'}
                </button>
                <button
                  type="button"
                  className="ae-button ae-button--sm ae-button--quiet"
                  onClick={() => void rejectPlan()}
                  disabled={busy}
                >
                  Reject
                </button>
              </div>
            </div>
          ) : null}

          <ol className="ae-plan__tasks" aria-label="Plan tasks">
            {plan.tasks.map((task, index) => {
              const approval = taskApprovals.find((entry) => entry.taskId === task.id);
              const isEditing = editingTaskId === task.id;
              const canEditTask =
                canReview &&
                !['completed', 'cancelled', 'skipped', 'running'].includes(task.status);
              return (
                <li key={task.id} className={`ae-plan__task ae-plan__task--${task.status}`}>
                  <div className="ae-plan__task-head">
                    <span className="ae-plan__task-index ae-numeric">{index + 1}</span>
                    <div className="ae-plan__task-title-wrap">
                      <h3 className="ae-plan__task-title">
                        {task.title}
                        {task.optional ? <span className="ae-plan__tag">optional</span> : null}
                      </h3>
                      <p className="ae-plan__task-meta">
                        {taskStatusLabel(task.status)}
                        {task.dependencies.length > 0
                          ? ` · after ${task.dependencies.length} ${
                              task.dependencies.length === 1 ? 'task' : 'tasks'
                            }`
                          : ''}
                      </p>
                    </div>
                  </div>

                  {isEditing ? (
                    <div className="ae-plan__edit">
                      <label className="ae-visually-hidden" htmlFor={`plan-task-${task.id}`}>
                        Task description
                      </label>
                      <textarea
                        id={`plan-task-${task.id}`}
                        className="ae-input ae-plan__edit-input"
                        value={descriptionDraft}
                        onChange={(event) => setDescriptionDraft(event.target.value)}
                        maxLength={1_200}
                        rows={3}
                      />
                      <div className="ae-inline">
                        <button
                          type="button"
                          className="ae-button ae-button--sm ae-button--primary"
                          onClick={() => void saveTask(task)}
                          disabled={busy}
                        >
                          Save task
                        </button>
                        <button
                          type="button"
                          className="ae-button ae-button--sm ae-button--quiet"
                          onClick={() => setEditingTaskId(null)}
                          disabled={busy}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="ae-plan__task-description">{task.description}</p>
                  )}

                  {task.capabilities.length > 0 ? (
                    <div className="ae-plan__capabilities">
                      {task.capabilities.map((capability) => (
                        <span key={capability} className="ae-plan__capability">
                          {capability}
                        </span>
                      ))}
                    </div>
                  ) : null}

                  {task.expectedOutputs.length > 0 ? (
                    <p className="ae-plan__outputs">Expected: {task.expectedOutputs.join(' · ')}</p>
                  ) : null}

                  {task.blockerDetail ? (
                    <p className="ae-plan__blocker" role="note">
                      {task.blockerDetail}
                    </p>
                  ) : null}

                  {approval ? (
                    <div className="ae-plan__task-actions">
                      <span>This action needs fresh approval.</span>
                      <button
                        type="button"
                        className="ae-button ae-button--sm ae-button--quiet"
                        onClick={() => void decideTask(approval.id, 'approved')}
                        disabled={busy}
                      >
                        Approve action
                      </button>
                      <button
                        type="button"
                        className="ae-button ae-button--sm ae-button--quiet"
                        onClick={() => void decideTask(approval.id, 'rejected')}
                        disabled={busy}
                      >
                        Reject action
                      </button>
                    </div>
                  ) : null}

                  {task.status === 'ready' &&
                  ['approved', 'ready', 'running'].includes(plan.status) ? (
                    <div className="ae-plan__task-actions">
                      <button
                        type="button"
                        className="ae-button ae-button--sm ae-button--primary"
                        onClick={() => void executeTask(task)}
                        disabled={busy}
                      >
                        {busy ? 'Executing…' : 'Run task'}
                      </button>
                      <span>
                        Runs only this task through its installed adapter. Approval is consumed
                        before execution.
                      </span>
                    </div>
                  ) : null}

                  {canEditTask && !isEditing ? (
                    <div className="ae-plan__task-actions">
                      <button
                        type="button"
                        className="ae-message__action"
                        onClick={() => {
                          setEditingTaskId(task.id);
                          setDescriptionDraft(task.description);
                        }}
                        disabled={busy}
                      >
                        Edit task
                      </button>
                      {task.optional ? (
                        <button
                          type="button"
                          className="ae-message__action"
                          onClick={() => void removeTask(task)}
                          disabled={busy}
                        >
                          Remove optional task
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>

          <div className="ae-plan__footer">
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--quiet"
              onClick={() => void replan()}
              disabled={busy}
            >
              Replan
            </button>
            {plan.status !== 'completed' && plan.status !== 'cancelled' ? (
              <button
                type="button"
                className="ae-button ae-button--sm ae-button--quiet"
                onClick={() => void cancelPlan()}
                disabled={busy}
              >
                Cancel plan
              </button>
            ) : null}
          </div>
        </>
      ) : null}
    </section>
  );
}
