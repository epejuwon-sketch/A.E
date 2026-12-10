import type {
  ConversationMessage,
  ConversationRepository,
  ConversationSummary,
} from '@/lib/modules/conversation';
import { getConversationRepository } from '@/lib/modules/conversation';
import { createEnvelope, WATERFLOW_TOPICS } from '@/lib/modules/waterflow/events';
import { waterflow, type WaterflowBus } from '@/lib/modules/waterflow/bus';
import { getServerEnv } from '@/lib/platform/env';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/platform/errors';
import { logger } from '@/lib/platform/logger';

import {
  buildDocumentContext,
  getDocumentRepository,
  type DocumentRepository,
} from '@/lib/modules/documents';
import {
  applyMemoryCommand,
  buildMemoryContext,
  createMemoryService,
  detectMemoryCandidates,
  getMemoryRepository,
  type MemoryRepository,
  type MemoryService,
} from '@/lib/modules/memory';

import { getAttachmentRepository, type AttachmentRepository } from '@/lib/modules/attachments';

import { buildConversationKnowledgeContext } from '@/lib/modules/conversation';
import {
  buildKnowledgeContextText,
  createKnowledgeIntelligenceService,
  type KnowledgeIntelligenceService,
} from '@/lib/modules/knowledge';
import { getResearchRepository } from '@/lib/modules/research';

import { buildConversationContext } from './context';
import { IntelligenceProviderError, isProviderError } from './errors';
import { acquireGenerationSlot } from './limits';
import { getDefaultProvider } from './registry';
import { buildSystemInstruction } from './system-instruction';
import type {
  GenerationUsage,
  IntelligenceProvider,
  ProviderContentPart,
  ProviderStatus,
} from './types';

const MAX_ASSISTANT_CHARS = 32_000;

export type ChatEvent =
  | {
      type: 'start';
      requestId: string;
      userMessage: ConversationMessage | null;
      assistantMessage: ConversationMessage;
      conversation: ConversationSummary;
      model: string;
      memory?: {
        count: number;
        conflictCount: number;
        failed: boolean;
        documents: number;
        conversations?: number;
        knowledge?: {
          records: number;
          conflicts: number;
          missing: number;
          semantic: boolean;
          failed: boolean;
        };
      };
    }
  | { type: 'delta'; text: string }
  | {
      type: 'done';
      requestId: string;
      assistantMessage: ConversationMessage;
      conversation: ConversationSummary;
      usage: GenerationUsage | null;
      finishReason: string;
      replayed?: boolean;
    }
  | {
      type: 'cancelled';
      requestId: string;
      assistantMessage: ConversationMessage;
      conversation: ConversationSummary;
    }
  | {
      type: 'error';
      requestId: string;
      code: string;
      message: string;
      retryable: boolean;
      assistantMessage: ConversationMessage | null;
      conversation: ConversationSummary | null;
    };

export interface StreamAssistantOptions {
  ownerId: string;
  conversationId: string;
  requestId: string;
  idempotencyKey: string;
  content?: string;
  retryOf?: string;
  signal?: AbortSignal;
  repository?: ConversationRepository;
  provider?: IntelligenceProvider;
  bus?: WaterflowBus;
  memoryRepository?: MemoryRepository | null;
  memoryService?: MemoryService | null;
  documentRepository?: DocumentRepository | null;
  knowledgeService?: KnowledgeIntelligenceService | null;
  attachmentRepository?: AttachmentRepository;
  attachmentIds?: string[];
}

function publish(
  bus: WaterflowBus,
  topic: (typeof WATERFLOW_TOPICS)[keyof typeof WATERFLOW_TOPICS],
  payload: Record<string, unknown>,
): void {
  void bus.publish(createEnvelope(topic, 'intelligence.chat', payload));
}

function requireUsable(status: ProviderStatus): void {
  if (!status.usable) {
    throw new ConflictError(
      status.state === 'configured_unverified'
        ? 'Verify the Gemini connection in Settings before sending a message.'
        : 'Gemini is not usable right now. Check Settings for the current status.',
    );
  }
}

export async function* streamAssistantReply(
  options: StreamAssistantOptions,
): AsyncGenerator<ChatEvent> {
  const repository = options.repository ?? getConversationRepository();
  const provider = options.provider ?? getDefaultProvider();
  const bus = options.bus ?? waterflow;
  const memoryRepository =
    options.memoryRepository === undefined ? getMemoryRepository() : options.memoryRepository;
  const memoryService =
    options.memoryService ??
    (memoryRepository ? createMemoryService({ repository: memoryRepository, bus }) : null);
  const documentRepository =
    options.documentRepository === undefined ? getDocumentRepository() : options.documentRepository;
  const knowledgeService =
    options.knowledgeService === null
      ? null
      : (options.knowledgeService ??
        (memoryRepository && documentRepository
          ? createKnowledgeIntelligenceService({
              memory: memoryRepository,
              documents: documentRepository,
              conversations: repository,
              research: getResearchRepository(),
              bus,
            })
          : null));
  const attachmentRepository = options.attachmentRepository ?? getAttachmentRepository();

  const initial = await repository.get(options.ownerId, options.conversationId);
  if (!initial) throw new NotFoundError('Conversation not found.');

  const existing = await repository.findMessageByRequestId(
    options.ownerId,
    options.conversationId,
    options.idempotencyKey,
  );
  if (existing) {
    yield {
      type: 'done',
      requestId: options.requestId,
      assistantMessage: existing,
      conversation: initial,
      usage: null,
      finishReason: existing.finishReason ?? 'completed',
      replayed: true,
    };
    return;
  }

  const status = await provider.status();
  requireUsable(status);

  const release = acquireGenerationSlot(options.ownerId);
  let userMessage: ConversationMessage | null = null;
  let promptContent = options.content?.trim() ?? '';
  let effectiveAttachmentIds = options.attachmentIds ?? [];
  let attachmentParts: ProviderContentPart[] = [];

  async function loadAttachmentParts(
    ids: string[],
    allowLinked = false,
  ): Promise<ProviderContentPart[]> {
    if (ids.length === 0) return [];
    if (ids.length > getServerEnv().A_E_ATTACHMENT_MAX_PER_MESSAGE) {
      throw new ValidationError('Too many attachments were supplied for one message.');
    }
    for (const attachmentId of ids) {
      const record = await attachmentRepository.get(options.ownerId, attachmentId);
      if (!record || record.conversationId !== options.conversationId) {
        throw new ValidationError('An attachment is not available for this conversation.');
      }
      if (record.messageId && !allowLinked) {
        throw new ValidationError('An attachment is already linked to another message.');
      }
    }
    const parts = await attachmentRepository.providerParts(options.ownerId, ids, {
      maxImageParts: getServerEnv().A_E_MULTIMODAL_MAX_IMAGE_PARTS,
    });
    return parts.map((entry) => entry.part);
  }

  try {
    if (options.retryOf) {
      const failed = initial.messages.find((message) => message.id === options.retryOf);
      if (!failed || failed.role !== 'assistant') {
        throw new NotFoundError('The failed reply could not be found.');
      }
      if (!['failed', 'cancelled', 'interrupted'].includes(failed.status)) {
        throw new ConflictError('Only a failed, stopped or interrupted reply can be retried.');
      }
      const previousUser = initial.messages
        .filter((message) => message.role === 'user' && message.sequence < failed.sequence)
        .at(-1);
      if (!previousUser) throw new ConflictError('The original message could not be found.');
      promptContent = previousUser.content;
      userMessage = previousUser;
      effectiveAttachmentIds = previousUser.attachments?.map((attachment) => attachment.id) ?? [];
      attachmentParts = await loadAttachmentParts(effectiveAttachmentIds, true);
    } else {
      if (promptContent.length === 0 && effectiveAttachmentIds.length === 0) {
        throw new ValidationError('A message or an attachment is required.');
      }
      if (promptContent.length === 0) {
        promptContent = 'Describe the attached content and answer any visible request in it.';
      }
      attachmentParts = await loadAttachmentParts(effectiveAttachmentIds);
      const appended = await repository.appendMessage(options.ownerId, options.conversationId, {
        role: 'user',
        content: promptContent,
        status: 'complete',
        requestId: options.requestId,
      });
      if (!appended) throw new NotFoundError('Conversation not found.');
      const linked = await attachmentRepository.link(
        options.ownerId,
        options.conversationId,
        appended.message.id,
        effectiveAttachmentIds,
      );
      userMessage = { ...appended.message, attachments: linked };
      publish(bus, WATERFLOW_TOPICS.conversationMessageCreated, {
        conversationId: options.conversationId,
        messageId: appended.message.id,
        role: 'user',
        requestId: options.requestId,
      });
    }
  } catch (caught) {
    release();
    throw caught;
  }

  let memoryContext = '';
  let documentContext = '';
  let conversationContext = '';
  let knowledgeContext = '';
  const memoryInfo: {
    count: number;
    conflictCount: number;
    failed: boolean;
    documents: number;
    conversations: number;
    knowledge?: {
      records: number;
      conflicts: number;
      missing: number;
      semantic: boolean;
      failed: boolean;
    };
  } = { count: 0, conflictCount: 0, failed: false, documents: 0, conversations: 0 };

  if (!options.retryOf && userMessage && memoryRepository) {
    try {
      const command = await applyMemoryCommand(options.ownerId, promptContent, memoryRepository, {
        conversationId: options.conversationId,
        messageId: userMessage.id,
      });
      if (command.createdIds.length > 0) {
        publish(bus, WATERFLOW_TOPICS.memoryCreated, {
          count: command.createdIds.length,
          ids: command.createdIds,
          source: 'explicit_command',
        });
      }
      if (command.updatedIds.length > 0) {
        publish(bus, WATERFLOW_TOPICS.memoryUpdated, {
          count: command.updatedIds.length,
          ids: command.updatedIds,
          source: 'explicit_command',
        });
      }
      if (command.removedIds.length > 0) {
        publish(bus, WATERFLOW_TOPICS.memoryDeleted, {
          count: command.removedIds.length,
          ids: command.removedIds,
          source: 'explicit_command',
        });
      }
      const pending = detectMemoryCandidates(promptContent).filter(
        (candidate) => candidate.approvalState === 'pending',
      );
      if (pending.length > 0) {
        publish(bus, WATERFLOW_TOPICS.memoryCandidateDetected, {
          count: pending.length,
          categories: pending.map((candidate) => candidate.category),
        });
        let proposed = 0;
        for (const candidate of pending) {
          const result = await memoryRepository.create(options.ownerId, {
            category: candidate.category,
            categoryDetail: candidate.categoryDetail,
            title: candidate.title,
            content: candidate.content,
            attributes: candidate.attributes,
            sourceType: 'conversation',
            sourceConversationId: options.conversationId,
            sourceMessageId: userMessage.id,
            provenance: 'Suggested from conversation; awaiting owner approval',
            confidence: candidate.confidence,
            verificationState: 'inferred',
            approvalState: 'pending',
            retention: 'durable',
          });
          if (!result.deduplicated) proposed += 1;
        }
        if (proposed > 0) {
          publish(bus, WATERFLOW_TOPICS.memoryApprovalRequested, { count: proposed });
        }
      }
    } catch (error) {
      logger.warn('memory.command_failed', { requestId: options.requestId, error });
    }
  }

  try {
    if (memoryService) {
      const retrieved = await memoryService.retrieve(options.ownerId, promptContent, {
        limit: getServerEnv().MEMORY_RETRIEVAL_LIMIT,
        maxChars: getServerEnv().MEMORY_CONTEXT_CHARS,
      });
      memoryContext = buildMemoryContext(retrieved);
      memoryInfo.count = retrieved.records.length;
      memoryInfo.conflictCount = retrieved.conflicts.length;
    }
  } catch (error) {
    memoryInfo.failed = true;
    logger.warn('memory.retrieval_failed', { requestId: options.requestId, error });
  }

  try {
    if (documentRepository) {
      const hits = await documentRepository.search(options.ownerId, promptContent, 3);
      documentContext = buildDocumentContext(hits);
      memoryInfo.documents = hits.length;
    }
  } catch (error) {
    logger.warn('documents.retrieval_failed', { requestId: options.requestId, error });
  }

  try {
    const hits = (await repository.searchMessages(options.ownerId, promptContent, 4)).filter(
      (hit) => hit.conversationId !== options.conversationId,
    );
    conversationContext = buildConversationKnowledgeContext(hits.slice(0, 3));
    memoryInfo.conversations = hits.slice(0, 3).length;
  } catch (error) {
    logger.warn('conversations.retrieval_failed', { requestId: options.requestId, error });
  }

  if (knowledgeService) {
    try {
      const bundle = await knowledgeService.context(options.ownerId, promptContent, {
        maxRecords: getServerEnv().A_E_KNOWLEDGE_CONTEXT_RECORDS,
        maxChars: getServerEnv().A_E_KNOWLEDGE_CONTEXT_CHARS,
        maxPerCategory: getServerEnv().A_E_KNOWLEDGE_CONTEXT_PER_CATEGORY,
        conversationId: options.conversationId,
      });
      knowledgeContext = buildKnowledgeContextText(bundle);
      memoryInfo.knowledge = {
        records: bundle.items.length,
        conflicts: bundle.conflicts.length,
        missing: bundle.missing.length,
        semantic: bundle.semantic.operational,
        failed: false,
      };
    } catch (error) {
      memoryInfo.knowledge = {
        records: 0,
        conflicts: 0,
        missing: 0,
        semantic: false,
        failed: true,
      };
      logger.warn('knowledge.context_failed', { requestId: options.requestId, error });
    }
  }

  let assistant: ConversationMessage | null = null;
  let partial = '';
  let usage: GenerationUsage | null = null;

  try {
    const placeholder = await repository.appendMessage(options.ownerId, options.conversationId, {
      role: 'assistant',
      content: '',
      status: 'pending',
      provider: 'gemini',
      model: status.model,
      requestId: options.idempotencyKey,
    });
    if (!placeholder) throw new NotFoundError('Conversation not found.');
    assistant = placeholder.message;

    const current = await repository.get(options.ownerId, options.conversationId);
    if (!current) throw new NotFoundError('Conversation not found.');
    const context = buildConversationContext(current.messages, {
      maxMessages: getServerEnv().GEMINI_CONTEXT_MESSAGES,
      maxChars: getServerEnv().GEMINI_MAX_INPUT_CHARS,
    });
    if (context.length === 0) throw new ValidationError('There is no context to send.');

    let imagePartCount = attachmentParts.filter((part) => part.type === 'image').length;
    let historicalImageCount = 0;
    if (attachmentParts.length > 0) {
      const target =
        (userMessage
          ? context.find((message) => message.sourceMessageId === userMessage?.id)
          : undefined) ?? [...context].reverse().find((message) => message.role === 'user');
      if (target) target.parts = attachmentParts;
    }

    const maxImageParts = getServerEnv().A_E_MULTIMODAL_MAX_IMAGE_PARTS;
    if (imagePartCount < maxImageParts) {
      for (let index = context.length - 1; index >= 0; index -= 1) {
        if (imagePartCount >= maxImageParts) break;
        const providerMessage = context[index];
        if (!providerMessage || providerMessage.role !== 'user') continue;
        if (userMessage && providerMessage.sourceMessageId === userMessage.id) continue;
        const source = current.messages.find(
          (message) => message.id === providerMessage.sourceMessageId,
        );
        const images = (source?.attachments ?? []).filter((entry) => entry.kind === 'image');
        if (images.length === 0) continue;
        const remaining = maxImageParts - imagePartCount;
        const selected = images.slice(-remaining);
        const loaded = await attachmentRepository.providerParts(
          options.ownerId,
          selected.map((entry) => entry.id),
          { maxImageParts: remaining },
        );
        const parts = loaded.map((entry) => entry.part).filter((part) => part.type === 'image');
        if (parts.length === 0) continue;
        providerMessage.parts = [...(providerMessage.parts ?? []), ...parts];
        imagePartCount += parts.length;
        historicalImageCount += parts.length;
      }
    }

    if (attachmentParts.length > 0 || historicalImageCount > 0) {
      publish(bus, WATERFLOW_TOPICS.multimodalContextPrepared, {
        conversationId: options.conversationId,
        requestId: options.requestId,
        attachmentCount: effectiveAttachmentIds.length,
        partCount: attachmentParts.length + historicalImageCount,
        historicalImageCount,
      });
    }

    publish(bus, WATERFLOW_TOPICS.intelligenceRequested, {
      conversationId: options.conversationId,
      requestId: options.requestId,
      messageId: assistant.id,
      model: status.model,
      contextMessages: context.length,
    });
    publish(bus, WATERFLOW_TOPICS.intelligenceStarted, {
      conversationId: options.conversationId,
      requestId: options.requestId,
      messageId: assistant.id,
      model: status.model,
    });

    yield {
      type: 'start',
      requestId: options.requestId,
      userMessage,
      assistantMessage: assistant,
      conversation: placeholder.conversation,
      model: status.model,
      memory: memoryInfo,
    };

    let finishReason = 'completed';
    for await (const event of provider.stream({
      messages: context,
      systemInstruction: buildSystemInstruction({
        memoryContext,
        documentContext,
        conversationContext,
        knowledgeContext,
      }),
      signal: options.signal,
      maxOutputTokens: getServerEnv().GEMINI_MAX_OUTPUT_TOKENS,
    })) {
      if (event.type === 'text') {
        partial += event.text;
        if (partial.length > MAX_ASSISTANT_CHARS) {
          throw new IntelligenceProviderError('invalid_response', {
            message: 'Gemini output exceeded the configured message limit.',
          });
        }
        publish(bus, WATERFLOW_TOPICS.intelligenceChunkReceived, {
          conversationId: options.conversationId,
          requestId: options.requestId,
          messageId: assistant.id,
          chars: event.text.length,
        });
        yield { type: 'delta', text: event.text };
      } else if (event.type === 'usage') {
        usage = event.usage;
      } else if (event.type === 'done') {
        finishReason = event.finishReason;
        usage = event.usage ?? usage;
      }
    }

    if (partial.trim().length === 0) {
      throw new IntelligenceProviderError('invalid_response', {
        message: 'Gemini returned an empty response.',
      });
    }

    if (finishReason === 'cancelled') {
      const updated = await repository.updateMessage(
        options.ownerId,
        options.conversationId,
        assistant.id,
        {
          content: partial,
          status: 'cancelled',
          inputTokens: usage?.inputTokens ?? null,
          outputTokens: usage?.outputTokens ?? null,
          finishReason,
          errorCode: 'cancelled',
        },
      );
      if (!updated) throw new NotFoundError('Conversation not found.');
      assistant = updated.message;
      publish(bus, WATERFLOW_TOPICS.intelligenceCancelled, {
        conversationId: options.conversationId,
        requestId: options.requestId,
        messageId: assistant.id,
      });
      yield {
        type: 'cancelled',
        requestId: options.requestId,
        assistantMessage: assistant,
        conversation: updated.conversation,
      };
      return;
    }

    const terminalStatus =
      finishReason === 'failed'
        ? 'failed'
        : finishReason === 'incomplete' || finishReason === 'budget_exceeded'
          ? 'interrupted'
          : 'complete';

    const updated = await repository.updateMessage(
      options.ownerId,
      options.conversationId,
      assistant.id,
      {
        content: partial,
        status: terminalStatus,
        inputTokens: usage?.inputTokens ?? null,
        outputTokens: usage?.outputTokens ?? null,
        finishReason,
        errorCode: terminalStatus === 'complete' ? null : finishReason,
      },
    );
    if (!updated) throw new NotFoundError('Conversation not found.');
    assistant = updated.message;

    if (terminalStatus !== 'complete') {
      publish(bus, WATERFLOW_TOPICS.intelligenceFailed, {
        conversationId: options.conversationId,
        requestId: options.requestId,
        messageId: assistant.id,
        code: finishReason,
        retryable: true,
      });
      yield {
        type: 'error',
        requestId: options.requestId,
        code: finishReason,
        message:
          terminalStatus === 'interrupted'
            ? 'The reply was interrupted before completion.'
            : 'Gemini could not complete the reply.',
        retryable: true,
        assistantMessage: assistant,
        conversation: updated.conversation,
      };
      return;
    }

    publish(bus, WATERFLOW_TOPICS.intelligenceCompleted, {
      conversationId: options.conversationId,
      requestId: options.requestId,
      messageId: assistant.id,
      finishReason,
      inputTokens: usage?.inputTokens ?? null,
      outputTokens: usage?.outputTokens ?? null,
    });
    publish(bus, WATERFLOW_TOPICS.conversationMessageCreated, {
      conversationId: options.conversationId,
      messageId: assistant.id,
      role: 'assistant',
      requestId: options.requestId,
    });

    yield {
      type: 'done',
      requestId: options.requestId,
      assistantMessage: assistant,
      conversation: updated.conversation,
      usage,
      finishReason,
    };
  } catch (caught) {
    const error = isProviderError(caught)
      ? caught
      : new IntelligenceProviderError('unavailable', { cause: caught });
    const cancelled = error.code === 'cancelled' || options.signal?.aborted === true;

    if (assistant) {
      const updated = await repository.updateMessage(
        options.ownerId,
        options.conversationId,
        assistant.id,
        {
          content: partial,
          status: cancelled ? 'cancelled' : 'failed',
          inputTokens: usage?.inputTokens ?? null,
          outputTokens: usage?.outputTokens ?? null,
          finishReason: cancelled ? 'cancelled' : error.code,
          errorCode: error.code,
        },
      );
      assistant = updated?.message ?? assistant;
      if (updated) {
        if (cancelled) {
          publish(bus, WATERFLOW_TOPICS.multimodalProcessingCancelled, {
            conversationId: options.conversationId,
            requestId: options.requestId,
            attachmentCount: effectiveAttachmentIds.length,
          });
          publish(bus, WATERFLOW_TOPICS.intelligenceCancelled, {
            conversationId: options.conversationId,
            requestId: options.requestId,
            messageId: assistant.id,
          });
        } else {
          publish(bus, WATERFLOW_TOPICS.intelligenceFailed, {
            conversationId: options.conversationId,
            requestId: options.requestId,
            messageId: assistant.id,
            code: error.code,
            retryable: error.retryable,
          });
        }
        yield cancelled
          ? {
              type: 'cancelled',
              requestId: options.requestId,
              assistantMessage: assistant,
              conversation: updated.conversation,
            }
          : {
              type: 'error',
              requestId: options.requestId,
              code: error.code,
              message: error.publicMessage,
              retryable: error.retryable,
              assistantMessage: assistant,
              conversation: updated.conversation,
            };
        return;
      }
    }

    logger.warn('intelligence.generation_failed', {
      conversationId: options.conversationId,
      requestId: options.requestId,
      code: error.code,
    });
    yield {
      type: 'error',
      requestId: options.requestId,
      code: error.code,
      message: error.publicMessage,
      retryable: error.retryable,
      assistantMessage: null,
      conversation: null,
    };
  } finally {
    release();
  }
}
