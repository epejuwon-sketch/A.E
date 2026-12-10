'use client';

import { useState } from 'react';

import { StatusPill } from '@/components/ui/StatusPill';
import { ApiError, api } from '@/lib/client/api';
import type { GameProjectDetail } from '@/lib/modules/game/types';

export function VersionsPanel({
  project,
  onProject,
}: {
  project: GameProjectDetail;
  onProject: (next: GameProjectDetail) => void;
}) {
  const [confirm, setConfirm] = useState<number | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function restore(version: number) {
    setBusy(version);
    setError(null);
    try {
      const result = await api.post<{ project: GameProjectDetail }>(
        `/api/game-studio/projects/${project.id}/versions`,
        { action: 'restore', version },
      );
      onProject(result.project);
      setConfirm(null);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The version could not be restored.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="ae-game-panel">
      <header className="ae-game-panel__head">
        <div>
          <span className="ae-game-eyebrow">History</span>
          <h2>Immutable versions</h2>
          <p className="ae-game-muted">
            Restoring creates a new version from the chosen snapshot. Earlier versions are kept.
          </p>
        </div>
        <StatusPill tone="neutral">v{project.currentVersion} current</StatusPill>
      </header>
      {error ? (
        <p className="ae-game-error" role="alert">
          {error}
        </p>
      ) : null}
      <ul className="ae-game-version-list">
        {project.versions.map((version) => (
          <li key={version.id} className="ae-game-version">
            <div>
              <strong>Version {version.version}</strong>
              <span>{new Date(version.createdAt).toLocaleString()}</span>
            </div>
            <div className="ae-game-version__metrics">
              <span>{version.metrics.levelCount} levels</span>
              <span>{version.metrics.entityCount} entities</span>
              <span>{version.metrics.estimatedTriangles.toLocaleString()} est. triangles</span>
            </div>
            {version.version === project.currentVersion ? (
              <StatusPill tone="positive">current</StatusPill>
            ) : confirm === version.version ? (
              <div className="ae-game-inline">
                <button
                  className="ae-button ae-button--sm ae-button--primary"
                  type="button"
                  disabled={busy === version.version}
                  onClick={() => void restore(version.version)}
                >
                  {busy === version.version ? 'Restoring…' : 'Confirm restore'}
                </button>
                <button
                  className="ae-button ae-button--sm ae-button--quiet"
                  type="button"
                  onClick={() => setConfirm(null)}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                className="ae-button ae-button--sm ae-button--quiet"
                type="button"
                onClick={() => setConfirm(version.version)}
              >
                Restore
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
