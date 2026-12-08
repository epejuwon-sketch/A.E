'use client';

import { useEffect, useRef, useState } from 'react';

import { providerDescription, providerLabel, providerTone } from '@/components/ui/provider';
import { StatusPill } from '@/components/ui/StatusPill';
import type { RepositoryStatus } from '@/lib/modules/conversation';
import type { ProviderStatus } from '@/lib/modules/intelligence';

const DRAFT_KEY = 'ae.chat.draft';

const SUGGESTIONS = [
  'Plan my week around three priorities.',
  'Help me think through a difficult decision.',
  'Draft a message in my voice.',
];

function composerStatus(provider: ProviderStatus): string {
  switch (provider.state) {
    case 'connected':
      return 'Ready.';
    case 'configured_unverified':
      return 'Gemini key detected. Sending stays off until the connection is verified.';
    case 'error':
      return 'Gemini reported an error. Sending is unavailable.';
    default:
      return 'Sending is off until Gemini is configured and verified.';
  }
}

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

function SendGlyph() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12 19V5" />
      <path d="m6 11 6-6 6 6" />
    </svg>
  );
}

export function ChatSurface({
  provider,
  history,
}: {
  provider: ProviderStatus;
  history: RepositoryStatus;
}) {
  const [draft, setDraft] = useState('');
  const [hydrated, setHydrated] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(DRAFT_KEY);
      // Hydrating from device storage is the external-system sync this effect exists for.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (stored) setDraft(stored);
    } catch {
      // Storage can be unavailable in private modes; drafting still works in memory.
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      if (draft) window.localStorage.setItem(DRAFT_KEY, draft);
      else window.localStorage.removeItem(DRAFT_KEY);
    } catch {
      // Ignore storage failures; the draft remains in component state.
    }
  }, [draft, hydrated]);

  useEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, window.innerHeight * 0.4)}px`;
  }, [draft]);

  const canSend = provider.state === 'connected' && draft.trim().length > 0;
  const status = composerStatus(provider);

  return (
    <section className="ae-chat" aria-label="Conversation">
      <header className="ae-chat__header">
        <div className="ae-chat__heading">
          <h1 className="ae-chat__title">Conversation</h1>
          <span className="ae-chat__subtitle">
            {history.state === 'ready' ? 'History connected' : 'Draft on this device'}
          </span>
        </div>
        <StatusPill tone={providerTone(provider.state)} title={providerDescription(provider.state)}>
          {provider.displayName} · {providerLabel(provider.state)}
        </StatusPill>
      </header>

      <div className="ae-chat__scroll">
        <div className="ae-chat__scroll-inner">
          <div className="ae-empty">
            <span className="ae-empty__mark" aria-hidden="true">
              <MarkGlyph />
            </span>
            <h2 className="ae-empty__title">Good to see you.</h2>
            <p className="ae-empty__body">
              A E is quiet until its intelligence provider is verified. You can draft here; nothing
              is sent yet.
            </p>
            <div className="ae-suggestions" role="group" aria-label="Starting points">
              {SUGGESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  className="ae-suggestion"
                  onClick={() => {
                    setDraft(suggestion);
                    textareaRef.current?.focus();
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
          <form
            className="ae-composer"
            onSubmit={(event) => {
              event.preventDefault();
              if (!canSend) return;
            }}
          >
            <label className="ae-visually-hidden" htmlFor="ae-composer">
              Message A E
            </label>
            <textarea
              id="ae-composer"
              ref={textareaRef}
              className="ae-composer__input"
              rows={1}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Message A E…"
              aria-describedby="ae-composer-status"
              enterKeyHint="send"
              autoComplete="off"
              autoCapitalize="sentences"
              spellCheck
            />
            <button
              type="submit"
              className="ae-composer__send"
              disabled={!canSend}
              aria-label="Send message"
              aria-describedby="ae-composer-status"
            >
              <SendGlyph />
            </button>
          </form>
          <div className="ae-composer__meta">
            <span className="ae-composer__notice" id="ae-composer-status" aria-live="polite">
              {status}
            </span>
            <span className="ae-composer__hint">
              <span className="ae-kbd">Enter</span> to send
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
