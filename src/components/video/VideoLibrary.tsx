'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { StatusPill } from '@/components/ui/StatusPill';
import { ApiError, api } from '@/lib/client/api';
import type { MediaListResult } from '@/lib/modules/multimodal';
import type { StudioProjectListResult } from '@/lib/modules/studio/types';
import { VIDEO_TEMPLATES, videoTemplate } from '@/lib/modules/video/presets';
import type {
  VideoProjectListResult,
  VideoProjectStatus,
  VideoProjectSummary,
  VideoStudioStatus,
} from '@/lib/modules/video/types';

function duration(value: number): string {
  const total = Math.max(0, Math.round(value));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function date(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value));
}

const EMPTY = {
  name: '',
  description: '',
  brief: '',
  templateId: 'short-social',
  width: 1280,
  height: 720,
  fps: 30,
  studioProjectId: '',
};

export function VideoLibrary({
  initial,
  status,
  studioProjects,
  recentMedia,
}: {
  initial: VideoProjectListResult;
  status: VideoStudioStatus;
  studioProjects: StudioProjectListResult;
  recentMedia: MediaListResult;
}) {
  const router = useRouter();
  const [projects, setProjects] = useState(initial);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<VideoProjectStatus | 'all'>('active');
  const [sort, setSort] = useState<'updated' | 'created' | 'name'>('updated');
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ ...EMPTY });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function loadProjects(nextQuery = query, nextFilter = filter, nextSort = sort) {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({
      status: nextFilter,
      sort: nextSort,
      limit: String(initial.limit || 24),
      offset: '0',
    });
    if (nextQuery.trim()) params.set('query', nextQuery.trim());
    try {
      setProjects(
        await api.get<VideoProjectListResult>(`/api/video-studio/projects?${params.toString()}`),
      );
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The video projects could not load.');
    } finally {
      setLoading(false);
    }
  }

  async function loadMore() {
    setLoadingMore(true);
    setError(null);
    const params = new URLSearchParams({
      status: filter,
      sort,
      limit: String(initial.limit || 24),
      offset: String(projects.items.length),
    });
    if (query.trim()) params.set('query', query.trim());
    try {
      const next = await api.get<VideoProjectListResult>(
        `/api/video-studio/projects?${params.toString()}`,
      );
      setProjects((current) => ({
        ...next,
        items: [...current.items, ...next.items],
      }));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'More videos could not load.');
    } finally {
      setLoadingMore(false);
    }
  }

  async function createProject() {
    if (!form.name.trim()) {
      setError('Name the video before creating it.');
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const response = await api.post<{ project: VideoProjectSummary }>(
        '/api/video-studio/projects',
        {
          name: form.name.trim(),
          description: form.description.trim() || undefined,
          brief: form.brief.trim() || undefined,
          templateId: form.templateId,
          ...(form.templateId === 'custom'
            ? { width: form.width, height: form.height, fps: form.fps }
            : {}),
          studioProjectId: form.studioProjectId || null,
        },
      );
      setOpen(false);
      setForm({ ...EMPTY });
      router.push(`/video-studio/${response.project.id}`);
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'The video project could not be created.',
      );
    } finally {
      setCreating(false);
    }
  }

  async function toggleArchive(project: VideoProjectSummary) {
    setBusyId(project.id);
    setError(null);
    try {
      const next: VideoProjectStatus = project.status === 'active' ? 'archived' : 'active';
      const response = await api.patch<{ project: VideoProjectSummary }>(
        `/api/video-studio/projects/${project.id}`,
        { status: next },
      );
      setProjects((current) => ({
        ...current,
        items:
          filter === 'all'
            ? current.items.map((item) => (item.id === project.id ? response.project : item))
            : current.items.filter((item) => item.id !== project.id),
        counts: {
          active: current.counts.active + (next === 'active' ? 1 : -1),
          archived: current.counts.archived + (next === 'archived' ? 1 : -1),
        },
      }));
      setNotice(next === 'archived' ? 'Video archived.' : 'Video restored.');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The status could not be changed.');
    } finally {
      setBusyId(null);
    }
  }

  const template = videoTemplate(form.templateId);

  return (
    <div className="ae-studio ae-video-library">
      <section className="ae-studio__status" aria-label="Video Studio status">
        <div>
          <span className="ae-stat-label">Active</span>
          <span className="ae-studio__stat">{status.counts.projects}</span>
        </div>
        <div>
          <span className="ae-stat-label">Archived</span>
          <span className="ae-studio__stat">{status.counts.archivedProjects}</span>
        </div>
        <div>
          <span className="ae-stat-label">Versions</span>
          <span className="ae-studio__stat">{status.counts.versions}</span>
        </div>
        <div className="ae-studio__status-detail">
          <StatusPill tone="neutral">browser preview</StatusPill>
          <p>{status.preview.detail}</p>
        </div>
      </section>

      <section className="ae-studio__breaker">
        <div>
          <p className="ae-eyebrow">Production</p>
          <h2 className="ae-section__title">Video projects</h2>
          <p className="ae-muted">
            Timelines, motion and export provenance are versioned. Server-side rendering is not
            installed, so preview and export run in the browser.
          </p>
        </div>
        <button
          type="button"
          className="ae-button ae-button--primary"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
        >
          {open ? 'Close setup' : 'New video project'}
        </button>
      </section>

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

      {open ? (
        <section className="ae-studio__create ae-card" aria-label="Create a video project">
          <h2 className="ae-section__title">Create a video</h2>
          <div className="ae-video-create-grid">
            <label className="ae-field">
              <span>Name</span>
              <input
                value={form.name}
                maxLength={120}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                placeholder="A quiet product reveal"
              />
            </label>
            <label className="ae-field">
              <span>Template</span>
              <select
                value={form.templateId}
                onChange={(event) => setForm({ ...form, templateId: event.target.value })}
              >
                {VIDEO_TEMPLATES.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name} · {entry.width}×{entry.height}
                  </option>
                ))}
              </select>
            </label>
            {form.templateId === 'custom' ? (
              <>
                <label className="ae-field">
                  <span>Width</span>
                  <input
                    type="number"
                    min={128}
                    max={3840}
                    step={2}
                    value={form.width}
                    onChange={(event) =>
                      setForm({ ...form, width: Number(event.target.value) || 1280 })
                    }
                  />
                </label>
                <label className="ae-field">
                  <span>Height</span>
                  <input
                    type="number"
                    min={128}
                    max={3840}
                    step={2}
                    value={form.height}
                    onChange={(event) =>
                      setForm({ ...form, height: Number(event.target.value) || 720 })
                    }
                  />
                </label>
                <label className="ae-field">
                  <span>Frame rate</span>
                  <select
                    value={form.fps}
                    onChange={(event) => setForm({ ...form, fps: Number(event.target.value) })}
                  >
                    <option value={24}>24 fps</option>
                    <option value={25}>25 fps</option>
                    <option value={30}>30 fps</option>
                    <option value={60}>60 fps</option>
                  </select>
                </label>
              </>
            ) : null}
            <label className="ae-field">
              <span>Creative Studio source</span>
              <select
                value={form.studioProjectId}
                onChange={(event) => setForm({ ...form, studioProjectId: event.target.value })}
              >
                <option value="">No Studio project</option>
                {studioProjects.items.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="ae-field ae-field--wide">
              <span>Description</span>
              <input
                value={form.description}
                maxLength={2000}
                onChange={(event) => setForm({ ...form, description: event.target.value })}
              />
            </label>
            <label className="ae-field ae-field--wide">
              <span>Brief</span>
              <textarea
                rows={3}
                value={form.brief}
                maxLength={4000}
                onChange={(event) => setForm({ ...form, brief: event.target.value })}
              />
            </label>
          </div>
          <div className="ae-video-create__foot">
            <p className="ae-muted">
              {template.description}{' '}
              {form.studioProjectId
                ? 'Studio images and exports become read-only media sources.'
                : ''}
            </p>
            <button
              type="button"
              className="ae-button ae-button--primary"
              onClick={() => void createProject()}
              disabled={creating}
            >
              {creating ? 'Creating…' : 'Create video'}
            </button>
          </div>
        </section>
      ) : null}

      <section className="ae-studio__section">
        <div className="ae-section__head">
          <div>
            <h2 className="ae-section__title">Your videos</h2>
            <p className="ae-muted">
              {projects.total} {projects.total === 1 ? 'project' : 'projects'} in this view.
            </p>
          </div>
          <div className="ae-video-filters">
            <input
              type="search"
              className="ae-input"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search videos"
              aria-label="Search videos"
            />
            <select
              className="ae-input"
              value={filter}
              aria-label="Filter by status"
              onChange={(event) => {
                const value = event.target.value as VideoProjectStatus | 'all';
                setFilter(value);
                void loadProjects(query, value, sort);
              }}
            >
              <option value="active">Active</option>
              <option value="archived">Archived</option>
              <option value="all">All</option>
            </select>
            <select
              className="ae-input"
              value={sort}
              aria-label="Sort videos"
              onChange={(event) => {
                const value = event.target.value as 'updated' | 'created' | 'name';
                setSort(value);
                void loadProjects(query, filter, value);
              }}
            >
              <option value="updated">Recently updated</option>
              <option value="created">Newest</option>
              <option value="name">Name</option>
            </select>
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--quiet"
              onClick={() => void loadProjects()}
              disabled={loading}
            >
              {loading ? 'Loading…' : 'Apply'}
            </button>
          </div>
        </div>

        {projects.items.length === 0 ? (
          <div className="ae-empty">
            <p className="ae-empty__title">No videos in this view.</p>
            <p className="ae-muted">Create a project, or link a Studio composition as a source.</p>
          </div>
        ) : (
          <ul className="ae-studio__projects" aria-label="Video projects">
            {projects.items.map((project) => (
              <li key={project.id} className="ae-studio-project ae-card">
                <div className="ae-studio-project__head">
                  <StatusPill tone={project.status === 'active' ? 'positive' : 'neutral'}>
                    {project.status}
                  </StatusPill>
                  <span className="ae-muted ae-text-xs">
                    {project.width}×{project.height} · {project.fps} fps
                  </span>
                </div>
                <h3 className="ae-card__title">
                  <Link href={`/video-studio/${project.id}`}>{project.name}</Link>
                </h3>
                <p className="ae-muted ae-video-project__description">
                  {project.description || 'No description yet.'}
                </p>
                <dl className="ae-studio-project__metrics">
                  <div>
                    <dt>Duration</dt>
                    <dd>{duration(project.durationSeconds)}</dd>
                  </div>
                  <div>
                    <dt>Scenes</dt>
                    <dd>{project.sceneCount}</dd>
                  </div>
                  <div>
                    <dt>Version</dt>
                    <dd>{project.currentVersion}</dd>
                  </div>
                  <div>
                    <dt>Exports</dt>
                    <dd>{project.exportCount}</dd>
                  </div>
                </dl>
                <div className="ae-video-project__foot">
                  <span className="ae-muted ae-text-xs">{date(project.updatedAt)}</span>
                  <button
                    type="button"
                    className="ae-button ae-button--sm ae-button--quiet"
                    onClick={() => void toggleArchive(project)}
                    disabled={busyId === project.id}
                  >
                    {project.status === 'active' ? 'Archive' : 'Restore'}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {projects.items.length < projects.total ? (
          <div className="ae-video-load-more">
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--quiet"
              onClick={() => void loadMore()}
              disabled={loadingMore}
            >
              {loadingMore ? 'Loading…' : `Load more (${projects.total - projects.items.length})`}
            </button>
          </div>
        ) : null}
      </section>

      {recentMedia.items.length > 0 ? (
        <section className="ae-studio__section">
          <div className="ae-section__head">
            <div>
              <h2 className="ae-section__title">Recent source media</h2>
              <p className="ae-muted">Recent images from your private media library.</p>
            </div>
            <Link href="/media" className="ae-button ae-button--sm ae-button--quiet">
              Media Library
            </Link>
          </div>
          <ul className="ae-studio__recent">
            {recentMedia.items.slice(0, 8).map((asset) => (
              <li key={asset.id}>
                <img src={asset.url} alt={asset.name} loading="lazy" />
                <span>{asset.name}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
