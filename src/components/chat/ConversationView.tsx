'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { providerLabel } from '@/components/ui/provider';
import {
  BookmarkIcon,
  CheckIcon,
  ChevronLeftIcon,
  CloseIcon,
  PencilIcon,
  TrashIcon,
} from '@/components/ui/icons';
import { ApiError, api } from '@/lib/client/api';
import { streamMessage } from '@/lib/client/chat-stream';
import { useSpeechPlayback, useVoicePreferences } from '@/lib/client/useSpeechPlayback';
import { takePendingMessage } from '@/lib/client/pending-message';
import type { AttachmentSummary } from '@/lib/modules/attachments';
import type {
  ConversationDetail,
  ConversationMessage,
  ConversationSummary,
} from '@/lib/modules/conversation';
import type { ProviderStatus } from '@/lib/modules/intelligence';
import type { PlanDetail, PlanningResult } from '@/lib/modules/planning';

import { BrowserWorkflowPanel } from './BrowserWorkflowPanel';
import { ImageGenerationPanel } from './ImageGenerationPanel';
import { Composer } from './Composer';
import { MarkdownMessage } from './MarkdownMessage';
import { PlanPanel } from './PlanPanel';
import { ResearchPanel } from './ResearchPanel';

function formatTime(value: string): string {
  return new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(
    new Date(value),
  );
}

function summaryFrom(detail: ConversationDetail): ConversationSummary {
  return {
    id: detail.id,
    title: detail.title,
    createdAt: detail.createdAt,
    updatedAt: detail.updatedAt,
    lastMessageAt: detail.lastMessageAt,
    saved: detail.saved,
    messageCount: detail.messageCount,
    preview: detail.preview,
  };
}

function stateLabel(message: ConversationMessage): string | null {
  if (message.status === 'complete') return null;
  if (message.status === 'pending') return message.role === 'assistant' ? 'replying' : 'sending';
  if (message.status === 'cancelled') return 'stopped';
  if (message.status === 'interrupted') return 'interrupted';
  return 'failed';
}

function MessageAttachments({ attachments }: { attachments: AttachmentSummary[] }) {
  if (attachments.length === 0) return null;
  return (
    <ul className="ae-message__attachments" aria-label="Message attachments">
      {attachments.map((attachment) => (
        <li className="ae-message__attachment" key={attachment.id}>
          {attachment.kind === 'image' ? (
            <a href={attachment.url} target="_blank" rel="noopener noreferrer">
              <img src={attachment.url} alt={attachment.name} loading="lazy" />
            </a>
          ) : attachment.kind === 'audio' ? (
            <audio controls preload="metadata" src={attachment.url} aria-label={attachment.name}>
              <track kind="captions" />
            </audio>
          ) : (
            <a
              className="ae-message__document"
              href={attachment.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span aria-hidden="true">DOC</span>
              <span>{attachment.name}</span>
            </a>
          )}
          <span className="ae-message__attachment-name">{attachment.name}</span>
        </li>
      ))}
    </ul>
  );
}

function canRetry(message: ConversationMessage): boolean {
  return (
    message.role === 'assistant' && ['failed', 'cancelled', 'interrupted'].includes(message.status)
  );
}

export function ConversationView({
  conversation,
  provider,
  initialPlan = null,
}: {
  conversation: ConversationDetail;
  provider: ProviderStatus;
  initialPlan?: PlanDetail | null;
}) {
  const router = useRouter();
  const [messages, setMessages] = useState<ConversationMessage[]>(conversation.messages);
  const [summary, setSummary] = useState<ConversationSummary>(summaryFrom(conversation));
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState(conversation.title);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [planRefresh, setPlanRefresh] = useState(0);
  const [planNotice, setPlanNotice] = useState<string | null>(null);
  const { preferences: voicePreferences } = useVoicePreferences();
  const voice = useSpeechPlayback(voicePreferences);
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  const streamingRef = useRef(false);
  const autoSent = useRef(false);
  const lastSpokenRef = useRef<string | null>(
    [...conversation.messages].reverse().find((message) => message.role === 'assistant')?.id ??
      null,
  );

  useEffect(() => {
    if (stickToBottom.current) bottomRef.current?.scrollIntoView?.({ block: 'end' });
  }, [messages]);

  useEffect(() => {
    if (!voicePreferences.autoPlay || streaming || !voice.supported) return;
    const latest = [...messages]
      .reverse()
      .find(
        (message) =>
          message.role === 'assistant' &&
          message.status === 'complete' &&
          message.content.trim().length > 0,
      );
    if (!latest || lastSpokenRef.current === latest.id) return;
    lastSpokenRef.current = latest.id;
    voice.speak(latest.content, latest.id);
  }, [messages, streaming, voice, voicePreferences.autoPlay]);

  async function refreshFromServer(): Promise<void> {
    try {
      const result = await api.get<{ messages: ConversationMessage[] }>(
        `/api/conversations/${summary.id}/messages`,
      );
      setMessages(result.messages);
    } catch {
      // A refresh failure leaves the local transcript intact; the next load reconciles.
    }
  }

  async function sendMessage(
    content: string,
    retryOf?: string,
    attachments?: AttachmentSummary[],
  ): Promise<void> {
    if (streamingRef.current || !provider.usable) return;
    voice.stop();

    const controller = new AbortController();
    abortRef.current = controller;
    streamingRef.current = true;
    setStreaming(true);
    setError(null);

    const requestId = crypto.randomUUID();
    const localAssistantId = `local-assistant-${requestId}`;
    const localUserId = `local-user-${requestId}`;
    const baseSequence = (messages.at(-1)?.sequence ?? summary.messageCount) + 1;
    let assistantKey = localAssistantId;
    let settled = false;

    const optimisticAssistant: ConversationMessage = {
      id: localAssistantId,
      conversationId: summary.id,
      role: 'assistant',
      content: '',
      status: 'pending',
      provider: 'gemini',
      model: provider.model,
      requestId,
      sequence: baseSequence + (retryOf ? 1 : 2),
      createdAt: new Date().toISOString(),
    };

    if (retryOf) {
      setMessages((current) => [...current, optimisticAssistant]);
    } else {
      const optimisticUser: ConversationMessage = {
        id: localUserId,
        conversationId: summary.id,
        role: 'user',
        content,
        status: 'complete',
        provider: null,
        model: null,
        requestId,
        sequence: baseSequence,
        createdAt: new Date().toISOString(),
        attachments,
      };
      setMessages((current) => [...current, optimisticUser, optimisticAssistant]);
    }

    try {
      await streamMessage({
        conversationId: summary.id,
        content: retryOf ? undefined : content,
        attachmentIds: attachments?.map((attachment) => attachment.id),
        retryOf,
        clientRequestId: requestId,
        signal: controller.signal,
        onEvent: (event) => {
          if (event.type === 'start') {
            assistantKey = event.assistantMessage.id;
            setMessages((current) =>
              current.map((message) => {
                if (message.id === localUserId && event.userMessage) return event.userMessage;
                if (message.id === localAssistantId) return event.assistantMessage;
                return message;
              }),
            );
            setSummary(event.conversation);
          } else if (event.type === 'delta') {
            setMessages((current) =>
              current.map((message) =>
                message.id === assistantKey
                  ? { ...message, content: message.content + event.text }
                  : message,
              ),
            );
          } else if (event.type === 'done') {
            settled = true;
            setMessages((current) =>
              current.map((message) =>
                message.id === assistantKey ? event.assistantMessage : message,
              ),
            );
            setSummary(event.conversation);
            setStreaming(false);
          } else if (event.type === 'cancelled') {
            settled = true;
            setMessages((current) =>
              current.map((message) =>
                message.id === assistantKey ? event.assistantMessage : message,
              ),
            );
            setSummary(event.conversation);
            setError('Reply stopped. The partial response is saved.');
            setStreaming(false);
          } else {
            settled = true;
            if (event.assistantMessage) {
              setMessages((current) =>
                current.map((message) =>
                  message.id === assistantKey ? event.assistantMessage! : message,
                ),
              );
            }
            if (event.conversation) setSummary(event.conversation);
            setError(event.message);
            setStreaming(false);
          }
        },
      });
    } catch (caught) {
      if (controller.signal.aborted) {
        setError('Reply stopped. The partial response is saved.');
      } else {
        setError(caught instanceof ApiError ? caught.message : 'The reply stream was interrupted.');
      }
    } finally {
      streamingRef.current = false;
      if (abortRef.current === controller) abortRef.current = null;
      setStreaming(false);
      if (!settled) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        await refreshFromServer();
      }
    }
  }

  useEffect(() => {
    if (autoSent.current) return;
    autoSent.current = true;
    const pending = takePendingMessage(summary.id);
    if (pending) queueMicrotask(() => void sendMessage(pending));
    // The pending message is consumed exactly once for this conversation mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function planRequest(content: string): Promise<boolean> {
    setError(null);
    const result = await api.post<PlanningResult>('/api/plans', {
      request: content,
      conversationId: summary.id,
      idempotencyKey: crypto.randomUUID(),
    });
    if (!result.requiresPlan) {
      setPlanNotice(result.understanding.rationale);
      return false;
    }
    if (result.clarification) {
      setPlanNotice(result.clarification);
      return false;
    }
    if (result.planningBlocked) {
      setPlanNotice(result.planningBlocked.detail);
      return false;
    }
    if (!result.plan) {
      setPlanNotice('The planner did not return a plan. Nothing was created.');
      return false;
    }
    setPlanNotice(null);
    setPlanRefresh((current) => current + 1);
    return true;
  }

  async function toggleSaved() {
    if (busy || streaming) return;
    const next = !summary.saved;
    setBusy(true);
    setError(null);
    setSummary((current) => ({ ...current, saved: next }));

    try {
      const result = await api.patch<{ conversation: ConversationSummary }>(
        `/api/conversations/${summary.id}`,
        { saved: next },
      );
      setSummary(result.conversation);
    } catch (caught) {
      setSummary((current) => ({ ...current, saved: !next }));
      setError(caught instanceof ApiError ? caught.message : 'The change could not be saved.');
    } finally {
      setBusy(false);
    }
  }

  async function saveTitle() {
    const next = titleDraft.trim();
    if (next.length === 0 || next === summary.title) {
      setEditing(false);
      setTitleDraft(summary.title);
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const result = await api.patch<{ conversation: ConversationSummary }>(
        `/api/conversations/${summary.id}`,
        { title: next },
      );
      setSummary(result.conversation);
      setEditing(false);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The title could not be saved.');
    } finally {
      setBusy(false);
    }
  }

  async function deleteConversation() {
    setBusy(true);
    setError(null);
    try {
      await api.delete(`/api/conversations/${summary.id}`);
      router.push('/history');
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The conversation was not deleted.');
      setBusy(false);
    }
  }

  async function copyReply(message: ConversationMessage): Promise<void> {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopiedId(message.id);
      window.setTimeout(
        () => setCopiedId((current) => (current === message.id ? null : current)),
        1800,
      );
    } catch {
      setError('The reply could not be copied.');
    }
  }

  function retryFailed(message: ConversationMessage): void {
    const index = messages.findIndex((entry) => entry.id === message.id);
    const previousUser = [...messages.slice(0, index)]
      .reverse()
      .find((entry) => entry.role === 'user' && entry.status === 'complete');
    if (previousUser) void sendMessage(previousUser.content, message.id);
  }

  const controlsDisabled = busy || streaming;
  const lastUserMessage = [...messages]
    .reverse()
    .find((message) => message.role === 'user' && message.content.trim().length > 0);

  const composerStatus = !provider.usable
    ? provider.state === 'unconfigured'
      ? 'Gemini is not configured. Add the server key in Settings.'
      : 'Verify Gemini in Settings to send messages.'
    : streaming
      ? 'Gemini is replying…'
      : 'Replies stream from Gemini. Your conversation stays private.';

  return (
    <section className="ae-chat" aria-label="Conversation">
      <header className="ae-chat__header ae-chat__header--conversation">
        <Link href="/history" className="ae-icon-button" aria-label="Back to history">
          <ChevronLeftIcon />
        </Link>

        <div className="ae-chat__heading">
          {editing ? (
            <form
              className="ae-inline"
              onSubmit={(event) => {
                event.preventDefault();
                void saveTitle();
              }}
            >
              <label className="ae-visually-hidden" htmlFor="ae-conversation-title">
                Conversation title
              </label>
              <input
                id="ae-conversation-title"
                className="ae-input ae-input--compact"
                value={titleDraft}
                onChange={(event) => setTitleDraft(event.target.value)}
                maxLength={120}
              />
              <button
                type="submit"
                className="ae-icon-button"
                aria-label="Save title"
                disabled={controlsDisabled}
              >
                <CheckIcon />
              </button>
              <button
                type="button"
                className="ae-icon-button"
                aria-label="Cancel rename"
                onClick={() => {
                  setEditing(false);
                  setTitleDraft(summary.title);
                }}
                disabled={controlsDisabled}
              >
                <CloseIcon />
              </button>
            </form>
          ) : (
            <>
              <h1 className="ae-chat__title" title={summary.title}>
                {summary.title}
              </h1>
              <span className="ae-chat__subtitle">
                {summary.messageCount} {summary.messageCount === 1 ? 'message' : 'messages'}
                {summary.saved ? ' · saved' : ''}
              </span>
            </>
          )}
        </div>

        <div className="ae-chat__actions">
          <button
            type="button"
            className="ae-icon-button"
            aria-label={summary.saved ? 'Unsave conversation' : 'Save conversation'}
            aria-pressed={summary.saved}
            onClick={() => void toggleSaved()}
            disabled={controlsDisabled}
          >
            <BookmarkIcon />
          </button>
          <button
            type="button"
            className="ae-icon-button"
            aria-label="Rename conversation"
            onClick={() => {
              setTitleDraft(summary.title);
              setEditing(true);
            }}
            disabled={controlsDisabled}
          >
            <PencilIcon />
          </button>
          <button
            type="button"
            className="ae-icon-button ae-icon-button--danger"
            aria-label="Delete conversation"
            onClick={() => setConfirmDelete(true)}
            disabled={controlsDisabled}
          >
            <TrashIcon />
          </button>
        </div>
      </header>

      <div
        className="ae-chat__scroll"
        ref={scrollRef}
        onScroll={() => {
          const element = scrollRef.current;
          if (!element) return;
          stickToBottom.current =
            element.scrollHeight - element.scrollTop - element.clientHeight < 96;
        }}
      >
        <div className="ae-chat__scroll-inner">
          {confirmDelete ? (
            <div className="ae-confirm" role="alertdialog" aria-label="Delete conversation">
              <p className="ae-confirm__text">
                Delete “{summary.title}”? Messages are removed from storage and the conversation
                cannot be restored.
              </p>
              <div className="ae-inline">
                <button
                  type="button"
                  className="ae-button ae-button--sm ae-button--danger"
                  onClick={() => void deleteConversation()}
                  disabled={busy}
                >
                  {busy ? 'Deleting…' : 'Delete'}
                </button>
                <button
                  type="button"
                  className="ae-button ae-button--sm ae-button--quiet"
                  onClick={() => setConfirmDelete(false)}
                  disabled={busy}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}

          {error ? (
            <p className="ae-form-error" role="alert">
              {error}
            </p>
          ) : null}

          {messages.length === 0 ? (
            <div className="ae-empty">
              <h2 className="ae-empty__title" style={{ fontSize: 'var(--ae-text-title)' }}>
                Nothing here yet
              </h2>
              <p className="ae-empty__body">
                {provider.usable
                  ? 'Write the first message. A E replies with Gemini and the conversation is stored durably.'
                  : 'Conversations are private. Verify Gemini in Settings to enable live replies.'}
              </p>
            </div>
          ) : (
            <ol className="ae-messages" aria-label="Messages">
              {messages.map((message) => {
                const label = stateLabel(message);
                const isAssistant = message.role === 'assistant';
                return (
                  <li
                    key={message.id}
                    className={`ae-message ae-message--${message.role}`}
                    data-status={message.status}
                  >
                    <div className="ae-message__bubble">
                      {message.attachments?.length ? (
                        <MessageAttachments attachments={message.attachments} />
                      ) : null}
                      {isAssistant ? (
                        message.content ? (
                          <MarkdownMessage content={message.content} />
                        ) : message.status === 'pending' ? (
                          <span className="ae-typing" aria-label="A E is replying">
                            <span />
                            <span />
                            <span />
                          </span>
                        ) : (
                          <p className="ae-message__body">No reply was produced.</p>
                        )
                      ) : (
                        <p className="ae-message__body">{message.content}</p>
                      )}
                      <span className="ae-message__meta ae-numeric">
                        {isAssistant ? 'A E' : 'You'} · {formatTime(message.createdAt)}
                        {label ? ` · ${label}` : ''}
                      </span>
                      {isAssistant && message.content ? (
                        <div className="ae-message__actions">
                          <button
                            type="button"
                            className="ae-message__action"
                            onClick={() => void copyReply(message)}
                            aria-label="Copy reply"
                          >
                            {copiedId === message.id ? 'Copied' : 'Copy'}
                          </button>
                          <button
                            type="button"
                            className="ae-message__action"
                            onClick={() => {
                              if (voice.activeId === message.id) {
                                if (voice.state === 'speaking') voice.pause();
                                else if (voice.state === 'paused') voice.resume();
                                else voice.speak(message.content, message.id);
                              } else {
                                voice.speak(message.content, message.id);
                              }
                            }}
                            aria-label={
                              voice.activeId === message.id && voice.state === 'speaking'
                                ? 'Pause speech'
                                : voice.activeId === message.id && voice.state === 'paused'
                                  ? 'Resume speech'
                                  : 'Read reply aloud'
                            }
                          >
                            {voice.activeId === message.id && voice.state === 'speaking'
                              ? 'Pause'
                              : voice.activeId === message.id && voice.state === 'paused'
                                ? 'Resume'
                                : 'Listen'}
                          </button>
                          {voice.activeId === message.id ? (
                            <button
                              type="button"
                              className="ae-message__action"
                              onClick={voice.stop}
                              aria-label="Stop speech"
                            >
                              Stop
                            </button>
                          ) : null}
                          {canRetry(message) && !streaming ? (
                            <button
                              type="button"
                              className="ae-message__action"
                              onClick={() => retryFailed(message)}
                            >
                              Retry
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                      {isAssistant && !message.content && canRetry(message) && !streaming ? (
                        <button
                          type="button"
                          className="ae-message__action"
                          onClick={() => retryFailed(message)}
                        >
                          Retry
                        </button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}

          <PlanPanel
            conversationId={summary.id}
            initialPlan={initialPlan}
            refreshKey={planRefresh}
            notice={planNotice}
          />

          <ResearchPanel
            conversationId={summary.id}
            defaultObjective={lastUserMessage?.content ?? summary.title}
          />

          <ImageGenerationPanel
            conversationId={summary.id}
            onComplete={() => void refreshFromServer()}
          />

          <BrowserWorkflowPanel conversationId={summary.id} />

          {voice.error ? (
            <p className="ae-notice" role="status" aria-live="polite">
              {voice.error}
            </p>
          ) : null}

          {provider.state !== 'connected' ? (
            <p className="ae-notice" role="note">
              Gemini is {providerLabel(provider.state).toLowerCase()}. Assistant replies require a
              verified connection. <Link href="/settings#settings-intelligence">Open Settings</Link>
              .
            </p>
          ) : null}

          <div ref={bottomRef} />
        </div>
      </div>

      <div className="ae-chat__composer">
        <div className="ae-chat__composer-inner">
          <Composer
            conversationId={summary.id}
            onSubmit={(content, attachments) => sendMessage(content, undefined, attachments)}
            onPlan={(content) => planRequest(content)}
            onStop={() => abortRef.current?.abort()}
            streaming={streaming}
            status={composerStatus}
            focusOnMount
            disabled={!provider.usable}
          />
        </div>
      </div>
    </section>
  );
}
