import { Buffer } from 'node:buffer';

import { OWNER_ID } from '@/lib/modules/account';
import { getAttachmentRepository, type AttachmentRepository } from '@/lib/modules/attachments';
import { getConversationRepository, type ConversationRepository } from '@/lib/modules/conversation';
import {
  getDefaultProvider,
  IMAGE_ASPECT_RATIOS,
  isProviderError,
  type IntelligenceProvider,
} from '@/lib/modules/intelligence';
import { waterflow, type WaterflowBus } from '@/lib/modules/waterflow/bus';
import { createEnvelope, WATERFLOW_TOPICS } from '@/lib/modules/waterflow/events';
import { getServerEnv } from '@/lib/platform/env';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/platform/errors';
import { logger } from '@/lib/platform/logger';

import { getMultimodalRepository, type MultimodalRepository } from './repository';
import type {
  GeneratedImageAsset,
  ImageAssetRequest,
  ImageEditAssetRequest,
  MediaAssetSummary,
  MediaListOptions,
  MediaListResult,
  MediaOrigin,
  MultimodalStatus,
} from './types';

export interface MultimodalServiceOptions {
  provider?: IntelligenceProvider;
  attachments?: AttachmentRepository;
  conversations?: ConversationRepository;
  repository?: MultimodalRepository;
  bus?: WaterflowBus;
  now?: () => Date;
}

function aspect(value: string): string {
  return (IMAGE_ASPECT_RATIOS as readonly string[]).includes(value) ? value : '1:1';
}

function outputCount(value: number): number {
  const requested = Number.isFinite(value) ? Math.trunc(value) : 1;
  return Math.max(1, Math.min(getServerEnv().GEMINI_IMAGE_MAX_OUTPUTS, requested));
}

function prompt(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) throw new ValidationError('An image prompt is required.');
  return trimmed.slice(0, 2_000);
}

function imageBytes(data: string): Uint8Array {
  const clean = data.replace(/\s/g, '');
  if (clean.length === 0 || clean.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) {
    throw new ValidationError('The image provider returned invalid base64 data.');
  }
  const bytes = new Uint8Array(Buffer.from(clean, 'base64'));
  if (bytes.length === 0) throw new ValidationError('The image provider returned an empty image.');
  if (bytes.length > getServerEnv().A_E_ATTACHMENT_MAX_IMAGE_BYTES) {
    throw new ValidationError('The generated image exceeds the configured image size limit.');
  }
  return bytes;
}

function extensionFor(mimeType: string): string {
  return mimeType === 'image/jpeg' ? 'jpg' : mimeType === 'image/webp' ? 'webp' : 'png';
}

function safeError(error: unknown): unknown {
  if (isProviderError(error)) {
    if (error.code === 'cancelled') return error;
    return new ConflictError(error.publicMessage);
  }
  return error;
}

export function createMultimodalService(options: MultimodalServiceOptions = {}) {
  const provider = options.provider ?? getDefaultProvider();
  const attachments = options.attachments ?? getAttachmentRepository();
  const conversations = options.conversations ?? getConversationRepository();
  const repository = options.repository ?? getMultimodalRepository();
  const bus = options.bus ?? waterflow;
  const now = options.now ?? (() => new Date());

  function publish(
    topic: (typeof WATERFLOW_TOPICS)[keyof typeof WATERFLOW_TOPICS],
    payload: Record<string, unknown>,
  ): void {
    void bus.publish(createEnvelope(topic, 'multimodal.service', payload)).catch((error) => {
      logger.warn('multimodal.waterflow_publish_failed', { topic, error });
    });
  }

  async function status(ownerId: string = OWNER_ID): Promise<MultimodalStatus> {
    const current = await provider.status();
    const image = current.modalities?.find(
      (entry) => entry.modality === 'image' && entry.direction === 'output',
    );
    const counts = repository.counts(ownerId);
    const env = getServerEnv();
    const configured = Boolean(image?.configured);
    const available = Boolean(image?.available);
    const state = image?.state ?? 'unsupported';
    const detail = !image
      ? 'The configured provider does not expose image generation.'
      : !configured
        ? current.state === 'unconfigured'
          ? 'Add GEMINI_API_KEY and configure GEMINI_IMAGE_MODEL to enable image generation.'
          : 'Image generation is not configured.'
        : !available
          ? 'Image generation is configured, but the Gemini text connection must be verified before an attempt.'
          : 'Image generation is configured. A successful image artifact is required before it is reported as verified.';
    return {
      provider: {
        id: current.id,
        displayName: current.displayName,
        state: current.state,
        verified: current.verified,
        usable: current.usable,
        detail: current.detail,
        model: current.model,
      },
      imageGeneration: {
        configured,
        available,
        state,
        model: env.GEMINI_IMAGE_MODEL,
        editModel: env.GEMINI_IMAGE_EDIT_MODEL ?? null,
        maxOutputs: env.GEMINI_IMAGE_MAX_OUTPUTS,
        aspectRatios: [...IMAGE_ASPECT_RATIOS],
        detail,
        limitations: image?.limitations ?? [],
      },
      voice: {
        browserSynthesis: 'client_side',
        serverSynthesis: 'unavailable',
        detail:
          'Voice output uses the browser SpeechSynthesis API. No server speech model is configured, and no audio file is fabricated or persisted.',
      },
      media: {
        ...counts,
        maxImageBytes: env.A_E_ATTACHMENT_MAX_IMAGE_BYTES,
        maxAudioBytes: env.A_E_ATTACHMENT_MAX_AUDIO_BYTES,
        maxVideoBytes: env.A_E_ATTACHMENT_MAX_VIDEO_BYTES,
        maxModelBytes: env.A_E_ATTACHMENT_MAX_MODEL_BYTES,
        maxPerMessage: env.A_E_ATTACHMENT_MAX_PER_MESSAGE,
        retentionDays: env.A_E_ATTACHMENT_AUDIO_RETENTION_DAYS,
      },
    };
  }

  async function requireImageReady(editing = false): Promise<void> {
    const current = await status();
    if (!current.imageGeneration.available) {
      throw new ConflictError(current.imageGeneration.detail);
    }
    if (editing && !current.imageGeneration.editModel) {
      throw new ConflictError(
        'Image editing is not configured. Set GEMINI_IMAGE_EDIT_MODEL to a supported editing model.',
      );
    }
    if (!editing && !provider.generateImage) {
      throw new ConflictError('The configured provider does not expose image generation.');
    }
    if (editing && !provider.editImage) {
      throw new ConflictError('The configured provider does not expose image editing.');
    }
  }

  async function requireConversation(ownerId: string, conversationId: string): Promise<void> {
    const conversation = await conversations.get(ownerId, conversationId);
    if (!conversation) throw new NotFoundError('Conversation not found.');
  }

  async function appendMessage(
    ownerId: string,
    conversationId: string,
    requestId: string,
    input: Parameters<ConversationRepository['appendMessage']>[2],
  ) {
    const existing = await conversations.findMessageByRequestId(ownerId, conversationId, requestId);
    if (existing) return existing;
    const appended = await conversations.appendMessage(ownerId, conversationId, input);
    if (!appended) throw new NotFoundError('Conversation not found.');
    return appended.message;
  }

  async function createAsset(input: {
    ownerId: string;
    conversationId: string;
    messageId: string;
    bytes: Uint8Array;
    mimeType: string;
    origin: MediaOrigin;
    provider: string;
    model: string;
    prompt: string;
    aspectRatio: string;
    parentAttachmentId: string | null;
    generationJobId: string;
    generationOutputIndex: number;
    metadata: Record<string, unknown>;
  }): Promise<MediaAssetSummary> {
    const created = await attachments.create({
      ownerId: input.ownerId,
      conversationId: input.conversationId,
      name: `ae-${input.origin}-${input.generationOutputIndex + 1}.${extensionFor(input.mimeType)}`,
      mimeType: input.mimeType,
      bytes: input.bytes,
    });
    try {
      await attachments.markReady(input.ownerId, created.id);
      const parent = input.parentAttachmentId
        ? repository.getMetadata(input.ownerId, input.parentAttachmentId)
        : null;
      const root = parent?.rootAttachmentId ?? input.parentAttachmentId ?? created.id;
      const version = parent ? parent.version + 1 : input.parentAttachmentId ? 2 : 1;
      repository.createMetadata({
        attachmentId: created.id,
        ownerId: input.ownerId,
        origin: input.origin,
        provider: input.provider,
        model: input.model,
        prompt: input.prompt,
        aspectRatio: input.aspectRatio,
        parentAttachmentId: input.parentAttachmentId,
        rootAttachmentId: root,
        version,
        generationJobId: input.generationJobId,
        generationOutputIndex: input.generationOutputIndex,
        metadata: input.metadata,
      });
      await attachments.link(input.ownerId, input.conversationId, input.messageId, [created.id]);
      const asset = repository.getAsset(input.ownerId, created.id);
      if (!asset) throw new Error('The generated asset could not be read after persistence.');
      publish(WATERFLOW_TOPICS.multimodalAssetCreated, {
        assetId: asset.id,
        conversationId: asset.conversationId,
        origin: asset.origin,
        kind: asset.kind,
        provider: asset.provider,
        model: asset.model,
        version: asset.version,
      });
      return asset;
    } catch (error) {
      await attachments.remove(input.ownerId, created.id).catch(() => undefined);
      throw error;
    }
  }

  async function generatedAssets(
    input: ImageAssetRequest,
    editingSourceId: string | null,
  ): Promise<{ assets: GeneratedImageAsset[]; provider: string; model: string }> {
    const existing = repository.findByGenerationJob(input.ownerId, input.generationJobId);
    if (existing.length > 0) {
      return {
        assets: existing.map((asset) => ({ asset, messageId: '' })),
        provider: existing[0]?.provider ?? 'gemini',
        model: existing[0]?.model ?? getServerEnv().GEMINI_IMAGE_MODEL,
      };
    }
    await requireConversation(input.ownerId, input.conversationId);
    await requireImageReady(Boolean(editingSourceId));
    const text = prompt(input.prompt);
    const ratio = aspect(input.aspectRatio);

    let source: Awaited<ReturnType<AttachmentRepository['read']>> | null = null;
    if (editingSourceId) {
      source = await attachments.read(input.ownerId, editingSourceId);
      if (source.record.conversationId !== input.conversationId) {
        throw new ValidationError('The source image belongs to a different conversation.');
      }
      if (source.record.kind !== 'image') {
        throw new ValidationError('Only an image attachment can be edited.');
      }
    }

    await appendMessage(
      input.ownerId,
      input.conversationId,
      `multimodal-image-user:${input.generationJobId}`,
      {
        role: 'user',
        content: editingSourceId ? `Edit this image: ${text}` : text,
        status: 'complete',
        requestId: `multimodal-image-user:${input.generationJobId}`,
      },
    );

    let result;
    try {
      result = source
        ? await provider.editImage!({
            prompt: text,
            source: {
              mimeType: source.record.mimeType,
              data: Buffer.from(source.bytes).toString('base64'),
            },
            aspectRatio: ratio as (typeof IMAGE_ASPECT_RATIOS)[number],
            signal: input.signal,
          })
        : await provider.generateImage!({
            prompt: text,
            aspectRatio: ratio as (typeof IMAGE_ASPECT_RATIOS)[number],
            numberOfImages: outputCount(input.numberOfImages),
            signal: input.signal,
          });
    } catch (error) {
      publish(WATERFLOW_TOPICS.multimodalImageFailed, {
        conversationId: input.conversationId,
        generationJobId: input.generationJobId,
        code: isProviderError(error) ? error.code : 'image_generation_failed',
      });
      throw safeError(error);
    }
    if (input.signal?.aborted) {
      throw new ConflictError('Image generation was cancelled.');
    }
    if (result.images.length === 0) {
      publish(WATERFLOW_TOPICS.multimodalImageFailed, {
        conversationId: input.conversationId,
        generationJobId: input.generationJobId,
        code: 'empty_image_response',
      });
      throw new ConflictError('The provider returned no usable image. Nothing was stored.');
    }

    const assistantMessage = await appendMessage(
      input.ownerId,
      input.conversationId,
      `multimodal-image-assistant:${input.generationJobId}`,
      {
        role: 'assistant',
        content:
          result.images.length === 1
            ? `Generated an image with ${result.model}.`
            : `Generated ${result.images.length} images with ${result.model}.`,
        status: 'complete',
        provider: result.provider,
        model: result.model,
        requestId: `multimodal-image-assistant:${input.generationJobId}`,
      },
    );

    const assets: GeneratedImageAsset[] = [];
    const markAssistantFailed = async (errorCode: string, message: string) => {
      await conversations
        .updateMessage(input.ownerId, input.conversationId, assistantMessage.id, {
          status: 'failed',
          content: message,
          errorCode,
        })
        .catch(() => undefined);
    };
    try {
      for (let index = 0; index < result.images.length; index += 1) {
        const artifact = result.images[index];
        if (!artifact) continue;
        const asset = await createAsset({
          ownerId: input.ownerId,
          conversationId: input.conversationId,
          messageId: assistantMessage.id,
          bytes: imageBytes(artifact.data),
          mimeType: artifact.mimeType,
          origin: editingSourceId ? 'edited' : 'generated',
          provider: result.provider,
          model: result.model,
          prompt: text,
          aspectRatio: ratio,
          parentAttachmentId: editingSourceId,
          generationJobId: input.generationJobId,
          generationOutputIndex: index,
          metadata: {
            revisedPrompt: artifact.revisedPrompt,
            filteredReason: artifact.filteredReason,
            sourceAttachmentId: editingSourceId,
          },
        });
        assets.push({ asset, messageId: assistantMessage.id });
      }
    } catch (error) {
      await Promise.all(
        assets.map((entry) =>
          attachments.remove(input.ownerId, entry.asset.id).catch(() => undefined),
        ),
      );
      await markAssistantFailed(
        'image_persistence_failed',
        'The image was returned but could not be stored. No image is attached.',
      );
      throw error;
    }

    if (assets.length === 0) {
      await markAssistantFailed(
        'no_image_artifact',
        'The image provider returned no usable image. No image is attached.',
      );
      throw new ConflictError('The image provider returned no usable image artifact.');
    }
    publish(
      editingSourceId
        ? WATERFLOW_TOPICS.multimodalImageEdited
        : WATERFLOW_TOPICS.multimodalImageCompleted,
      {
        conversationId: input.conversationId,
        generationJobId: input.generationJobId,
        assetIds: assets.map((entry) => entry.asset.id),
        provider: result.provider,
        model: result.model,
      },
    );
    return { assets, provider: result.provider, model: result.model };
  }

  async function generateImage(input: ImageAssetRequest) {
    publish(WATERFLOW_TOPICS.multimodalImageRequested, {
      conversationId: input.conversationId,
      generationJobId: input.generationJobId,
      aspectRatio: input.aspectRatio,
      numberOfImages: input.numberOfImages,
    });
    return generatedAssets(input, null);
  }

  async function editImage(input: ImageEditAssetRequest) {
    publish(WATERFLOW_TOPICS.multimodalImageRequested, {
      conversationId: input.conversationId,
      generationJobId: input.generationJobId,
      aspectRatio: input.aspectRatio,
      numberOfImages: 1,
      editing: true,
    });
    return generatedAssets(input, input.sourceAttachmentId);
  }

  async function recordGeneratedAudio(input: {
    ownerId: string;
    conversationId: string;
    bytes: Uint8Array;
    mimeType: 'audio/wav';
    name: string;
    prompt: string;
    provider: string;
    model: string;
    generationJobId: string;
    metadata: Record<string, unknown>;
  }): Promise<MediaAssetSummary> {
    await requireConversation(input.ownerId, input.conversationId);
    if (input.bytes.length === 0) {
      throw new ValidationError('The speech provider returned empty audio.');
    }
    if (input.bytes.length > getServerEnv().A_E_ATTACHMENT_MAX_AUDIO_BYTES) {
      throw new ValidationError('The generated speech exceeds the configured audio size limit.');
    }
    const created = await attachments.create({
      ownerId: input.ownerId,
      conversationId: input.conversationId,
      name: input.name,
      mimeType: input.mimeType,
      bytes: input.bytes,
    });
    try {
      await attachments.markReady(input.ownerId, created.id);
      repository.createMetadata({
        attachmentId: created.id,
        ownerId: input.ownerId,
        origin: 'audio_output',
        provider: input.provider,
        model: input.model,
        prompt: input.prompt.slice(0, 2_000),
        aspectRatio: null,
        parentAttachmentId: null,
        rootAttachmentId: created.id,
        version: 1,
        generationJobId: input.generationJobId,
        generationOutputIndex: 0,
        metadata: input.metadata,
      });
      const asset = repository.getAsset(input.ownerId, created.id);
      if (!asset) throw new Error('The generated audio could not be read after persistence.');
      publish(WATERFLOW_TOPICS.multimodalAssetCreated, {
        assetId: asset.id,
        conversationId: asset.conversationId,
        origin: asset.origin,
        kind: asset.kind,
        provider: asset.provider,
        model: asset.model,
        version: asset.version,
      });
      return asset;
    } catch (error) {
      await attachments.remove(input.ownerId, created.id).catch(() => undefined);
      throw error;
    }
  }

  function listMedia(ownerId: string, input: MediaListOptions = {}): MediaListResult {
    return repository.list(ownerId, input);
  }

  async function renameMedia(
    ownerId: string,
    id: string,
    name: string,
  ): Promise<MediaAssetSummary> {
    if (!repository.getAsset(ownerId, id)) throw new NotFoundError('Media asset not found.');
    const updated = await attachments.rename(ownerId, id, name);
    if (!updated) throw new NotFoundError('Media asset not found.');
    const asset = repository.getAsset(ownerId, id);
    if (!asset) throw new NotFoundError('Media asset not found.');
    return asset;
  }

  async function removeMedia(ownerId: string, id: string): Promise<boolean> {
    const asset = repository.getAsset(ownerId, id);
    if (!asset) return false;
    const removed = await attachments.remove(ownerId, id);
    if (removed) {
      publish(WATERFLOW_TOPICS.multimodalAssetDeleted, {
        assetId: id,
        conversationId: asset.conversationId,
        origin: asset.origin,
      });
    }
    return removed;
  }

  function mediaCounts(ownerId: string = OWNER_ID): MultimodalStatus['media'] {
    const env = getServerEnv();
    return {
      ...repository.counts(ownerId),
      maxImageBytes: env.A_E_ATTACHMENT_MAX_IMAGE_BYTES,
      maxAudioBytes: env.A_E_ATTACHMENT_MAX_AUDIO_BYTES,
      maxVideoBytes: env.A_E_ATTACHMENT_MAX_VIDEO_BYTES,
      maxModelBytes: env.A_E_ATTACHMENT_MAX_MODEL_BYTES,
      maxPerMessage: env.A_E_ATTACHMENT_MAX_PER_MESSAGE,
      retentionDays: env.A_E_ATTACHMENT_AUDIO_RETENTION_DAYS,
    };
  }

  return {
    status,
    generateImage,
    editImage,
    recordGeneratedAudio,
    listMedia,
    getAsset: (ownerId: string, attachmentId: string) => repository.getAsset(ownerId, attachmentId),
    renameMedia,
    removeMedia,
    mediaCounts,
    now,
  };
}

export type MultimodalService = ReturnType<typeof createMultimodalService>;

let singleton: MultimodalService | null = null;

export function getMultimodalService(): MultimodalService {
  singleton ??= createMultimodalService();
  return singleton;
}

export function resetMultimodalServiceForTests(): void {
  singleton = null;
}
