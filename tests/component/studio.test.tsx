import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { CompositionEditor } from '@/components/studio/CompositionEditor';
import { StudioLibrary } from '@/components/studio/StudioLibrary';
import type { MediaAssetSummary, MediaListResult } from '@/lib/modules/multimodal';
import type {
  StudioBrandKit,
  StudioComposition,
  StudioCompositionVersion,
  StudioProjectSummary,
  StudioStatus,
} from '@/lib/modules/studio/types';

const pushMock = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: pushMock }) }));

const PROJECT_ID = '11111111-1111-4111-8111-111111111111';
const CONVERSATION_ID = '22222222-2222-4222-8222-222222222222';
const COMPOSITION_ID = '33333333-3333-4333-8333-333333333333';
const ASSET_ID = '44444444-4444-4444-8444-444444444444';

function summary(overrides: Partial<StudioProjectSummary> = {}): StudioProjectSummary {
  return {
    id: PROJECT_ID,
    name: 'Launch campaign',
    description: 'A quiet metallic campaign.',
    brief: 'Keep every claim supportable.',
    conversationId: CONVERSATION_ID,
    brandKitId: null,
    status: 'active',
    compositionCount: 0,
    assetCount: 0,
    createdAt: '2026-12-08T12:00:00.000Z',
    updatedAt: '2026-12-08T12:00:00.000Z',
    archivedAt: null,
    ...overrides,
  };
}

function asset(): MediaAssetSummary {
  return {
    id: ASSET_ID,
    attachmentId: ASSET_ID,
    conversationId: CONVERSATION_ID,
    conversationTitle: 'Launch campaign',
    kind: 'image',
    name: 'hero.png',
    mimeType: 'image/png',
    sizeBytes: 1024,
    url: `/api/attachments/${ASSET_ID}`,
    origin: 'upload',
    status: 'ready',
    provider: null,
    model: null,
    prompt: null,
    aspectRatio: null,
    parentId: null,
    rootId: ASSET_ID,
    version: 1,
    generationJobId: null,
    media: null,
    createdAt: '2026-12-08T12:00:00.000Z',
    updatedAt: '2026-12-08T12:00:00.000Z',
  };
}

function composition(overrides: Partial<StudioComposition> = {}): StudioComposition {
  return {
    id: COMPOSITION_ID,
    projectId: PROJECT_ID,
    name: 'Key visual',
    currentVersion: 1,
    width: 1080,
    height: 1080,
    background: '#0b0b0e',
    elementCount: 1,
    sourceAssetIds: [],
    exportCount: 0,
    createdAt: '2026-12-08T12:00:00.000Z',
    updatedAt: '2026-12-08T12:00:00.000Z',
    document: {
      version: 1,
      canvas: { width: 1080, height: 1080, background: '#0b0b0e' },
      elements: [
        {
          id: '55555555-5555-4555-8555-555555555555',
          type: 'text',
          text: 'A silver horizon',
          x: 80,
          y: 760,
          width: 920,
          height: 180,
          opacity: 1,
          fontFamily: 'orbitron',
          fontSize: 64,
          fontWeight: 600,
          color: '#f1f2f4',
          backgroundColor: null,
          align: 'left',
          lineHeight: 1.1,
          letterSpacing: 0,
        },
      ],
    },
    ...overrides,
  };
}

function status(): StudioStatus {
  return {
    storage: { ready: true, detail: 'SQLite durable storage is ready.' },
    projects: 0,
    archivedProjects: 0,
    compositions: 0,
    exports: 0,
    editor: { state: 'client_side', detail: 'The composition editor runs in this browser.' },
    export: {
      state: 'client_side',
      formats: ['png', 'jpeg'],
      maxDimension: 4096,
      detail: 'Export is rendered locally and verified on the server.',
    },
  };
}

function emptyMedia(): MediaListResult {
  return { items: [], total: 0, limit: 24, offset: 0 };
}

function jsonResponse(body: unknown, statusCode = 200): Response {
  return new Response(JSON.stringify(body), {
    status: statusCode,
    headers: { 'content-type': 'application/json' },
  });
}

function pathOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
}

describe('Creative Studio library', () => {
  it('shows honest empty states and creates a project through the API', async () => {
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockImplementation((url) => {
        const path = pathOf(url);
        if (path.includes('/api/media?')) return Promise.resolve(jsonResponse(emptyMedia()));
        return Promise.resolve(jsonResponse({ project: summary() }, 201));
      });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <StudioLibrary
        initial={{ items: [], total: 0, limit: 24, offset: 0 }}
        brandKits={[]}
        status={status()}
        recentMedia={emptyMedia()}
      />,
    );

    expect(screen.getByText('Creative intelligence')).toBeInTheDocument();
    expect(screen.getByText('No projects in this view')).toBeInTheDocument();
    expect(screen.getByText('No images yet')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Create a brand kit' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'New Studio project' }));
    await userEvent.type(screen.getByLabelText('Project name'), 'Launch campaign');
    await userEvent.type(screen.getByLabelText('Private brief'), 'Keep every claim supportable.');
    await userEvent.click(screen.getByRole('button', { name: 'Create and open project' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/studio/projects',
        expect.objectContaining({ method: 'POST' }),
      ),
    );
    expect(pushMock).toHaveBeenCalledWith(`/studio/${PROJECT_ID}`);
  });
});

describe('Composition editor', () => {
  it('adds a layer and saves an explicit version', async () => {
    const onSaved = vi.fn();
    const base = composition();
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockImplementation((url, init) => {
        if (
          pathOf(url).includes(`/api/studio/compositions/${COMPOSITION_ID}`) &&
          init?.method === 'PATCH'
        ) {
          const payload = JSON.parse(typeof init.body === 'string' ? init.body : '{}') as {
            name: string;
            document: StudioComposition['document'];
          };
          return Promise.resolve(
            jsonResponse({
              composition: {
                ...base,
                name: payload.name,
                document: payload.document,
                currentVersion: 2,
                elementCount: payload.document.elements.length,
              },
            }),
          );
        }
        return Promise.resolve(jsonResponse({}));
      });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <CompositionEditor
        composition={base}
        project={{ id: PROJECT_ID, conversationId: CONVERSATION_ID, name: 'Launch campaign' }}
        assets={[]}
        brandKit={null}
        exports={[]}
        onSaved={onSaved}
        onDeleted={vi.fn()}
        onRefreshProject={vi.fn(() => Promise.resolve(undefined))}
      />,
    );

    expect(screen.getByLabelText('Composition name')).toHaveValue('Key visual');
    expect(screen.getByRole('button', { name: 'Save version' })).toBeDisabled();
    expect(screen.getAllByText('A silver horizon').length).toBeGreaterThan(0);

    await userEvent.click(screen.getByRole('button', { name: 'Add text' }));
    expect(screen.getAllByText('Your words').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Save version' })).toBeEnabled();

    await userEvent.click(screen.getByRole('button', { name: 'Save version' }));
    expect(await screen.findByText('Version 2 saved.')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/studio/compositions/${COMPOSITION_ID}`,
      expect.objectContaining({ method: 'PATCH' }),
    );
    const rawBody = fetchMock.mock.calls[0]?.[1]?.body;
    const payload = JSON.parse(typeof rawBody === 'string' ? rawBody : '{}') as {
      document: { elements: unknown[] };
    };
    expect(payload.document.elements).toHaveLength(2);
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ currentVersion: 2 }));
  });

  it('loads version history without inventing versions', async () => {
    const versions: StudioCompositionVersion[] = [
      {
        id: '66666666-6666-4666-8666-666666666666',
        compositionId: COMPOSITION_ID,
        version: 1,
        width: 1080,
        height: 1080,
        background: '#0b0b0e',
        document: composition().document,
        sourceAssetIds: [],
        createdAt: '2026-12-08T12:00:00.000Z',
      },
    ];
    vi.stubGlobal(
      'fetch',
      vi
        .fn<(input: RequestInfo | URL) => Promise<Response>>()
        .mockResolvedValue(jsonResponse({ versions })),
    );

    render(
      <CompositionEditor
        composition={composition()}
        project={{ id: PROJECT_ID, conversationId: CONVERSATION_ID, name: 'Launch campaign' }}
        assets={[]}
        brandKit={null}
        exports={[]}
        onSaved={vi.fn()}
        onDeleted={vi.fn()}
        onRefreshProject={vi.fn(() => Promise.resolve(undefined))}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Show versions' }));
    expect(await screen.findByText('Version 1')).toBeInTheDocument();
    expect(screen.getByText(/1080×1080/)).toBeInTheDocument();
  });

  it('renders linked assets and exposes the brand kit action', async () => {
    const kit: StudioBrandKit = {
      id: '77777777-7777-4777-8777-777777777777',
      name: 'A E signature',
      logoAttachmentId: null,
      logo: null,
      primaryColor: '#d7e1f0',
      secondaryColor: '#b9c6dc',
      headingFont: 'orbitron',
      bodyFont: 'inter',
      guidance: 'Quiet and precise.',
      layoutPreferences: { padding: 64, align: 'left' },
      createdAt: '2026-12-08T12:00:00.000Z',
      updatedAt: '2026-12-08T12:00:00.000Z',
    };
    render(
      <CompositionEditor
        composition={composition()}
        project={{ id: PROJECT_ID, conversationId: CONVERSATION_ID, name: 'Launch campaign' }}
        assets={[{ asset: asset(), role: 'uploaded', linked: false, exportId: null }]}
        brandKit={kit}
        exports={[]}
        onSaved={vi.fn()}
        onDeleted={vi.fn()}
        onRefreshProject={vi.fn(() => Promise.resolve(undefined))}
      />,
    );

    expect(screen.getByRole('img', { name: 'hero.png' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add to canvas' })).toBeInTheDocument();
    const canvas = screen.getByRole('application', { name: /Composition canvas/ });
    await userEvent.click(canvas);
    expect(screen.getByRole('button', { name: /Apply brand kit/ })).toBeInTheDocument();
  });
});
