import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { MediaLibrary } from '@/components/media/MediaLibrary';
import type { MediaAssetSummary, MediaListResult } from '@/lib/modules/multimodal';

function asset(overrides: Partial<MediaAssetSummary> = {}): MediaAssetSummary {
  return {
    id: 'attachment-1',
    attachmentId: 'attachment-1',
    conversationId: 'conversation-1',
    conversationTitle: 'Image study',
    kind: 'image',
    name: 'ae-generated-1.png',
    mimeType: 'image/png',
    sizeBytes: 2048,
    url: '/api/attachments/attachment-1',
    origin: 'generated',
    status: 'ready',
    provider: 'gemini',
    model: 'imagen-test',
    prompt: 'A silver horizon',
    aspectRatio: '16:9',
    parentId: null,
    rootId: 'attachment-1',
    version: 1,
    generationJobId: 'job-1',
    media: null,
    createdAt: '2026-12-08T12:00:00.000Z',
    updatedAt: '2026-12-08T12:00:00.000Z',
    ...overrides,
  };
}

function result(items: MediaAssetSummary[] = [asset()]): MediaListResult {
  return { items, total: items.length, limit: 24, offset: 0 };
}

function jsonResponse(body: unknown, statusCode = 200): Response {
  return new Response(JSON.stringify(body), {
    status: statusCode,
    headers: { 'content-type': 'application/json' },
  });
}

describe('media library', () => {
  it('shows provenance, versions and the conversation link', () => {
    render(<MediaLibrary initial={result()} />);

    expect(screen.getByAltText('ae-generated-1.png')).toHaveAttribute(
      'src',
      '/api/attachments/attachment-1',
    );
    expect(screen.getByText('Version 1')).toBeInTheDocument();
    expect(screen.getByText('gemini/imagen-test')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open conversation' })).toHaveAttribute(
      'href',
      '/chat/conversation-1',
    );
  });

  it('shows an honest empty state without pretending media exists', () => {
    render(<MediaLibrary initial={result([])} />);
    expect(screen.getByText('No media matches this view.')).toBeInTheDocument();
    expect(
      screen.getByText(/Assets appear\s+here only after a real file exists/),
    ).toBeInTheDocument();
  });

  it('renames an asset through the API', async () => {
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse({ asset: asset({ name: 'renamed.png' }) }));
    vi.stubGlobal('fetch', fetchMock);

    render(<MediaLibrary initial={result()} />);

    await userEvent.click(screen.getByRole('button', { name: 'Rename ae-generated-1.png' }));
    const input = screen.getByLabelText('Asset name');
    await userEvent.clear(input);
    await userEvent.type(input, 'renamed.png');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.getByText('renamed.png')).toBeInTheDocument());
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/media/attachment-1');
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('PATCH');
  });

  it('deletes an asset only after explicit confirmation', async () => {
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse({ deleted: true }));
    vi.stubGlobal('fetch', fetchMock);

    render(<MediaLibrary initial={result()} />);

    await userEvent.click(screen.getByRole('button', { name: 'Delete ae-generated-1.png' }));
    expect(screen.getByRole('button', { name: 'Confirm delete' })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Confirm delete' }));
    await waitFor(() =>
      expect(screen.queryByAltText('ae-generated-1.png')).not.toBeInTheDocument(),
    );
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('DELETE');
  });
});
