import { randomUUID } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { createSqliteBrowserRepository } from '@/lib/modules/browser/repository';
import { getDatabase } from '@/lib/db';
import { createTestService, PREVIEW_URL } from './browser-helpers';

async function readySession(service: ReturnType<typeof createTestService>, owner: string) {
  return service.createSession(owner, {
    previewId: randomUUID(),
    allowExternal: false,
    viewport: { name: 'iphone-xr', width: 414, height: 896 },
  });
}

describe('browser workflows', () => {
  it('executes a low-risk workflow and records a verified run', async () => {
    const service = createTestService();
    const owner = `workflow-owner-${randomUUID()}`;
    const session = await readySession(service, owner);

    const workflow = await service.createWorkflow(owner, {
      sessionId: session.session.id,
      description: 'Open the generated app and confirm its heading.',
      steps: [
        {
          key: 'open',
          action: 'navigate',
          description: 'Open the preview',
          url: PREVIEW_URL,
          expected: [{ type: 'title_contains', value: 'Generated app' }],
          timeoutMs: 5_000,
          risk: 'low',
          approvalRequired: false,
          continueOnFailure: false,
        },
        {
          key: 'inspect',
          action: 'inspect',
          description: 'Inspect the page',
          expected: [{ type: 'text_visible', value: 'Generated app' }],
          timeoutMs: 5_000,
          risk: 'low',
          approvalRequired: false,
          continueOnFailure: false,
        },
      ],
      expectedOutcomes: [
        {
          type: 'element_visible',
          locator: { strategy: 'role', role: 'button', name: 'Continue' },
        },
      ],
      timeoutMs: 20_000,
    });

    expect(workflow.status).toBe('ready');
    expect(workflow.approvalRequired).toBe(false);

    const executed = await service.executeWorkflow(owner, workflow.id);
    expect(executed.status).toBe('passed');
    expect(executed.latestRun?.status).toBe('passed');
    expect(executed.latestRun?.stepResults).toHaveLength(2);
    expect(executed.latestRun?.assertions.length).toBe(3);
    expect(executed.latestRun?.evidence[0]?.kind).toBe('screenshot');
    await service.stop(owner, session.session.id);
  });

  it('requires approval for a submit and consumes the approval once', async () => {
    const service = createTestService();
    const owner = `workflow-owner-${randomUUID()}`;
    const session = await readySession(service, owner);

    const workflow = await service.createWorkflow(owner, {
      sessionId: session.session.id,
      description: 'Submit the contact form.',
      steps: [
        {
          key: 'submit',
          action: 'submit',
          description: 'Submit the form',
          locator: { strategy: 'role', role: 'button', name: 'Continue' },
          expected: [],
          timeoutMs: 5_000,
          risk: 'low',
          approvalRequired: false,
          continueOnFailure: false,
        },
      ],
      expectedOutcomes: [{ type: 'title_contains', value: 'Generated app' }],
      timeoutMs: 20_000,
    });

    expect(workflow.status).toBe('awaiting_approval');
    expect(workflow.approvalRequired).toBe(true);
    await expect(service.executeWorkflow(owner, workflow.id)).rejects.toThrow();

    const approved = await service.approveWorkflow(owner, workflow.id, 'approve');
    expect(approved.status).toBe('ready');
    const executed = await service.executeWorkflow(owner, workflow.id);
    expect(executed.status).toBe('passed');
    expect(executed.approvals[0]?.status).toBe('consumed');

    await expect(service.executeWorkflow(owner, workflow.id)).rejects.toThrow(
      'not ready to execute',
    );
    await service.stop(owner, session.session.id);
  });

  it('invalidates approval when the workflow changes after approval', async () => {
    const repository = createSqliteBrowserRepository({ db: getDatabase() });
    const service = createTestService({ repository });
    const owner = `workflow-owner-${randomUUID()}`;
    const session = await readySession(service, owner);

    const workflow = await service.createWorkflow(owner, {
      sessionId: session.session.id,
      description: 'Submit a form safely.',
      steps: [
        {
          key: 'submit',
          action: 'submit',
          description: 'Submit the form',
          locator: { strategy: 'role', role: 'button', name: 'Continue' },
          expected: [],
          timeoutMs: 5_000,
          risk: 'low',
          approvalRequired: false,
          continueOnFailure: false,
        },
      ],
      expectedOutcomes: [],
      timeoutMs: 20_000,
    });

    await service.approveWorkflow(owner, workflow.id, 'approve');
    await repository.updateWorkflow(owner, workflow.id, {
      steps: workflow.steps.map((step) => ({
        ...step,
        description: 'Submit a different form after approval.',
      })),
    });

    await expect(service.executeWorkflow(owner, workflow.id)).rejects.toThrow();
    await service.stop(owner, session.session.id);
  });

  it('rejects a workflow owned by another owner', async () => {
    const service = createTestService();
    const owner = `workflow-owner-${randomUUID()}`;
    const other = `workflow-owner-${randomUUID()}`;
    const session = await readySession(service, owner);
    const workflow = await service.createWorkflow(owner, {
      sessionId: session.session.id,
      description: 'Read the generated page.',
      steps: [
        {
          key: 'inspect',
          action: 'inspect',
          description: 'Inspect the page',
          expected: [],
          timeoutMs: 5_000,
          risk: 'low',
          approvalRequired: false,
          continueOnFailure: false,
        },
      ],
      expectedOutcomes: [],
      timeoutMs: 10_000,
    });

    await expect(service.getWorkflow(other, workflow.id)).rejects.toThrow('workflow was not found');
    await service.stop(owner, session.session.id);
  });
});
