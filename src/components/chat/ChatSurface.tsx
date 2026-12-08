'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { api } from '@/lib/client/api';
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

  async function startConversation(content: string) {
    const created = await api.post<{ conversation: { id: string } }>('/api/conversations');
    const conversationId = created.conversation.id;

    try {
      await api.post(`/api/conversations/${conversationId}/messages`, { content });
    } catch (error) {
      await api.delete(`/api/conversations/${conversationId}`).catch(() => undefined);
      throw error;
    }

    router.push(`/chat/${conversationId}`);
    router.refresh();
  }

  const composerStatus =
    provider.state === 'connected'
      ? 'Ready.'
      : 'Saved privately. Gemini is not verified, so no assistant reply is generated.';

  return (
    <section className="ae-chat" aria-label="New conversation">
      <header className="ae-chat__header">
        <div className="ae-chat__heading">
          <h1 className="ae-chat__title">Conversation</h1>
          <span className="ae-chat__subtitle">
            {storageReady ? 'Durable history' : 'Storage unavailable'}
          </span>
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
              Start with a thought. Messages are saved to your private conversation store. Gemini is
              not verified yet, so no assistant reply is generated.
            </p>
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
          />
        </div>
      </div>
    </section>
  );
}
