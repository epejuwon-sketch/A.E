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
import type {
  ConversationDetail,
  ConversationMessage,
  ConversationSummary,
} from '@/lib/modules/conversation';
import type { ProviderStatus } from '@/lib/modules/intelligence';

import { Composer } from './Composer';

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

export function ConversationView({
  conversation,
  provider,
}: {
  conversation: ConversationDetail;
  provider: ProviderStatus;
}) {
  const router = useRouter();
  const [messages, setMessages] = useState<ConversationMessage[]>(conversation.messages);
  const [summary, setSummary] = useState<ConversationSummary>(summaryFrom(conversation));
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState(conversation.title);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ block: 'end' });
  }, [messages.length]);

  async function sendMessage(content: string) {
    const optimistic: ConversationMessage = {
      id: `local-${Date.now()}`,
      conversationId: summary.id,
      role: 'user',
      content,
      status: 'pending',
      provider: null,
      model: null,
      requestId: null,
      sequence: (messages.at(-1)?.sequence ?? 0) + 1,
      createdAt: new Date().toISOString(),
    };

    setError(null);
    setMessages((current) => [...current, optimistic]);

    try {
      const result = await api.post<{
        message: ConversationMessage;
        conversation: ConversationSummary;
      }>(`/api/conversations/${summary.id}/messages`, { content });

      setMessages((current) =>
        current.map((message) => (message.id === optimistic.id ? result.message : message)),
      );
      setSummary(result.conversation);
    } catch (caught) {
      setMessages((current) => current.filter((message) => message.id !== optimistic.id));
      setError(caught instanceof ApiError ? caught.message : 'The message could not be saved.');
      throw caught;
    }
  }

  async function toggleSaved() {
    if (busy) return;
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
                disabled={busy}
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
                disabled={busy}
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
            disabled={busy}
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
            disabled={busy}
          >
            <PencilIcon />
          </button>
          <button
            type="button"
            className="ae-icon-button ae-icon-button--danger"
            aria-label="Delete conversation"
            onClick={() => setConfirmDelete(true)}
            disabled={busy}
          >
            <TrashIcon />
          </button>
        </div>
      </header>

      <div className="ae-chat__scroll">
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
                Write the first message. It is stored durably and stays available after a restart.
              </p>
            </div>
          ) : (
            <ol className="ae-messages" aria-label="Messages">
              {messages.map((message) => (
                <li
                  key={message.id}
                  className={`ae-message ae-message--${message.role}`}
                  data-status={message.status}
                >
                  <div className="ae-message__bubble">
                    <p className="ae-message__body">{message.content}</p>
                    <span className="ae-message__meta ae-numeric">
                      {message.role === 'user' ? 'You' : 'A E'} · {formatTime(message.createdAt)}
                      {message.status === 'pending' ? ' · saving' : ''}
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          )}

          {provider.state !== 'connected' ? (
            <p className="ae-notice" role="note">
              Gemini is {providerLabel(provider.state).toLowerCase()}. Messages are saved; assistant
              replies arrive after the connection is verified.
            </p>
          ) : null}

          <div ref={bottomRef} />
        </div>
      </div>

      <div className="ae-chat__composer">
        <div className="ae-chat__composer-inner">
          <Composer
            onSubmit={sendMessage}
            status="Your message is saved to this conversation."
            focusOnMount
          />
        </div>
      </div>
    </section>
  );
}
