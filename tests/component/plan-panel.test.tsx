/* eslint-disable @typescript-eslint/require-await -- test fetch doubles are intentionally synchronous. */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PlanPanel } from '@/components/chat/PlanPanel';
import type { PlanDetail } from '@/lib/modules/planning';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function plan(status: PlanDetail['status'] = 'awaiting_approval'): PlanDetail {
  return {
    id: 'plan-1',
    ownerId: 'owner-1',
    conversationId: 'conversation-1',
    sourceMessageId: null,
    originalRequest: 'Research the options and then review them.',
    intendedOutcome: 'A reviewed research brief.',
    summary: 'Research first, then verify the result.',
    status,
    risk: 'medium',
    requiresApproval: true,
    provider: 'gemini',
    model: 'gemini-test',
    plannerVersion: '1.0.0',
    executionSupport: 'none',
    correlationId: 'correlation-1',
    idempotencyKey: null,
    approvedAt: null,
    cancelledAt: null,
    completedAt: null,
    expiresAt: null,
    lastErrorCode: null,
    createdAt: '2026-12-08T12:00:00.000Z',
    updatedAt: '2026-12-08T12:00:00.000Z',
    taskCount: 2,
    completedTaskCount: 0,
    blockedTaskCount: 0,
    pendingApprovalCount: 2,
    understanding: {
      kind: 'research',
      confidence: 0.8,
      intendedOutcome: 'A reviewed research brief.',
      requiresPlan: true,
      requirements: [],
      constraints: [],
      expectedDeliverables: ['A brief'],
      suggestedCapabilities: [],
      missingInformation: [],
      clarificationQuestion: null,
      risks: [],
      externalDependencies: [],
      approvalRequirements: [],
      risk: 'medium',
      rationale: 'Research work.',
    },
    context: {
      conversationId: 'conversation-1',
      conversationMessageCount: 1,
      memoryCount: 0,
      documentCount: 0,
      conflictCount: 0,
      sources: ['conversation'],
      boundedChars: 120,
    },
    tasks: [
      {
        id: 'task-1',
        planId: 'plan-1',
        ownerId: 'owner-1',
        sequence: 0,
        key: 'research',
        title: 'Research the options',
        description: 'Gather evidence for the comparison.',
        kind: 'research',
        status: 'ready',
        capabilities: ['planning.validate'],
        inputs: [],
        expectedOutputs: ['Evidence notes'],
        preconditions: [],
        dependencies: [],
        risk: 'low',
        approvalRequired: false,
        optional: false,
        conditional: null,
        estimatedComplexity: 'small',
        attemptCount: 0,
        maxAttempts: 1,
        startedAt: null,
        completedAt: null,
        failedAt: null,
        blockerCode: null,
        blockerDetail: null,
        failureCode: null,
        failureDetail: null,
        result: null,
        idempotencyKey: null,
        createdAt: '2026-12-08T12:00:00.000Z',
        updatedAt: '2026-12-08T12:00:00.000Z',
      },
      {
        id: 'task-2',
        planId: 'plan-1',
        ownerId: 'owner-1',
        sequence: 1,
        key: 'send',
        title: 'Send the brief',
        description: 'Send the approved brief to the owner.',
        kind: 'action',
        status: 'awaiting_approval',
        capabilities: ['planning.validate'],
        inputs: [],
        expectedOutputs: ['Sent confirmation'],
        preconditions: ['Owner approval'],
        dependencies: ['task-1'],
        risk: 'high',
        approvalRequired: true,
        optional: false,
        conditional: null,
        estimatedComplexity: 'small',
        attemptCount: 0,
        maxAttempts: 1,
        startedAt: null,
        completedAt: null,
        failedAt: null,
        blockerCode: null,
        blockerDetail: null,
        failureCode: null,
        failureDetail: null,
        result: null,
        idempotencyKey: null,
        createdAt: '2026-12-08T12:00:00.000Z',
        updatedAt: '2026-12-08T12:00:00.000Z',
      },
    ],
    approvals: [
      {
        id: 'approval-plan',
        ownerId: 'owner-1',
        planId: 'plan-1',
        taskId: null,
        scope: 'plan',
        action: 'plan.approve',
        payloadHash: 'hash',
        status: 'pending',
        requestedAt: '2026-12-08T12:00:00.000Z',
        decidedAt: null,
        expiresAt: '2099-12-09T12:00:00.000Z',
        consumedAt: null,
        reason: null,
      },
      {
        id: 'approval-task',
        ownerId: 'owner-1',
        planId: 'plan-1',
        taskId: 'task-2',
        scope: 'task',
        action: 'task.execute',
        payloadHash: 'hash-task',
        status: 'pending',
        requestedAt: '2026-12-08T12:00:00.000Z',
        decidedAt: null,
        expiresAt: '2099-12-09T12:00:00.000Z',
        consumedAt: null,
        reason: null,
      },
    ],
    events: [],
  };
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe('plan panel', () => {
  it('shows tasks, dependencies and approval boundaries without claiming execution', () => {
    render(
      <PlanPanel
        conversationId="conversation-1"
        initialPlan={plan()}
        notice="This plan needs review."
      />,
    );

    expect(screen.getByText('A reviewed research brief.')).toBeInTheDocument();
    expect(screen.getByText('Research the options')).toBeInTheDocument();
    expect(screen.getByText('Send the brief')).toBeInTheDocument();
    expect(screen.getByText('Execution adapters not installed')).toBeInTheDocument();
    expect(screen.getByText('This action needs fresh approval.')).toBeInTheDocument();
    expect(screen.getByText('This plan needs review.')).toBeInTheDocument();
  });

  it('approves the exact plan payload through the API', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = input instanceof Request ? input.url : String(input);
      expect(url).toContain('/api/plans/plan-1/approve');
      return jsonResponse({ plan: plan('approved') });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<PlanPanel conversationId="conversation-1" initialPlan={plan()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Approve plan' }));

    await waitFor(() => expect(screen.getByText('Approved')).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('executes a ready development task through the adapter route', async () => {
    const devPlan = plan('approved');
    devPlan.executionSupport = 'adapter';
    devPlan.tasks = [
      {
        ...devPlan.tasks[0]!,
        id: 'task-dev',
        title: 'Create the landing page',
        status: 'ready',
        capabilities: ['development.file.create'],
        approvalRequired: true,
      },
    ];
    devPlan.approvals = [
      {
        ...devPlan.approvals[1]!,
        id: 'approval-dev',
        taskId: 'task-dev',
        status: 'approved',
      },
    ];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/api/development/workspaces')) {
        return jsonResponse({
          items: [
            {
              id: 'workspace-1',
              name: 'Site',
              projectType: 'website',
              status: 'active',
            },
          ],
        });
      }
      if (url.includes('/tasks/task-dev/execute')) {
        return jsonResponse({
          result: {
            taskId: 'task-dev',
            status: 'completed',
            detail: 'File created and hash verified.',
            output: { path: 'index.html' },
          },
        });
      }
      if (url.includes('/api/plans?') || url.endsWith('/api/plans')) {
        return jsonResponse({ items: [{ id: 'plan-1' }] });
      }
      if (url.endsWith('/api/plans/plan-1')) return jsonResponse({ plan: devPlan });
      return jsonResponse({ error: { code: 'not_found', message: 'not found' } }, 404);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<PlanPanel conversationId="conversation-1" initialPlan={devPlan} />);
    await waitFor(() => expect(screen.getByLabelText('Development workspace')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Run task' }));
    await waitFor(() =>
      expect(screen.getByText(/File created and hash verified/)).toBeInTheDocument(),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/plans/plan-1/tasks/task-dev/execute',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('renders a blocked planning notice without inventing a plan', () => {
    render(
      <PlanPanel
        conversationId="conversation-1"
        initialPlan={null}
        notice="AI-assisted planning is blocked because GEMINI_API_KEY is not configured."
      />,
    );
    expect(screen.getByRole('heading', { name: 'Request planning' })).toBeInTheDocument();
    expect(screen.getByText(/GEMINI_API_KEY is not configured/)).toBeInTheDocument();
  });

  it('does not render a plan when there is nothing to review', () => {
    const { container } = render(
      <PlanPanel conversationId="conversation-1" initialPlan={null} notice={null} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
