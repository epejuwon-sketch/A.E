'use client';

import { useEffect, useState } from 'react';

import { StatusPill } from '@/components/ui/StatusPill';
import { ApiError, api } from '@/lib/client/api';
import type { GameBuildRecord, GameProjectDetail } from '@/lib/modules/game/types';

function bytes(value: number): string {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

function tone(status: GameBuildRecord['status']): 'positive' | 'warning' | 'neutral' {
  if (status === 'completed') return 'positive';
  if (status === 'failed' || status === 'cancelled') return 'warning';
  return 'neutral';
}

export function BuildPanel({
  project,
  onChange,
}: {
  project: GameProjectDetail;
  onChange: (next: GameProjectDetail) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = project.builds.some(
    (build) => build.status === 'queued' || build.status === 'building',
  );

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      api
        .get<{ project: GameProjectDetail }>(`/api/game-studio/projects/${project.id}`)
        .then((result) => {
          if (!cancelled) onChange(result.project);
        })
        .catch(() => {
          // Polling is best effort; the next interval retries.
        });
    }, 4_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [active, onChange, project.id]);

  async function build() {
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<{ build: GameBuildRecord }>(
        `/api/game-studio/projects/${project.id}/builds`,
        { projectVersion: project.currentVersion },
      );
      onChange({
        ...project,
        builds: [result.build, ...project.builds.filter((entry) => entry.id !== result.build.id)],
      });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The build could not be queued.');
    } finally {
      setBusy(false);
    }
  }

  async function cancel(buildId: string) {
    setError(null);
    try {
      const result = await api.delete<{ build: GameBuildRecord }>(
        `/api/game-studio/projects/${project.id}/builds/${buildId}`,
      );
      onChange({
        ...project,
        builds: project.builds.map((entry) => (entry.id === buildId ? result.build : entry)),
      });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The build could not be cancelled.');
    }
  }

  return (
    <section className="ae-game-panel">
      <header className="ae-game-panel__head">
        <div>
          <span className="ae-game-eyebrow">Production</span>
          <h2>Playable HTML builds</h2>
          <p className="ae-game-muted">
            Builds package the saved version and its assets into one self-contained file.
          </p>
        </div>
        <button
          className="ae-button ae-button--primary"
          type="button"
          onClick={() => void build()}
          disabled={busy || active}
        >
          {active ? 'Build running…' : `Build v${project.currentVersion}`}
        </button>
      </header>
      {error ? (
        <p className="ae-game-error" role="alert">
          {error}
        </p>
      ) : null}
      {project.builds.length === 0 ? (
        <p className="ae-game-muted">No builds yet. Save a version, then build it.</p>
      ) : (
        <ul className="ae-game-build-list">
          {project.builds.map((entry) => (
            <li key={entry.id} className="ae-game-build">
              <div className="ae-game-build__head">
                <StatusPill tone={tone(entry.status)}>{entry.status}</StatusPill>
                <strong>v{entry.projectVersion}</strong>
                <span>{new Date(entry.createdAt).toLocaleString()}</span>
              </div>
              <div className="ae-game-build__meta">
                <span>{bytes(entry.sizeBytes)}</span>
                <span>runtime {entry.runtimeVersion}</span>
                {entry.sha256 ? <span>sha {entry.sha256.slice(0, 12)}</span> : null}
              </div>
              {entry.errorDetail ? (
                <p className="ae-game-error" role="alert">
                  {entry.errorDetail}
                </p>
              ) : null}
              <div className="ae-game-build__actions">
                {entry.downloadUrl ? (
                  <a className="ae-button ae-button--sm" href={entry.downloadUrl} download>
                    Download HTML
                  </a>
                ) : null}
                {entry.status === 'queued' || entry.status === 'building' ? (
                  <button
                    className="ae-button ae-button--sm ae-button--quiet"
                    type="button"
                    onClick={() => void cancel(entry.id)}
                  >
                    Cancel
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
