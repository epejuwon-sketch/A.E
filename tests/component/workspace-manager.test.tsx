/* eslint-disable @typescript-eslint/require-await -- test fetch doubles are intentionally synchronous. */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkspaceManager } from '@/components/settings/WorkspaceManager';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const workspace = {
  id: 'workspace-1',
  ownerId: 'owner-1',
  name: 'Portfolio site',
  description: '',
  projectType: 'website',
  status: 'active',
  storageLimitBytes: 1_000_000,
  fileLimit: 50,
  fileSizeLimitBytes: 100_000,
  planId: null,
  taskId: null,
  accessPolicy: {
    fileWrites: true,
    commandExecution: true,
    network: 'none',
    artifactRetrieval: true,
  },
  createdAt: '2026-12-08T12:00:00.000Z',
  updatedAt: '2026-12-08T12:00:00.000Z',
  lastActivityAt: '2026-12-08T12:00:00.000Z',
  closedAt: null,
  storageUsedBytes: 12,
  fileCount: 1,
  directoryCount: 0,
};

const detail = {
  ...workspace,
  files: [
    {
      id: 'file-1',
      workspaceId: 'workspace-1',
      ownerId: 'owner-1',
      path: 'index.html',
      kind: 'file',
      sizeBytes: 12,
      contentHash: 'a'.repeat(64),
      revision: 1,
      createdAt: '2026-12-08T12:00:00.000Z',
      updatedAt: '2026-12-08T12:00:00.000Z',
    },
  ],
  processes: [],
  artifacts: [],
  manifest: {
    workspaceId: 'workspace-1',
    generatedAt: '2026-12-08T12:00:00.000Z',
    fileCount: 1,
    directoryCount: 0,
    totalBytes: 12,
    entries: [],
  },
};

describe('WorkspaceManager', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        if (url.includes('/api/development/status')) {
          return jsonResponse({
            status: {
              state: 'degraded',
              detail: 'Workspace file operations are available.',
              storage: {
                state: 'ready',
                detail: 'ready',
                workspaceCount: 1,
                processCount: 0,
                artifactCount: 0,
              },
              commandRunner: {
                state: 'blocked',
                provider: 'docker',
                detail: 'Docker is unavailable.',
                image: 'node:24-alpine',
                network: 'none',
                isolation: [],
              },
              preview: { state: 'unavailable', provider: 'none', detail: 'none', url: null },
              limits: {
                storageLimitBytes: 1_000_000,
                fileLimit: 50,
                fileSizeLimitBytes: 100_000,
              },
              executionAdapters: 36,
            },
          });
        }
        if (url.endsWith('/api/development/workspaces')) {
          if (init?.method === 'POST') return jsonResponse({ workspace }, 201);
          return jsonResponse({ items: [workspace], total: 1 });
        }
        if (url.endsWith('/api/development/workspaces/workspace-1')) {
          return jsonResponse({ workspace: detail });
        }
        if (url.includes('/api/development/workspaces/workspace-1/files')) {
          return jsonResponse({ file: detail.files[0] }, 201);
        }
        return jsonResponse({ error: { code: 'not_found', message: 'not found' } }, 404);
      }),
    );
  });

  it('shows the isolated environment, lists workspaces and creates a file', async () => {
    const user = userEvent.setup();
    render(<WorkspaceManager authenticated />);

    expect(await screen.findByText('Portfolio site')).toBeInTheDocument();
    expect(screen.getByText(/Command runner: blocked/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Portfolio site/ }));
    expect(await screen.findByText('index.html')).toBeInTheDocument();

    await user.clear(screen.getByLabelText('New file path'));
    await user.type(screen.getByLabelText('New file path'), 'about.html');
    await user.type(screen.getByLabelText('Initial content'), '<h1>About</h1>');
    await user.click(screen.getByRole('button', { name: 'Create file' }));

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        '/api/development/workspaces/workspace-1/files',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });
});
