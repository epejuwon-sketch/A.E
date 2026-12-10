'use client';

import { useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import type {
  ThreeAssistResult,
  ThreeProjectDetail,
  ThreeSceneDocument,
  ThreeStudioStatus,
} from '@/lib/modules/three/types';

export function AssistantPanel({
  project,
  status,
  onGenerated,
  onPatched,
}: {
  project: ThreeProjectDetail;
  status: ThreeStudioStatus;
  onGenerated: (
    scene: ThreeSceneDocument,
    source: string,
    summary: string,
    limitations: string[],
  ) => void;
  onPatched: (project: ThreeProjectDetail) => void;
}) {
  const [mode, setMode] = useState<'generate' | 'patch'>('generate');
  const [brief, setBrief] = useState(project.brief);
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ThreeAssistResult | null>(null);
  const usable = status.provider.usable;

  async function run() {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const response = await api.post<{ result: ThreeAssistResult }>(
        `/api/3d-studio/projects/${project.id}/assist`,
        {
          mode,
          ...(mode === 'generate' ? { brief } : { instruction }),
          expectedVersion: project.currentVersion,
        },
      );
      setResult(response.result);
      if (response.result.mode === 'patch' && response.result.project) {
        onPatched(response.result.project);
      }
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The 3D assistant failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ae-three-panel">
      <div className="ae-three-panel__head">
        <div>
          <p className="ae-three-panel__eyebrow">Gemini assistant</p>
          <h2>Procedural generation</h2>
        </div>
        <span className={`ae-pill ae-pill--${usable ? 'positive' : 'neutral'}`}>
          {usable ? 'verified' : status.provider.state.replaceAll('_', ' ')}
        </span>
      </div>
      {!usable ? (
        <p className="ae-three-warning">
          {status.provider.detail} The assistant stays unavailable until Gemini is configured and
          verified.
        </p>
      ) : null}
      <div className="ae-three-segmented" role="group" aria-label="Assistant mode">
        <button
          type="button"
          className={mode === 'generate' ? 'is-active' : ''}
          onClick={() => setMode('generate')}
        >
          Generate scene
        </button>
        <button
          type="button"
          className={mode === 'patch' ? 'is-active' : ''}
          onClick={() => setMode('patch')}
        >
          Patch scene
        </button>
      </div>
      {mode === 'generate' ? (
        <label className="ae-three-field">
          <span>Describe the scene</span>
          <textarea
            rows={5}
            value={brief}
            maxLength={4_000}
            onChange={(event) => setBrief(event.target.value)}
            placeholder="A compact low-poly lunar rover with a silver chassis, six wheels and a rotating radar dish."
          />
        </label>
      ) : (
        <label className="ae-three-field">
          <span>Describe the change</span>
          <textarea
            rows={5}
            value={instruction}
            maxLength={4_000}
            onChange={(event) => setInstruction(event.target.value)}
            placeholder="Make the rover wider, move the radar dish higher and change the chassis to brushed aluminium."
          />
        </label>
      )}
      <button
        type="button"
        className="ae-button ae-button--sm"
        disabled={!usable || busy || (mode === 'generate' ? !brief.trim() : !instruction.trim())}
        onClick={() => void run()}
      >
        {busy ? 'Working…' : mode === 'generate' ? 'Generate draft' : 'Apply patch'}
      </button>
      {error ? (
        <p className="ae-form-error" role="alert">
          {error}
        </p>
      ) : null}
      {result ? (
        <section className="ae-three-subsection" aria-live="polite">
          <h3>{result.summary}</h3>
          <p className="ae-three-note">
            {result.provider} · {result.model} ·{' '}
            {result.metrics
              ? `${result.metrics.objectCount} objects, ${result.metrics.triangleCount.toLocaleString()} triangles`
              : 'No scene compiled'}
          </p>
          {result.limitations.length > 0 ? (
            <ul className="ae-three-limitations">
              {result.limitations.map((entry) => (
                <li key={entry}>{entry}</li>
              ))}
            </ul>
          ) : null}
          {result.mode === 'generate' && result.scene && result.scriptSource ? (
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--quiet"
              onClick={() =>
                onGenerated(result.scene!, result.scriptSource!, result.summary, result.limitations)
              }
            >
              Apply as unsaved draft
            </button>
          ) : null}
          {result.mode === 'patch' ? (
            <p className="ae-form-notice">
              Patch applied as version {result.project?.currentVersion ?? project.currentVersion}.
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
