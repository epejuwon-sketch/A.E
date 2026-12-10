'use client';

import { useState } from 'react';

import { StatusPill } from '@/components/ui/StatusPill';
import { ApiError, api } from '@/lib/client/api';
import type {
  GameAssistResult,
  GameProjectDetail,
  GameStudioStatus,
} from '@/lib/modules/game/types';

export function AssistantPanel({
  project,
  status,
  onProject,
}: {
  project: GameProjectDetail;
  status: GameStudioStatus;
  onProject: (next: GameProjectDetail) => void;
}) {
  const [mode, setMode] = useState<'generate' | 'patch'>('patch');
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<GameAssistResult | null>(null);

  async function run() {
    if (!instruction.trim() || busy) return;
    setBusy(true);
    setError(null);
    setDraft(null);
    try {
      const result = await api.post<{ result: GameAssistResult }>(
        `/api/game-studio/projects/${project.id}/assist`,
        {
          mode,
          instruction: instruction.trim(),
          expectedVersion: project.currentVersion,
        },
      );
      if (mode === 'patch' && result.result.detail) {
        onProject(result.result.detail);
        setInstruction('');
      } else {
        setDraft(result.result);
      }
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The game assistant failed.');
    } finally {
      setBusy(false);
    }
  }

  async function applyDraft() {
    if (!draft || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<{ project: GameProjectDetail }>(
        `/api/game-studio/projects/${project.id}/versions`,
        {
          action: 'save',
          project: draft.project,
          expectedVersion: project.currentVersion,
        },
      );
      onProject(result.project);
      setDraft(null);
      setInstruction('');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The draft could not be saved.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="ae-game-panel">
      <header className="ae-game-panel__head">
        <div>
          <span className="ae-game-eyebrow">Gemini</span>
          <h2>Game assistant</h2>
          <p className="ae-game-muted">
            Gemini drafts a validated project or applies a small patch. Nothing is saved until you
            apply it.
          </p>
        </div>
        <StatusPill tone={status.provider.usable ? 'positive' : 'warning'}>
          {status.provider.usable ? 'verified' : status.provider.state.replaceAll('_', ' ')}
        </StatusPill>
      </header>
      {!status.provider.usable ? (
        <p className="ae-game-error" role="alert">
          {status.provider.detail ??
            'Gemini is not verified. Complete provider verification before using the assistant.'}
        </p>
      ) : null}
      <div className="ae-game-inline ae-game-inline--wrap">
        <button
          type="button"
          className={`ae-button ae-button--sm ${mode === 'patch' ? 'ae-button--primary' : 'ae-button--quiet'}`}
          onClick={() => setMode('patch')}
        >
          Patch current game
        </button>
        <button
          type="button"
          className={`ae-button ae-button--sm ${mode === 'generate' ? 'ae-button--primary' : 'ae-button--quiet'}`}
          onClick={() => setMode('generate')}
        >
          Generate a new draft
        </button>
      </div>
      <label className="ae-game-field ae-game-field--wide">
        <span>{mode === 'patch' ? 'What should change?' : 'What game should Gemini draft?'}</span>
        <textarea
          className="ae-textarea"
          rows={5}
          maxLength={4000}
          value={instruction}
          onChange={(event) => setInstruction(event.target.value)}
          placeholder={
            mode === 'patch'
              ? 'Add two more collectibles and raise the jump height slightly.'
              : 'A compact 2D platformer with three levels, a glowing night palette and a rescue objective.'
          }
        />
      </label>
      <button
        className="ae-button ae-button--primary"
        type="button"
        onClick={() => void run()}
        disabled={busy || !instruction.trim() || !status.provider.usable}
      >
        {busy ? 'Working…' : mode === 'patch' ? 'Apply AI patch' : 'Generate draft'}
      </button>
      {error ? (
        <p className="ae-game-error" role="alert">
          {error}
        </p>
      ) : null}
      {draft ? (
        <div className="ae-game-draft">
          <h3>{draft.project.title}</h3>
          <p>{draft.summary}</p>
          {draft.limitations.length ? (
            <ul>
              {draft.limitations.map((limitation) => (
                <li key={limitation}>{limitation}</li>
              ))}
            </ul>
          ) : null}
          <div className="ae-game-inline">
            <button
              className="ae-button ae-button--primary"
              type="button"
              onClick={() => void applyDraft()}
            >
              Save as new version
            </button>
            <button
              className="ae-button ae-button--quiet"
              type="button"
              onClick={() => setDraft(null)}
            >
              Discard
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
