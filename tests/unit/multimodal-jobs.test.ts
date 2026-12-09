// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

import { createJobHandlers } from '@/lib/modules/jobs/handlers';
import { MULTIMODAL_JOB_TYPES } from '@/lib/modules/jobs/multimodal-jobs';

function job(overrides: Record<string, unknown> = {}) {
  return {
    id: 'job-image-1',
    ownerId: 'owner-1',
    jobType: 'multimodal.image.generate',
    title: 'Image',
    description: 'Image',
    payload: {
      conversationId: 'conversation-1',
      prompt: 'A silver horizon',
      aspectRatio: '16:9',
      numberOfImages: 2,
    },
    status: 'queued',
    priority: 0,
    idempotencyKey: null,
    attemptCount: 0,
    maxRetries: 0,
    timeoutMs: 150_000,
    approvalRequired: false,
    approvalStatus: 'not_required',
    conversationId: 'conversation-1',
    ...overrides,
  } as never;
}

function context(overrides: Record<string, unknown> = {}) {
  return {
    ownerId: 'owner-1',
    job: job(overrides),
    signal: new AbortController().signal,
    reportProgress: vi.fn(() => Promise.resolve()),
  };
}

function handlers(
  multimodal: { generateImage: ReturnType<typeof vi.fn>; editImage: ReturnType<typeof vi.fn> },
  analyseAttachment = vi.fn(),
) {
  return createJobHandlers({
    multimodal: multimodal as never,
    analyseAttachment: analyseAttachment as never,
    notifications: {
      create: vi.fn(() => Promise.resolve({ id: 'notification-1' })),
    } as never,
  });
}

describe('multimodal job handlers', () => {
  it('passes the exact owner-scoped image request and returns persisted assets', async () => {
    const generateImage = vi.fn((_input: Record<string, unknown>) =>
      Promise.resolve({
        provider: 'gemini',
        model: 'imagen-test',
        assets: [{ asset: { id: 'asset-1', version: 1 }, messageId: 'message-1' }],
      }),
    );
    const editImage = vi.fn();
    const handler = handlers({ generateImage, editImage }).get('multimodal.image.generate');
    const result = await handler!.execute(context());

    expect(generateImage.mock.calls[0]?.[0]).toMatchObject({
      ownerId: 'owner-1',
      conversationId: 'conversation-1',
      prompt: 'A silver horizon',
      aspectRatio: '16:9',
      numberOfImages: 2,
      generationJobId: 'job-image-1',
    });
    expect(generateImage.mock.calls[0]?.[0]?.signal).toBeInstanceOf(AbortSignal);
    expect(result).toMatchObject({
      status: 'completed',
      summary: 'Generated 1 image with imagen-test.',
      externalState: 'confirmed',
      output: { assets: [{ id: 'asset-1', version: 1 }] },
    });
  });

  it('edits with the selected source image and never retries a failed provider call', async () => {
    const generateImage = vi.fn();
    const editImage = vi.fn(() =>
      Promise.resolve({
        provider: 'gemini',
        model: 'image-edit-test',
        assets: [{ asset: { id: 'asset-2', version: 2 }, messageId: 'message-2' }],
      }),
    );
    const handler = handlers({ generateImage, editImage }).get('multimodal.image.edit');
    const result = await handler!.execute(
      context({
        jobType: 'multimodal.image.edit',
        payload: {
          conversationId: 'conversation-1',
          prompt: 'Warmer',
          aspectRatio: '1:1',
          numberOfImages: 1,
          sourceAttachmentId: 'attachment-1',
        },
      }),
    );

    expect(editImage).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerId: 'owner-1',
        conversationId: 'conversation-1',
        prompt: 'Warmer',
        sourceAttachmentId: 'attachment-1',
        generationJobId: 'job-image-1',
      }),
    );
    expect(result).toMatchObject({ status: 'completed', externalState: 'confirmed' });

    const failed = vi.fn(() => Promise.reject(new Error('provider failed after submission')));
    const failedHandler = handlers({ generateImage: failed, editImage }).get(
      'multimodal.image.generate',
    );
    await expect(failedHandler!.execute(context())).rejects.toMatchObject({
      code: 'multimodal_image_failed',
      retryable: false,
    });
  });

  it('transcribes owner audio through the existing attachment analyser', async () => {
    const analyseAttachment = vi.fn(() =>
      Promise.resolve({ provider: 'gemini', model: 'gemini-audio', text: 'hello' }),
    );
    const handler = handlers({ generateImage: vi.fn(), editImage: vi.fn() }, analyseAttachment).get(
      'multimodal.audio.transcribe',
    );
    const result = await handler!.execute(
      context({
        jobType: 'multimodal.audio.transcribe',
        payload: { attachmentId: 'attachment-1' },
      }),
    );

    expect(analyseAttachment).toHaveBeenCalledWith({
      ownerId: 'owner-1',
      attachmentId: 'attachment-1',
      mode: 'transcribe',
    });
    expect(result).toMatchObject({
      status: 'completed',
      output: { attachmentId: 'attachment-1', chars: 5 },
      externalState: 'confirmed',
    });
  });

  it('rejects incomplete edit and transcription payloads before provider work', async () => {
    const editImage = vi.fn();
    const analyseAttachment = vi.fn();
    const editHandler = handlers({ generateImage: vi.fn(), editImage }).get(
      'multimodal.image.edit',
    );
    await expect(
      editHandler!.execute(
        context({
          jobType: 'multimodal.image.edit',
          payload: { conversationId: 'conversation-1', prompt: 'Warmer' },
        }),
      ),
    ).rejects.toMatchObject({ code: 'invalid_payload', retryable: false });
    expect(editImage).not.toHaveBeenCalled();

    const transcribeHandler = handlers(
      { generateImage: vi.fn(), editImage },
      analyseAttachment,
    ).get('multimodal.audio.transcribe');
    await expect(
      transcribeHandler!.execute(
        context({ jobType: 'multimodal.audio.transcribe', payload: { attachmentId: '' } }),
      ),
    ).rejects.toMatchObject({ code: 'invalid_payload', retryable: false });
    expect(analyseAttachment).not.toHaveBeenCalled();
  });

  it('validates job payloads without inventing UUID-only identifiers', () => {
    for (const jobType of MULTIMODAL_JOB_TYPES) {
      const result =
        jobType.id === 'multimodal.audio.transcribe'
          ? jobType.payloadSchema.safeParse({ attachmentId: 'attachment-local-1' })
          : jobType.id === 'multimodal.image.edit'
            ? jobType.payloadSchema.safeParse({
                conversationId: 'conversation-local-1',
                prompt: 'Edit',
                sourceAttachmentId: 'attachment-local-1',
              })
            : jobType.payloadSchema.safeParse({
                conversationId: 'conversation-local-1',
                prompt: 'Generate',
              });
      expect(result.success, jobType.id).toBe(true);
    }
  });
});
