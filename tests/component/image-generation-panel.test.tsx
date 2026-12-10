import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ImageGenerationPanel } from '@/components/chat/ImageGenerationPanel';
import type { MultimodalStatus } from '@/lib/modules/multimodal';

function status(available = true): MultimodalStatus {
  return {
    provider: {
      id: 'gemini',
      displayName: 'Gemini',
      state: 'connected',
      verified: true,
      usable: true,
      detail: 'Verified',
      model: 'gemini-test',
    },
    imageGeneration: {
      configured: available,
      available,
      state: available ? 'connected' : 'implemented',
      model: 'imagen-test',
      editModel: null,
      maxOutputs: 2,
      aspectRatios: ['1:1', '16:9'],
      detail: available
        ? 'Image generation is configured. A successful artifact is still required before verification.'
        : 'Add GEMINI_API_KEY and configure GEMINI_IMAGE_MODEL.',
      limitations: [],
    },
    voice: {
      browserSynthesis: 'client_side',
      serverSynthesis: 'unavailable',
      detail: 'Browser speech only.',
    },
    media: {
      total: 0,
      images: 0,
      audio: 0,
      videos: 0,
      documents: 0,
      models: 0,
      maxImageBytes: 10_000_000,
      maxAudioBytes: 20_000_000,
      maxVideoBytes: 200_000_000,
      maxModelBytes: 50_000_000,
      maxPerMessage: 4,
      retentionDays: 7,
    },
  };
}

function pathOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
}

function bodyOf(init: RequestInit | undefined): string {
  return typeof init?.body === 'string' ? init.body : '';
}

function jsonResponse(body: unknown, statusCode = 200): Response {
  return new Response(JSON.stringify(body), {
    status: statusCode,
    headers: { 'content-type': 'application/json' },
  });
}

describe('image generation panel', () => {
  it('disables generation with an honest reason when the provider is unavailable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<(input: RequestInfo | URL) => Promise<Response>>().mockImplementation((url) => {
        if (pathOf(url).includes('/api/multimodal/status')) {
          return Promise.resolve(jsonResponse({ status: status(false) }));
        }
        return Promise.resolve(jsonResponse({ items: [] }));
      }),
    );
    render(<ImageGenerationPanel conversationId="conversation-1" onComplete={vi.fn()} />);

    await userEvent.click(screen.getByRole('button', { name: 'Open image studio' }));
    expect(await screen.findByText(/Add GEMINI_API_KEY/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Generate image' })).toBeDisabled();
    expect(screen.getByLabelText('Upload a source image to edit')).toBeDisabled();
    expect(screen.getByText(/GEMINI_IMAGE_EDIT_MODEL names an edit-capable model/)).toBeVisible();
  });

  it('queues a real image job with the selected prompt and aspect ratio', async () => {
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockImplementation((url, init) => {
        const path = pathOf(url);
        if (path.includes('/api/multimodal/status')) {
          return Promise.resolve(jsonResponse({ status: status() }));
        }
        if (path.includes('/api/attachments?')) return Promise.resolve(jsonResponse({ items: [] }));
        if (path.endsWith('/api/multimodal/images') && init?.method === 'POST') {
          return Promise.resolve(
            jsonResponse({
              deduplicated: false,
              job: {
                id: 'job-1',
                status: 'queued',
                resultSummary: null,
                lastErrorDetail: null,
                result: null,
              },
            }),
          );
        }
        if (path.includes('/api/jobs/job-1')) {
          return Promise.resolve(
            jsonResponse({
              job: {
                id: 'job-1',
                status: 'queued',
                resultSummary: null,
                lastErrorDetail: null,
                result: null,
              },
            }),
          );
        }
        return Promise.resolve(jsonResponse({}));
      });
    vi.stubGlobal('fetch', fetchMock);
    render(<ImageGenerationPanel conversationId="conversation-1" onComplete={vi.fn()} />);

    await userEvent.click(screen.getByRole('button', { name: 'Open image studio' }));
    await screen.findByText(/configured/);
    await userEvent.type(screen.getByLabelText('Describe the image'), 'A silver horizon');
    await userEvent.selectOptions(screen.getByLabelText('Aspect ratio'), '16:9');
    await userEvent.selectOptions(screen.getByLabelText('Outputs'), '2');
    await userEvent.click(screen.getByRole('button', { name: 'Generate image' }));

    await waitFor(() =>
      expect(
        screen.getByText(/Image request queued with the background worker/),
      ).toBeInTheDocument(),
    );
    const post = fetchMock.mock.calls.find(
      ([url, init]) => pathOf(url).endsWith('/api/multimodal/images') && init?.method === 'POST',
    );
    expect(post).toBeDefined();
    expect(JSON.parse(bodyOf(post?.[1]))).toMatchObject({
      conversationId: 'conversation-1',
      prompt: 'A silver horizon',
      aspectRatio: '16:9',
      numberOfImages: 2,
    });
  });
});
