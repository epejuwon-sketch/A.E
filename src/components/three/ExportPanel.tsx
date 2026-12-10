'use client';

import { useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import type { ThreeExportFormat, ThreeProjectDetail } from '@/lib/modules/three/types';

import type { ThreeViewportHandle } from './renderer';

const FORMATS: Array<{ id: ThreeExportFormat; label: string; detail: string }> = [
  { id: 'glb', label: 'GLB', detail: 'Binary glTF with geometry, materials and linked textures.' },
  { id: 'gltf', label: 'glTF', detail: 'JSON glTF with embedded buffers where supported.' },
  {
    id: 'obj',
    label: 'OBJ',
    detail: 'Geometry interchange. Materials and game logic are not preserved.',
  },
  {
    id: 'json',
    label: 'Scene JSON',
    detail: 'Complete A E scene document with animations and interactions.',
  },
];

function safeName(value: string): string {
  return (
    value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'scene'
  );
}

function size(value: number): string {
  return value > 1024 * 1024
    ? `${(value / 1024 / 1024).toFixed(2)} MB`
    : `${Math.max(1, Math.round(value / 1024))} KB`;
}

export function ExportPanel({
  project,
  handle,
  dirty,
  onProject,
}: {
  project: ThreeProjectDetail;
  handle: ThreeViewportHandle | null;
  dirty: boolean;
  onProject: (project: ThreeProjectDetail) => void;
}) {
  const [busy, setBusy] = useState<ThreeExportFormat | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function exportFormat(format: ThreeExportFormat) {
    if (!handle) {
      setError('The 3D viewport is not ready yet.');
      return;
    }
    setBusy(format);
    setError(null);
    setNotice(null);
    try {
      const blob =
        format === 'glb'
          ? await handle.exportGLB()
          : format === 'gltf'
            ? await handle.exportGLTF()
            : format === 'obj'
              ? await handle.exportOBJ()
              : new Blob([JSON.stringify(project.scene, null, 2)], {
                  type: 'application/json',
                });
      const extension = format === 'json' ? 'json' : format;
      const file = new File(
        [blob],
        `${safeName(project.name)}-v${project.currentVersion}.${extension}`,
        {
          type: blob.type,
        },
      );
      const form = new FormData();
      form.set('conversationId', project.conversationId);
      form.set('file', file);
      const uploadResponse = await fetch('/api/attachments', { method: 'POST', body: form });
      const uploadBody = (await uploadResponse.json()) as {
        attachment?: { id: string };
        error?: { message?: string };
      };
      if (!uploadResponse.ok || !uploadBody.attachment) {
        throw new Error(uploadBody.error?.message ?? 'The export could not be uploaded.');
      }
      await api.post(`/api/3d-studio/projects/${project.id}/exports`, {
        attachmentId: uploadBody.attachment.id,
        format,
        projectVersion: project.currentVersion,
        metadata: {
          exporter: 'ae-browser',
          renderProfile: project.scene.settings.renderProfile,
          objectCount: project.metrics.objectCount,
          triangleCount: project.metrics.triangleCount,
        },
      });
      const refreshed = await api.get<{ project: ThreeProjectDetail }>(
        `/api/3d-studio/projects/${project.id}`,
      );
      onProject(refreshed.project);
      setNotice(`${format.toUpperCase()} exported as version ${project.currentVersion}.`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The 3D export failed.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="ae-three-panel">
      <div className="ae-three-panel__head">
        <div>
          <p className="ae-three-panel__eyebrow">Export</p>
          <h2>Game assets</h2>
        </div>
        <span className="ae-three-count">{project.exports.length}</span>
      </div>
      {dirty ? (
        <p className="ae-three-warning">
          Save the scene before exporting so the file matches a recorded project version.
        </p>
      ) : null}
      <div className="ae-three-export-grid">
        {FORMATS.map((format) => (
          <button
            key={format.id}
            type="button"
            className="ae-three-export-card"
            disabled={dirty || busy !== null || !handle}
            onClick={() => void exportFormat(format.id)}
          >
            <strong>{format.label}</strong>
            <span>{busy === format.id ? 'Preparing…' : format.detail}</span>
          </button>
        ))}
      </div>
      <p className="ae-three-note">
        GLB and glTF preserve meshes and materials. OBJ preserves geometry only. JSON preserves
        animations and interactions. None of these exports include a game runtime.
      </p>
      {error ? (
        <p className="ae-form-error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="ae-form-notice" role="status">
          {notice}
        </p>
      ) : null}
      <section className="ae-three-subsection">
        <h3>Export history</h3>
        {project.exports.length === 0 ? (
          <p className="ae-three-empty">No exports recorded yet.</p>
        ) : (
          <ul className="ae-three-exports">
            {project.exports.map((entry) => (
              <li key={entry.id}>
                <div>
                  <strong>{entry.format.toUpperCase()}</strong>
                  <span>
                    v{entry.projectVersion} · {size(entry.sizeBytes)}
                  </span>
                </div>
                <a href={entry.url} className="ae-button ae-button--sm ae-button--quiet" download>
                  Download
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
