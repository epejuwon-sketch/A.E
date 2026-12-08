'use client';

import { useEffect, useRef, useState } from 'react';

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

function StopGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
      <rect x="2.5" y="2.5" width="9" height="9" rx="1.6" fill="currentColor" />
    </svg>
  );
}

export interface ComposerProps {
  onSubmit: (content: string) => Promise<void>;
  onPlan?: (content: string) => Promise<boolean>;
  onStop?: () => void;
  streaming?: boolean;
  status: string;
  placeholder?: string;
  storageKey?: string;
  focusOnMount?: boolean;
  disabled?: boolean;
  value?: string;
  onValueChange?: (value: string) => void;
}

export function Composer({
  onSubmit,
  onPlan,
  status,
  placeholder = 'Message A E',
  storageKey,
  focusOnMount = false,
  disabled = false,
  streaming = false,
  onStop,
  value,
  onValueChange,
}: ComposerProps) {
  const [internalDraft, setInternalDraft] = useState('');
  const draft = value ?? internalDraft;
  const setDraft = (next: string) => {
    if (onValueChange) onValueChange(next);
    else setInternalDraft(next);
  };
  const [pending, setPending] = useState(false);
  const [planPending, setPlanPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hydratedRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!storageKey) return;

    if (!hydratedRef.current) {
      hydratedRef.current = true;
      try {
        const stored = window.localStorage.getItem(storageKey);
        if (stored) {
          queueMicrotask(() => {
            if (onValueChange) onValueChange(stored);
            else setInternalDraft(stored);
          });
        }
      } catch {
        // Storage can be unavailable in private modes; drafting still works in memory.
      }
      return;
    }

    try {
      if (draft) window.localStorage.setItem(storageKey, draft);
      else window.localStorage.removeItem(storageKey);
    } catch {
      // Ignore storage failures; the draft remains in component state.
    }
  }, [draft, storageKey, onValueChange]);

  useEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, window.innerHeight * 0.4)}px`;
  }, [draft]);

  useEffect(() => {
    if (focusOnMount) textareaRef.current?.focus();
  }, [focusOnMount]);

  const canSend = !disabled && !pending && !planPending && !streaming && draft.trim().length > 0;
  const canPlan =
    Boolean(onPlan) &&
    !disabled &&
    !pending &&
    !planPending &&
    !streaming &&
    draft.trim().length > 0;

  async function submit() {
    if (!canSend) return;
    const content = draft.trim();
    setPending(true);
    setError(null);
    try {
      await onSubmit(content);
      setDraft('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The message could not be saved.');
    } finally {
      setPending(false);
    }
  }

  async function submitPlan() {
    if (!canPlan || !onPlan) return;
    const content = draft.trim();
    setPlanPending(true);
    setError(null);
    try {
      const planned = await onPlan(content);
      if (planned) setDraft('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The plan could not be created.');
    } finally {
      setPlanPending(false);
    }
  }

  return (
    <div>
      <form
        className="ae-composer"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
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
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void submit();
            }
          }}
          placeholder={placeholder}
          aria-describedby="ae-composer-status"
          enterKeyHint="send"
          autoComplete="off"
          autoCapitalize="sentences"
          spellCheck
          disabled={disabled || pending || planPending || streaming}
        />
        {onPlan && !streaming ? (
          <button
            type="button"
            className="ae-composer__plan"
            onClick={() => void submitPlan()}
            disabled={!canPlan}
            aria-label="Create a plan from this request"
            aria-describedby="ae-composer-status"
          >
            Plan
          </button>
        ) : null}
        {streaming ? (
          <button
            type="button"
            className="ae-composer__send ae-composer__send--stop"
            onClick={onStop}
            aria-label="Stop generating"
            aria-describedby="ae-composer-status"
          >
            <StopGlyph />
          </button>
        ) : (
          <button
            type="submit"
            className="ae-composer__send"
            disabled={!canSend}
            aria-label="Send message"
            aria-describedby="ae-composer-status"
          >
            <SendGlyph />
          </button>
        )}
      </form>
      <div className="ae-composer__meta">
        <span className="ae-composer__notice" id="ae-composer-status" aria-live="polite">
          {streaming
            ? 'Gemini is replying…'
            : planPending
              ? 'Planning…'
              : pending
                ? 'Sending…'
                : (error ?? status)}
        </span>
        <span className="ae-composer__hint">
          {streaming ? (
            'Stop to cancel'
          ) : (
            <>
              <span className="ae-kbd">Enter</span> to send
            </>
          )}
        </span>
      </div>
    </div>
  );
}
