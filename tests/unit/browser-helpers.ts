/* eslint-disable @typescript-eslint/require-await -- deterministic test doubles. */
import { getDatabase } from '@/lib/db';
import { createSqliteBrowserRepository } from '@/lib/modules/browser/repository';
import type { BrowserRepository } from '@/lib/modules/browser/repository';
import type { DockerBrowserRuntime } from '@/lib/modules/browser/runtime/docker-runtime';
import { createBrowserService, type BrowserService } from '@/lib/modules/browser/service';
import type { BrowserPageInfo, BrowserPageSnapshot } from '@/lib/modules/browser/types';

export const PREVIEW_URL = 'http://127.0.0.1:4321/api/preview/test-token/index.html';

export function testPage(overrides: Partial<BrowserPageInfo> = {}): BrowserPageInfo {
  return {
    url: PREVIEW_URL,
    title: 'Generated app',
    language: 'en',
    visibleText: 'Generated app. Continue.',
    headings: [{ level: 1, text: 'Generated app' }],
    links: [
      {
        tag: 'a',
        role: 'link',
        name: 'About',
        text: 'About',
        href: '/about',
        type: null,
        label: null,
        placeholder: null,
        ariaLabel: null,
        ariaLabelledBy: null,
        disabled: false,
        sensitive: false,
        locator: { strategy: 'role', role: 'link', name: 'About' },
      },
    ],
    buttons: [
      {
        tag: 'button',
        role: 'button',
        name: 'Continue',
        text: 'Continue',
        href: null,
        type: 'button',
        label: null,
        placeholder: null,
        ariaLabel: null,
        ariaLabelledBy: null,
        disabled: false,
        sensitive: false,
        locator: { strategy: 'role', role: 'button', name: 'Continue' },
      },
    ],
    inputs: [],
    selects: [],
    checkboxes: [],
    radios: [],
    landmarks: [],
    dialogs: [],
    tables: [],
    counts: {
      links: 1,
      buttons: 1,
      inputs: 0,
      selects: 0,
      checkboxes: 0,
      radios: 0,
      dialogs: 0,
      tables: 0,
    },
    truncated: false,
    collectedAt: new Date().toISOString(),
    ...overrides,
  };
}

export function testSnapshot(overrides: Partial<BrowserPageInfo> = {}): BrowserPageSnapshot {
  return {
    page: testPage(overrides),
    console: [],
    pageErrors: [],
    network: [],
    accessibility: [],
    screenshot: null,
  };
}

export interface FakeRuntimeCalls {
  type: string;
  [key: string]: unknown;
}

export function createFakeRuntime(
  options: {
    calls?: FakeRuntimeCalls[];
    browserVersion?: string;
    snapshot?: BrowserPageSnapshot;
  } = {},
): DockerBrowserRuntime {
  const calls = options.calls ?? [];
  const snapshot = options.snapshot ?? testSnapshot();
  const runtime = {
    status: async () => ({
      state: 'ready' as const,
      detail: 'Test runtime',
      image: 'test',
      browserVersion: 'test-chromium',
      isolation: ['test'],
    }),
    start: async () => ({
      browserVersion: options.browserVersion ?? 'test-chromium',
      send: async (command: { type: string; [key: string]: unknown }) => {
        calls.push(command);
        switch (command.type) {
          case 'navigate':
            return {
              status: 200,
              url: command.url ?? snapshot.page.url,
              title: snapshot.page.title,
            };
          case 'inspect':
            return snapshot;
          case 'screenshot':
            return {
              path: `${typeof command.name === 'string' ? command.name : 'screenshot'}.png`,
              hash: 'a'.repeat(64),
              bytes: 12,
            };
          case 'assert':
            return {
              results: (command.outcomes as unknown[]).map(() => ({
                expected: {},
                passed: true,
                actual: 'matched',
                detail: null,
              })),
              console: [],
              network: [],
              pageErrors: [],
              url: snapshot.page.url,
              title: snapshot.page.title,
            };
          case 'act':
            return {
              actual: `${String(command.action)} completed`,
              url: snapshot.page.url,
              title: snapshot.page.title,
            };
          default:
            throw new Error(`Unexpected browser command: ${command.type}`);
        }
      },
      stop: async () => undefined,
    }),
    stop: async () => undefined,
    cleanupOrphans: async () => undefined,
  };
  return runtime as unknown as DockerBrowserRuntime;
}

export function createFakePreviews(options: { state?: string; url?: string } = {}) {
  const state = options.state ?? 'healthy';
  const url = options.url ?? PREVIEW_URL;
  return {
    get: async (ownerId: string, _previewId: string) => ({
      preview: {
        id: null,
        ownerId,
        workspaceId: null,
        state,
        healthStatus: state === 'healthy' ? 'healthy' : 'unavailable',
        expiresAt: new Date(Date.now() + 600_000).toISOString(),
      },
      healthChecks: [],
      verification: null,
    }),
    open: async () => ({ previewUrl: url, token: 'test-token' }),
  } as unknown as NonNullable<NonNullable<Parameters<typeof createBrowserService>[0]>['previews']>;
}

export function createTestService(
  options: {
    runtime?: DockerBrowserRuntime;
    repository?: BrowserRepository;
    previews?: ReturnType<typeof createFakePreviews>;
  } = {},
): BrowserService {
  return createBrowserService({
    repository: options.repository ?? createSqliteBrowserRepository({ db: getDatabase() }),
    runtime: options.runtime ?? createFakeRuntime(),
    previews: options.previews ?? createFakePreviews(),
    now: () => new Date('2026-01-01T00:00:00.000Z'),
  });
}
