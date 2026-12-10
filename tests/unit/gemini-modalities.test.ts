// @vitest-environment node
/* eslint-disable @typescript-eslint/require-await -- test doubles are intentionally synchronous. */
import { describe, expect, it, vi } from 'vitest';

import {
  createGeminiProvider,
  type GeminiClient,
  type ProviderStreamEvent,
} from '@/lib/modules/intelligence';

function provider(client: GeminiClient) {
  return createGeminiProvider({
    client,
    config: {
      apiKey: 'test-key',
      model: 'gemini-test',
      timeoutMs: 500,
      verifyTimeoutMs: 200,
      maxOutputTokens: 128,
      thinkingLevel: 'low',
    },
    publishStatus: () => undefined,
    now: () => new Date('2026-12-08T12:00:00.000Z'),
  });
}

async function* events() {
  yield {
    event_type: 'step.delta',
    delta: { type: 'text', text: 'I see it.' },
    metadata: {},
  };
  yield {
    event_type: 'interaction.completed',
    interaction: { status: 'completed', usage: { total_tokens: 4 } },
  };
}

describe('Gemini multimodal modalities', () => {
  it('reports implemented but unavailable image input before verification', async () => {
    const instance = createGeminiProvider({
      config: { apiKey: null },
      client: { interactions: { create: vi.fn() } } as unknown as GeminiClient,
      publishStatus: () => undefined,
    });
    const status = await instance.status();
    const image = status.modalities?.find(
      (entry) => entry.modality === 'image' && entry.direction === 'input',
    );
    expect(image).toMatchObject({
      state: 'implemented',
      configured: false,
      available: false,
      providerSupported: true,
    });
    const speech = status.modalities?.find(
      (entry) => entry.modality === 'audio' && entry.direction === 'output',
    );
    expect(speech).toMatchObject({ state: 'blocked', available: false });
  });

  it('generates verified WAV speech only after the provider connection is live', async () => {
    const create = vi.fn().mockResolvedValue({ output_text: 'OK' });
    const generateContent = vi.fn().mockResolvedValue({
      candidates: [
        {
          content: {
            parts: [
              {
                inlineData: {
                  mimeType: 'audio/l16;rate=24000',
                  data: Buffer.alloc(4_800 * 2).toString('base64'),
                },
              },
            ],
          },
        },
      ],
    });
    const instance = createGeminiProvider({
      client: {
        interactions: { create },
        models: { generateContent },
      } as unknown as GeminiClient,
      config: {
        apiKey: 'test-key',
        model: 'gemini-test',
        timeoutMs: 500,
        verifyTimeoutMs: 200,
        maxOutputTokens: 128,
        thinkingLevel: 'low',
        ttsModel: 'gemini-tts-test',
        ttsTimeoutMs: 500,
        ttsMaxChars: 1_000,
      },
      publishStatus: () => undefined,
      now: () => new Date('2026-12-08T12:00:00.000Z'),
    });
    await instance.verify();
    const before = await instance.status();
    expect(
      before.modalities?.find(
        (entry) => entry.modality === 'audio' && entry.direction === 'output',
      ),
    ).toMatchObject({ state: 'configured', configured: true, available: false });

    const result = await instance.generateSpeech?.({
      text: 'A quiet silver horizon.',
      voice: 'Kore',
    });
    expect(result?.speech.format).toBe('wav');
    expect(result?.speech.durationSeconds).toBeCloseTo(0.2, 2);
    const bytes = Buffer.from(result!.speech.data, 'base64');
    expect(bytes.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(bytes.subarray(8, 12).toString('ascii')).toBe('WAVE');

    const after = await instance.status();
    expect(
      after.modalities?.find((entry) => entry.modality === 'audio' && entry.direction === 'output'),
    ).toMatchObject({ state: 'verified', configured: true, available: true });
  });

  it('marks image input runnable only after a live verification', async () => {
    const create = vi.fn().mockResolvedValue({ output_text: 'OK' });
    const instance = provider({ interactions: { create } } as unknown as GeminiClient);
    const before = await instance.status();
    expect(
      before.modalities?.find((entry) => entry.modality === 'image' && entry.direction === 'input')
        ?.available,
    ).toBe(false);
    await instance.verify();
    const after = await instance.status();
    expect(
      after.modalities?.find((entry) => entry.modality === 'image' && entry.direction === 'input'),
    ).toMatchObject({ state: 'connected', available: true, configured: true });
  });

  it('serialises image, audio and document parts into the provider request', async () => {
    const create = vi
      .fn()
      .mockResolvedValueOnce({ output_text: 'OK' })
      .mockResolvedValueOnce(events());
    const instance = provider({ interactions: { create } } as unknown as GeminiClient);
    await instance.verify();

    const collected: ProviderStreamEvent[] = [];
    for await (const event of instance.stream({
      messages: [
        {
          role: 'user',
          content: 'Inspect these.',
          parts: [
            { type: 'image', mimeType: 'image/png', data: 'aW1hZ2U=', name: 'screen.png' },
            { type: 'audio', mimeType: 'audio/webm', data: 'YXVkaW8=', name: 'voice.webm' },
            { type: 'document', mimeType: 'application/pdf', data: 'cGRm', name: 'brief.pdf' },
            { type: 'text', text: 'Extracted text' },
          ],
        },
      ],
    })) {
      collected.push(event);
    }

    const params = create.mock.calls[1]?.[0] as {
      input: Array<{ content: Array<Record<string, unknown>> }>;
    };
    expect(params.input[0]?.content).toEqual(
      expect.arrayContaining([
        { type: 'image', mime_type: 'image/png', data: 'aW1hZ2U=' },
        { type: 'audio', mime_type: 'audio/webm', data: 'YXVkaW8=' },
        { type: 'document', mime_type: 'application/pdf', data: 'cGRm' },
        { type: 'text', text: 'Extracted text' },
      ]),
    );
    expect(collected.at(-1)).toMatchObject({ type: 'done' });
  });
});
