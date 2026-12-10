'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { api } from '@/lib/client/api';
import { stashPendingMessage } from '@/lib/client/pending-message';
import type { ProviderStatus } from '@/lib/modules/intelligence';

import { Composer } from './Composer';

const DRAFT_KEY = 'ae.chat.draft';

const SUGGESTIONS = [
  'Plan my week around three priorities.',
  'Help me think through a difficult decision.',
  'Draft a message in my voice.',
];

function MarkGlyph() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12 4.5 18.5 19.5" />
      <path d="M12 4.5 5.5 19.5" />
      <path d="M8.4 14.6h7.2" />
    </svg>
  );
}

export function ChatSurface({
  provider,
  storageReady,
}: {
  provider: ProviderStatus;
  storageReady: boolean;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState('');
  const ready = provider.usable && storageReady;

  async function startConversation(content: string) {
    const created = await api.post<{ conversation: { id: string } }>('/api/conversations');
    const conversationId = created.conversation.id;
    stashPendingMessage({ conversationId, content });
    router.push(`/chat/${conversationId}`);
    router.refresh();
  }

  const composerStatus = !storageReady
    ? 'Storage is unavailable, so messages cannot be sent.'
    : provider.usable
      ? 'Replies stream from Gemini. Your conversation stays private.'
      : provider.state === 'configured_unverified'
        ? 'Verify Gemini in Settings to enable replies.'
        : provider.state === 'unconfigured'
          ? 'Gemini is not configured. Add the server key in Settings.'
          : 'Gemini is not usable. Check Settings for the current status.';

  return (
    <section className="ae-chat" aria-label="New conversation">
      <header className="ae-chat__header">
        <div className="ae-chat__heading">
          <h1 className="ae-chat__title">Conversation</h1>
          <span className="ae-chat__subtitle">
            {storageReady ? 'Durable history' : 'Storage unavailable'}
          </span>
        </div>
        <div className="ae-inline">
          <Link href="/media" className="ae-button ae-button--sm ae-button--quiet">
            Media
          </Link>
          <Link href="/research" className="ae-button ae-button--sm ae-button--quiet">
            Research
          </Link>
          <Link href="/integrations#workspace" className="ae-button ae-button--sm ae-button--quiet">
            Workspace
          </Link>
        </div>
      </header>

      <div className="ae-chat__scroll">
        <div className="ae-chat__scroll-inner">
          <div className="ae-empty">
            <span className="ae-empty__mark" aria-hidden="true">
              <MarkGlyph />
            </span>
            <h2 className="ae-empty__title">Good to see you.</h2>
            <p className="ae-empty__body">
              {ready
                ? 'Start with a thought. A E replies with Gemini and keeps the conversation in your private store.'
                : 'Conversations are private. Connect and verify Gemini in Settings to enable live replies.'}
            </p>
            {ready ? (
              <div className="ae-suggestions" role="group" aria-label="Starting points">
                {SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    className="ae-suggestion"
                    onClick={() => {
                      setDraft(suggestion);
                      document.getElementById('ae-composer')?.focus();
                    }}
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            ) : (
              <div className="ae-inline">
                <Link href="/settings#settings-intelligence" className="ae-button ae-button--sm">
                  Open intelligence settings
                </Link>
                <Link href="/research" className="ae-button ae-button--sm ae-button--quiet">
                  Open research
                </Link>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="ae-chat__composer">
        <div className="ae-chat__composer-inner">
          <Composer
            onSubmit={startConversation}
            status={composerStatus}
            storageKey={DRAFT_KEY}
            focusOnMount
            value={draft}
            onValueChange={setDraft}
            disabled={!ready}
          />
        </div>
      </div>
    </section>
  );
}
