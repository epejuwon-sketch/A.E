'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { StatusPill } from '@/components/ui/StatusPill';
import { BookmarkIcon, CheckIcon, CloseIcon, PencilIcon, TrashIcon } from '@/components/ui/icons';
import { ApiError, api } from '@/lib/client/api';
import type {
  ConversationPage,
  ConversationSummary,
  RepositoryStatus,
} from '@/lib/modules/conversation';

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

export function HistoryList({
  initialPage,
  status,
}: {
  initialPage: ConversationPage;
  status: RepositoryStatus;
}) {
  const router = useRouter();
  const [items, setItems] = useState(initialPage.items);
  const [cursor, setCursor] = useState(initialPage.nextCursor);
  const [filter, setFilter] = useState<'all' | 'saved'>('all');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState('');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function loadPage(
    nextFilter: 'all' | 'saved',
    nextCursor: string | null,
    replace: boolean,
  ) {
    setLoading(true);
    setError(null);
    try {
      const query = new URLSearchParams({ limit: '20' });
      if (nextFilter === 'saved') query.set('saved', 'true');
      if (nextCursor) query.set('cursor', nextCursor);

      const page = await api.get<ConversationPage>(`/api/conversations?${query.toString()}`);
      setItems((current) => (replace ? page.items : [...current, ...page.items]));
      setCursor(page.nextCursor);
      setFilter(nextFilter);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'History could not be loaded.');
    } finally {
      setLoading(false);
    }
  }

  function replaceItem(updated: ConversationSummary) {
    setItems((current) => current.map((item) => (item.id === updated.id ? updated : item)));
  }

  async function toggleSaved(item: ConversationSummary) {
    if (busyId) return;
    const next = !item.saved;
    setBusyId(item.id);
    setError(null);
    replaceItem({ ...item, saved: next });

    try {
      const result = await api.patch<{ conversation: ConversationSummary }>(
        `/api/conversations/${item.id}`,
        { saved: next },
      );
      replaceItem(result.conversation);
      if (filter === 'saved' && !next) {
        setItems((current) => current.filter((entry) => entry.id !== item.id));
      }
    } catch (caught) {
      replaceItem(item);
      setError(caught instanceof ApiError ? caught.message : 'The change could not be saved.');
    } finally {
      setBusyId(null);
    }
  }

  async function saveTitle(item: ConversationSummary) {
    const next = titleDraft.trim();
    if (next.length === 0 || next === item.title) {
      setEditingId(null);
      return;
    }

    setBusyId(item.id);
    setError(null);
    try {
      const result = await api.patch<{ conversation: ConversationSummary }>(
        `/api/conversations/${item.id}`,
        { title: next },
      );
      replaceItem(result.conversation);
      setEditingId(null);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The title could not be saved.');
    } finally {
      setBusyId(null);
    }
  }

  async function remove(item: ConversationSummary) {
    setBusyId(item.id);
    setError(null);
    setItems((current) => current.filter((entry) => entry.id !== item.id));

    try {
      await api.delete(`/api/conversations/${item.id}`);
      setConfirmId(null);
      router.refresh();
    } catch (caught) {
      setItems((current) => [item, ...current]);
      setError(caught instanceof ApiError ? caught.message : 'The conversation was not deleted.');
      setConfirmId(null);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="ae-stack">
      <div className="ae-inline ae-history__toolbar">
        <div className="ae-segmented" role="group" aria-label="Filter conversations">
          <button
            type="button"
            className="ae-button ae-button--sm"
            aria-pressed={filter === 'all'}
            onClick={() => void loadPage('all', null, true)}
            disabled={loading}
          >
            All
          </button>
          <button
            type="button"
            className="ae-button ae-button--sm"
            aria-pressed={filter === 'saved'}
            onClick={() => void loadPage('saved', null, true)}
            disabled={loading}
          >
            Saved
          </button>
        </div>
        <span className="ae-fineprint">
          {items.length} {items.length === 1 ? 'conversation' : 'conversations'}
          {loading ? ' · loading' : ''}
        </span>
      </div>

      {error ? (
        <p className="ae-form-error" role="alert">
          {error}
        </p>
      ) : null}

      {items.length === 0 ? (
        <div className="ae-card">
          <div className="ae-empty" style={{ padding: 'var(--ae-space-8) 0' }}>
            <h2 className="ae-empty__title" style={{ fontSize: 'var(--ae-text-title)' }}>
              {filter === 'saved' ? 'No saved conversations' : 'No conversations yet'}
            </h2>
            <p className="ae-empty__body">
              {status.state === 'ready'
                ? 'Start a conversation and it will appear here, saved in the local database.'
                : status.detail}
            </p>
            <Link href="/chat" className="ae-button ae-button--primary">
              Start a conversation
            </Link>
          </div>
        </div>
      ) : (
        <ul className="ae-history">
          {items.map((item) => (
            <li key={item.id} className="ae-history__item">
              {confirmId === item.id ? (
                <div className="ae-confirm" role="alertdialog" aria-label="Delete conversation">
                  <p className="ae-confirm__text">
                    Delete “{item.title}”? Messages are removed and cannot be restored.
                  </p>
                  <div className="ae-inline">
                    <button
                      type="button"
                      className="ae-button ae-button--sm ae-button--danger"
                      onClick={() => void remove(item)}
                      disabled={busyId !== null}
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      className="ae-button ae-button--sm ae-button--quiet"
                      onClick={() => setConfirmId(null)}
                      disabled={busyId !== null}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="ae-history__main">
                    {editingId === item.id ? (
                      <form
                        className="ae-inline"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void saveTitle(item);
                        }}
                      >
                        <label className="ae-visually-hidden" htmlFor={`title-${item.id}`}>
                          Conversation title
                        </label>
                        <input
                          id={`title-${item.id}`}
                          className="ae-input ae-input--compact"
                          value={titleDraft}
                          onChange={(event) => setTitleDraft(event.target.value)}
                          maxLength={120}
                        />
                        <button
                          type="submit"
                          className="ae-icon-button"
                          aria-label="Save title"
                          disabled={busyId !== null}
                        >
                          <CheckIcon />
                        </button>
                        <button
                          type="button"
                          className="ae-icon-button"
                          aria-label="Cancel rename"
                          onClick={() => setEditingId(null)}
                          disabled={busyId !== null}
                        >
                          <CloseIcon />
                        </button>
                      </form>
                    ) : (
                      <Link href={`/chat/${item.id}`} className="ae-history__title">
                        {item.title}
                      </Link>
                    )}

                    <div className="ae-history__meta ae-numeric">
                      <span>{formatDate(item.updatedAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {item.messageCount} {item.messageCount === 1 ? 'message' : 'messages'}
                      </span>
                      {item.saved ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <StatusPill tone="positive">Saved</StatusPill>
                        </>
                      ) : null}
                    </div>

                    {item.preview ? <p className="ae-history__preview">{item.preview}</p> : null}
                  </div>

                  <div className="ae-history__actions">
                    <button
                      type="button"
                      className="ae-icon-button"
                      aria-label={item.saved ? 'Unsave conversation' : 'Save conversation'}
                      aria-pressed={item.saved}
                      onClick={() => void toggleSaved(item)}
                      disabled={busyId !== null}
                    >
                      <BookmarkIcon />
                    </button>
                    <button
                      type="button"
                      className="ae-icon-button"
                      aria-label="Rename conversation"
                      onClick={() => {
                        setTitleDraft(item.title);
                        setEditingId(item.id);
                      }}
                      disabled={busyId !== null}
                    >
                      <PencilIcon />
                    </button>
                    <button
                      type="button"
                      className="ae-icon-button ae-icon-button--danger"
                      aria-label="Delete conversation"
                      onClick={() => setConfirmId(item.id)}
                      disabled={busyId !== null}
                    >
                      <TrashIcon />
                    </button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {cursor ? (
        <div className="ae-inline">
          <button
            type="button"
            className="ae-button ae-button--sm"
            onClick={() => void loadPage(filter, cursor, false)}
            disabled={loading}
          >
            {loading ? 'Loading…' : 'Load older conversations'}
          </button>
        </div>
      ) : null}
    </div>
  );
}
