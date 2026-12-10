'use client';

import Link from 'next/link';
import { useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import type { StudioProjectListResult } from '@/lib/modules/studio/types';
import type { VideoProjectDetail } from '@/lib/modules/video/types';

export function ProjectSettingsPanel({
  project,
  studioProjects,
  onProjectChange,
  onDeleted,
}: {
  project: VideoProjectDetail;
  studioProjects: StudioProjectListResult;
  onProjectChange: (project: VideoProjectDetail) => void;
  onDeleted: () => void;
}) {
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  const [brief, setBrief] = useState(project.brief);
  const [studioProjectId, setStudioProjectId] = useState(project.studioProjectId ?? '');
  const [narrationRequired, setNarrationRequired] = useState(project.narrationRequired);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function save() {
    if (!name.trim()) {
      setError('The project needs a name.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await api.patch<{ project: VideoProjectDetail }>(
        `/api/video-studio/projects/${project.id}`,
        {
          name: name.trim(),
          description: description.trim(),
          brief: brief.trim(),
          studioProjectId: studioProjectId || null,
          narrationRequired,
        },
      );
      onProjectChange(response.project);
      setNotice('Project details saved.');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Project details could not be saved.');
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(status: 'active' | 'archived') {
    setBusy(true);
    setError(null);
    try {
      const response = await api.patch<{ project: VideoProjectDetail }>(
        `/api/video-studio/projects/${project.id}`,
        { status },
      );
      onProjectChange(response.project);
      setNotice(status === 'archived' ? 'Project archived.' : 'Project restored.');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The status could not be changed.');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!confirmDelete) {
      setConfirmDelete(true);
      setNotice(
        'Press remove again to confirm. The project is soft-deleted; media stays in the library.',
      );
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.delete(`/api/video-studio/projects/${project.id}`);
      onDeleted();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The project could not be removed.');
      setBusy(false);
    }
  }

  return (
    <section className="ae-video-settings" aria-label="Project details">
      <div className="ae-section__head">
        <div>
          <h3 className="ae-section__title">Project details</h3>
          <p className="ae-muted">
            Details do not create a timeline version. Timeline changes are versioned only when
            saved.
          </p>
        </div>
        <span className="ae-pill ae-pill--neutral">{project.status}</span>
      </div>

      <div className="ae-video-settings__grid">
        <label className="ae-field">
          <span>Name</span>
          <input value={name} maxLength={120} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="ae-field">
          <span>Creative Studio source</span>
          <select
            value={studioProjectId}
            onChange={(event) => setStudioProjectId(event.target.value)}
          >
            <option value="">No Studio project</option>
            {studioProjects.items.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
        </label>
        <label className="ae-field ae-field--wide">
          <span>Description</span>
          <input
            value={description}
            maxLength={2000}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
        <label className="ae-field ae-field--wide">
          <span>Brief</span>
          <textarea
            rows={4}
            value={brief}
            maxLength={4000}
            onChange={(event) => setBrief(event.target.value)}
          />
        </label>
        <label className="ae-field ae-field--wide ae-field--inline">
          <input
            type="checkbox"
            checked={narrationRequired}
            onChange={(event) => setNarrationRequired(event.target.checked)}
          />
          <span>Require an accepted narration script before export</span>
        </label>
      </div>

      {error ? (
        <p className="ae-video-alert ae-video-alert--danger" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="ae-video-alert" role="status">
          {notice}
        </p>
      ) : null}

      <div className="ae-inline">
        <button
          type="button"
          className="ae-button ae-button--primary"
          onClick={() => void save()}
          disabled={busy}
        >
          Save details
        </button>
        <button
          type="button"
          className="ae-button ae-button--quiet"
          onClick={() => void setStatus(project.status === 'active' ? 'archived' : 'active')}
          disabled={busy}
        >
          {project.status === 'active' ? 'Archive project' : 'Restore project'}
        </button>
        <Link href={`/chat/${project.conversationId}`} className="ae-button ae-button--quiet">
          Open project chat
        </Link>
      </div>

      <div className="ae-video-settings__danger">
        <div>
          <h4 className="ae-section__title">Remove project</h4>
          <p className="ae-muted">
            Soft-deletes the project and hides its versions and export records. Source media and
            conversations remain in your library.
          </p>
        </div>
        <button
          type="button"
          className={`ae-button ae-button--sm ${confirmDelete ? 'ae-button--danger' : 'ae-button--quiet'}`}
          onClick={() => void remove()}
          disabled={busy}
        >
          {confirmDelete ? 'Remove project permanently' : 'Remove project'}
        </button>
      </div>
    </section>
  );
}
