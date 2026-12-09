/* eslint-disable @typescript-eslint/require-await -- deterministic test double. */
import { describe, expect, it } from 'vitest';

import type { IntelligenceProvider } from '@/lib/modules/intelligence';
import { planBrowserWorkflow } from '@/lib/modules/browser/planner';
import type { BrowserSessionRecord } from '@/lib/modules/browser/types';

const session = {
  targetOrigin: 'http://127.0.0.1:4321',
  scope: 'preview',
} as unknown as BrowserSessionRecord;

function provider(text: string, usable = true): IntelligenceProvider {
  return {
    status: async () => ({
      state: usable ? 'connected' : 'configured_unverified',
      usable,
      provider: 'gemini',
      model: 'gemini-test',
      detail: '',
    }),
    generate: async () => ({
      text,
      provider: 'gemini',
      model: 'gemini-test',
    }),
  } as unknown as IntelligenceProvider;
}

describe('browser workflow planner', () => {
  it('validates a proposed plan and applies local risk classification', async () => {
    const result = await planBrowserWorkflow(
      { request: 'Check the page loads', session, page: null },
      provider(
        JSON.stringify({
          description: 'Open the generated app.',
          steps: [
            {
              key: 'open',
              action: 'navigate',
              description: 'Open the preview',
              url: 'http://127.0.0.1:4321/api/preview/token/',
              expected: [],
              timeoutMs: 5000,
              risk: 'low',
              approvalRequired: false,
              continueOnFailure: false,
            },
          ],
        }),
      ),
    );

    expect(result.state).toBe('proposed');
    if (result.state !== 'proposed') return;
    expect(result.steps).toHaveLength(1);
    expect(result.steps[0]?.action).toBe('navigate');
    expect(result.notes.join(' ')).toContain('validated');
  });

  it('raises approval even when the model says a risky action is safe', async () => {
    const result = await planBrowserWorkflow(
      { request: 'Delete the account', session, page: null },
      provider(
        JSON.stringify({
          description: 'Delete the account.',
          steps: [
            {
              key: 'delete',
              action: 'click',
              description: 'Delete account',
              locator: { strategy: 'role', role: 'button', name: 'Delete account' },
              expected: [],
              timeoutMs: 5000,
              risk: 'low',
              approvalRequired: false,
              continueOnFailure: false,
            },
          ],
        }),
      ),
    );

    expect(result.state).toBe('proposed');
    if (result.state !== 'proposed') return;
    expect(result.steps[0]).toMatchObject({ risk: 'critical', approvalRequired: true });
  });

  it('rejects malformed model output instead of inventing a plan', async () => {
    await expect(
      planBrowserWorkflow({ request: 'Do something', session, page: null }, provider('not json')),
    ).rejects.toThrow('not JSON');
  });

  it('blocks planning when the intelligence provider is not usable', async () => {
    const result = await planBrowserWorkflow(
      { request: 'Check the page', session, page: null },
      provider('{}', false),
    );
    expect(result.state).toBe('blocked');
  });
});
