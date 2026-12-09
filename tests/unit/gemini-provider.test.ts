// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

import {
  createGeminiProvider,
  IntelligenceProviderError,
  type GeminiClient,
  type ProviderStreamEvent,
} from '@/lib/modules/intelligence';

function clientWith(
  handler: (params: Record<string, unknown>, options?: Record<string, unknown>) => unknown,
): GeminiClient {
  return { interactions: { create: vi.fn(handler) } } as unknown as GeminiClient;
}

function provider(client: GeminiClient, overrides: Record<string, unknown> = {}) {
  return createGeminiProvider({
    client,
    config: {
      apiKey: 'test-key',
      model: 'gemini-test',
      timeoutMs: 500,
      verifyTimeoutMs: 200,
      maxOutputTokens: 128,
      thinkingLevel: 'low',
      ...overrides,
    },
    publishStatus: () => undefined,
    now: () => new Date('2026-12-08T12:00:00.000Z'),
  });
}

async function verified(client: GeminiClient) {
  const instance = provider(client);
  await instance.verify();
  return instance;
}

async function collect(iterable: AsyncIterable<ProviderStreamEvent>) {
  const events: ProviderStreamEvent[] = [];
  for await (const event of iterable) events.push(event);
  return events;
}

function matching(value: Record<string, unknown>): Record<string, unknown> {
  return expect.objectContaining(value) as Record<string, unknown>;
}

function imageProvider(options: { generatedImages?: unknown[]; editGeneratedImages?: unknown[] }): {
  instance: ReturnType<typeof createGeminiProvider>;
  generateImages: ReturnType<typeof vi.fn>;
  editImage: ReturnType<typeof vi.fn>;
} {
  const generateImages = vi.fn(() =>
    Promise.resolve({ generatedImages: options.generatedImages ?? [] }),
  );
  const editImage = vi.fn(() =>
    Promise.resolve({ generatedImages: options.editGeneratedImages ?? [] }),
  );
  const client = {
    interactions: { create: vi.fn(() => Promise.resolve({ output_text: 'OK' })) },
    models: { generateImages, editImage },
  } as unknown as GeminiClient;
  return {
    instance: provider(client, {
      imageModel: 'imagen-test',
      imageEditModel: 'image-edit-test',
      imageTimeoutMs: 500,
      imageMaxOutputs: 2,
    }),
    generateImages,
    editImage,
  };
}

describe('Gemini provider adapter', () => {
  it('stays unconfigured without a key and never fakes a connection', async () => {
    const instance = createGeminiProvider({
      config: { apiKey: null },
      client: clientWith(() => ({ output_text: 'OK' })),
      publishStatus: () => undefined,
    });

    const status = await instance.status();
    expect(status.state).toBe('unconfigured');
    expect(status.usable).toBe(false);
    await expect(instance.verify()).rejects.toMatchObject({ code: 'unconfigured' });
  });

  it('verifies with a bounded live request before claiming usability', async () => {
    const create = vi.fn().mockResolvedValue({ output_text: 'OK' });
    const instance = provider(clientWith(create));

    expect((await instance.status()).state).toBe('configured_unverified');
    expect((await instance.status()).usable).toBe(false);

    const result = await instance.verify();
    expect(result.status).toMatchObject({
      state: 'connected',
      verified: true,
      usable: true,
      model: 'gemini-test',
      lastVerifiedAt: '2026-12-08T12:00:00.000Z',
    });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'gemini-test', store: false }),
      expect.objectContaining({ timeout_ms: 200 }),
    );
  });

  it('records authentication failure honestly', async () => {
    const error = Object.assign(new Error('API key not valid'), { status: 401 });
    const instance = provider(clientWith(() => Promise.reject(error)));

    await expect(instance.verify()).rejects.toMatchObject({ code: 'authentication_failed' });
    const status = await instance.status();
    expect(status.state).toBe('authentication_failed');
    expect(status.usable).toBe(false);
    expect(status.lastFailure?.message).not.toContain('test-key');
    expect(status.lastFailure?.retryable).toBe(false);
  });

  it('treats an empty verification response as degraded, not connected', async () => {
    const instance = provider(clientWith(() => ({ output_text: '   ' })));
    await expect(instance.verify()).rejects.toMatchObject({ code: 'invalid_response' });
    expect((await instance.status()).state).toBe('degraded');
  });

  it('bounds verification with a timeout', async () => {
    const instance = provider(
      clientWith(() => new Promise(() => undefined)),
      { verifyTimeoutMs: 20 },
    );
    await expect(instance.verify()).rejects.toMatchObject({ code: 'timeout' });
    expect((await instance.status()).state).toBe('unavailable');
  });

  it('streams text deltas and usage from the Interactions API', async () => {
    const instance = await verified(
      clientWith((params) => {
        if (!params.stream) return { output_text: 'OK' };
        return (async function* () {
          await Promise.resolve();
          yield {
            event_type: 'step.delta',
            delta: { type: 'text', text: 'Hello ' },
            metadata: { total_usage: { total_input_tokens: 5, total_output_tokens: 1 } },
          };
          yield { event_type: 'step.delta', delta: { type: 'text', text: 'world' } };
          yield {
            event_type: 'interaction.completed',
            interaction: {
              status: 'completed',
              usage: { total_input_tokens: 5, total_output_tokens: 2, total_tokens: 7 },
            },
          };
        })();
      }),
    );

    const events = await collect(
      instance.stream({ messages: [{ role: 'user', content: 'Say hello' }] }),
    );
    expect(events.filter((event) => event.type === 'text')).toEqual([
      { type: 'text', text: 'Hello ' },
      { type: 'text', text: 'world' },
    ]);
    expect(events.at(-1)).toEqual({
      type: 'done',
      finishReason: 'completed',
      usage: { inputTokens: 5, outputTokens: 2, totalTokens: 7, thoughtTokens: null },
    });
  });

  it('refuses to stream before verification', async () => {
    const instance = provider(clientWith(() => ({ output_text: 'OK' })));
    await expect(
      collect(instance.stream({ messages: [{ role: 'user', content: 'hello' }] })),
    ).rejects.toBeInstanceOf(IntelligenceProviderError);
  });

  it('maps provider error events without leaking raw upstream text', async () => {
    const instance = await verified(
      clientWith((params) => {
        if (!params.stream) return { output_text: 'OK' };
        return (async function* () {
          await Promise.resolve();
          yield {
            event_type: 'error',
            error: { code: 'RESOURCE_EXHAUSTED', message: 'quota exceeded for key abc' },
          };
        })();
      }),
    );

    await expect(
      collect(instance.stream({ messages: [{ role: 'user', content: 'hello' }] })),
    ).rejects.toMatchObject({ code: 'rate_limited' });
    const status = await instance.status();
    expect(status.state).toBe('rate_limited');
    expect(status.lastFailure?.message).not.toContain('abc');
  });

  it('stops streaming when the caller aborts', async () => {
    const instance = await verified(
      clientWith((params) => {
        if (!params.stream) return { output_text: 'OK' };
        return (async function* () {
          await Promise.resolve();
          yield { event_type: 'step.delta', delta: { type: 'text', text: 'Partial' } };
          await new Promise((resolve) => setTimeout(resolve, 50));
          yield { event_type: 'step.delta', delta: { type: 'text', text: ' too late' } };
        })();
      }),
    );

    const controller = new AbortController();
    const stream = instance.stream({
      messages: [{ role: 'user', content: 'hello' }],
      signal: controller.signal,
    });
    const iterator = stream[Symbol.asyncIterator]();

    const first = await iterator.next();
    expect(first.value).toEqual({ type: 'text', text: 'Partial' });
    controller.abort();
    await expect(iterator.next()).rejects.toMatchObject({ code: 'cancelled' });
  });

  it('rejects an empty generated response', async () => {
    const instance = await verified(
      clientWith((params) => {
        if (!params.stream) return { output_text: 'OK' };
        return (async function* () {
          await Promise.resolve();
          yield { event_type: 'interaction.completed', interaction: { status: 'completed' } };
        })();
      }),
    );

    await expect(
      instance.generate({ messages: [{ role: 'user', content: 'hello' }] }),
    ).rejects.toMatchObject({ code: 'invalid_response' });
  });

  it('returns real generated image bytes and verifies the image path only after an artifact', async () => {
    const fake = imageProvider({
      generatedImages: [
        {
          image: { imageBytes: 'aW1hZ2U=', mimeType: 'image/png' },
          enhancedPrompt: 'A refined prompt',
        },
      ],
    });
    await fake.instance.verify();

    const result = await fake.instance.generateImage!({
      prompt: 'A silver horizon',
      aspectRatio: '16:9',
      numberOfImages: 4,
    });

    expect(result).toMatchObject({
      provider: 'gemini',
      model: 'imagen-test',
      images: [
        {
          mimeType: 'image/png',
          data: 'aW1hZ2U=',
          revisedPrompt: 'A refined prompt',
        },
      ],
    });
    expect(fake.generateImages).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'imagen-test',
        prompt: 'A silver horizon',
        config: matching({
          numberOfImages: 2,
          aspectRatio: '16:9',
          includeRaiReason: true,
        }),
      }),
    );

    const image = (await fake.instance.status()).modalities?.find(
      (entry) => entry.modality === 'image' && entry.direction === 'output',
    );
    expect(image).toMatchObject({ state: 'verified', available: true });
  });

  it('edits through the separately configured edit model without provider fallback', async () => {
    const fake = imageProvider({
      editGeneratedImages: [
        {
          image: { imageBytes: 'ZWRpdGVk', mimeType: 'image/jpeg' },
        },
      ],
    });
    await fake.instance.verify();

    const result = await fake.instance.editImage!({
      prompt: 'Warmer light',
      source: { mimeType: 'image/png', data: 'c291cmNl' },
      aspectRatio: '4:3',
    });

    expect(result.images[0]).toMatchObject({
      mimeType: 'image/jpeg',
      data: 'ZWRpdGVk',
    });
    expect(fake.editImage).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'image-edit-test',
        prompt: 'Warmer light',
        config: matching({ numberOfImages: 1, aspectRatio: '4:3' }),
      }),
    );
  });

  it('refuses to invent an image when the provider returns no usable artifact', async () => {
    const fake = imageProvider({
      generatedImages: [
        {
          image: { imageBytes: '', mimeType: 'image/png' },
          raiFilteredReason: 'Safety policy',
        },
      ],
    });
    await fake.instance.verify();

    await expect(
      fake.instance.generateImage!({ prompt: 'Blocked', aspectRatio: '1:1' }),
    ).rejects.toMatchObject({ code: 'blocked' });
  });
});
