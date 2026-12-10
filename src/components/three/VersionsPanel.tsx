'use client';

import { useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import type { ThreeProjectDetail } from '@/lib/modules/three/types';

export function VersionsPanel({
  project,
  onProject,
}: {
  project: ThreeProjectDetail;
  onProject: (project: ThreeProjectDetail) => void;
}) {
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function restore(version: number) {
    if (!window.confirm(`Restore version ${version} as a new version?`)) return;
    setBusy(version);
    setError(null);
    try {
      const response = await api.post<{ project: ThreeProjectDetail }>(
        `/api/3d-studio/projects/${project.id}/versions`,
        { action: 'restore', version },
      );
      onProject(response.project);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The version could not be restored.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="ae-three-panel">
      <div className="ae-three-panel__head">
        <div>
          <p className="ae-three-panel__eyebrow">History</p>
          <h2>Scene versions</h2>
        </div>
        <span className="ae-three-count">{project.versions.length}</span>
      </div>
      <p className="ae-three-note">
        Versions are immutable. Restoring an older version creates a new version instead of deleting
        history.
      </p>
      {error ? (
        <p className="ae-form-error" role="alert">
          {error}
        </p>
      ) : null}
      <ol className="ae-three-versions">
        {project.versions.map((version) => (
          <li
            key={version.id}
            className={version.version === project.currentVersion ? 'is-current' : ''}
          >
            <div>
              <strong>Version {version.version}</strong>
              {version.version === project.currentVersion ? (
                <span className="ae-three-current">current</span>
              ) : null}
              <span>
                {new Intl.DateTimeFormat(undefined, {
                  day: '2-digit',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                }).format(new Date(version.createdAt))}
              </span>
            </div>
            <div className="ae-three-version-meta">
              <span>{version.metrics.objectCount} objects</span>
              <span>{version.metrics.triangleCount.toLocaleString()} triangles</span>
              <span>{version.metrics.animationCount} animations</span>
            </div>
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--quiet"
              disabled={busy !== null || version.version === project.currentVersion}
              onClick={() => void restore(version.version)}
            >
              {busy === version.version ? 'Restoring…' : 'Restore'}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
