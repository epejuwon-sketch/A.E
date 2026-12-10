'use client';

import type { VideoProjectDetail } from '@/lib/modules/video/types';

function formatTime(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

export function VersionsPanel({
  project,
  busy,
  onRestore,
}: {
  project: VideoProjectDetail;
  busy: boolean;
  onRestore: (version: number) => void;
}) {
  return (
    <section className="ae-video-versions" aria-label="Timeline versions">
      <div className="ae-section__head">
        <div>
          <h3 className="ae-section__title">Timeline versions</h3>
          <p className="ae-muted">
            Every save creates an immutable version. Restoring makes a new version; it does not
            rewrite history.
          </p>
        </div>
      </div>
      <ol className="ae-video-versions__list">
        {project.versions.map((version) => (
          <li
            key={version.id}
            className={`ae-video-versions__item ${
              version.version === project.currentVersion ? 'is-current' : ''
            }`}
          >
            <div>
              <strong>Version {version.version}</strong>
              {version.version === project.currentVersion ? (
                <span className="ae-pill ae-pill--positive">current</span>
              ) : null}
            </div>
            <p className="ae-muted ae-text-xs">
              {version.durationSeconds.toFixed(1)}s · {version.sceneCount} scenes ·{' '}
              {version.clipCount} clips · {version.sourceAssetIds.length} source assets ·{' '}
              {formatTime(version.createdAt)}
            </p>
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--quiet"
              onClick={() => onRestore(version.version)}
              disabled={busy || version.version === project.currentVersion}
            >
              {version.version === project.currentVersion ? 'Current' : 'Restore as new version'}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
