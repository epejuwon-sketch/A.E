'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { StatusPill } from '@/components/ui/StatusPill';
import { ApiError, api } from '@/lib/client/api';
import type { MediaListResult } from '@/lib/modules/multimodal';
import type {
  StudioBrandKit,
  StudioProjectListResult,
  StudioProjectStatus,
  StudioProjectSummary,
  StudioStatus,
} from '@/lib/modules/studio/types';

import { BrandKitManager } from './BrandKitManager';

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value));
}

interface CreateState {
  name: string;
  description: string;
  brief: string;
  brandKitId: string;
}

const EMPTY_CREATE: CreateState = { name: '', description: '', brief: '', brandKitId: '' };

export function StudioLibrary({
  initial,
  brandKits: initialBrandKits,
  status: initialStatus,
  recentMedia,
}: {
  initial: StudioProjectListResult;
  brandKits: StudioBrandKit[];
  status: StudioStatus;
  recentMedia: MediaListResult;
}) {
  const router = useRouter();
  const [projects, setProjects] = useState(initial);
  const [status, setStatus] = useState(initialStatus);
  const [brandKits, setBrandKits] = useState(initialBrandKits);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<StudioProjectStatus | 'all'>('active');
  const [sort, setSort] = useState<'updated' | 'created' | 'name'>('updated');
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<CreateState>({ ...EMPTY_CREATE });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function loadProjects(nextQuery = query, nextFilter = filter, nextSort = sort, offset = 0) {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({
      status: nextFilter,
      sort: nextSort,
      limit: String(initial.limit || 24),
      offset: String(offset),
    });
    if (nextQuery.trim()) params.set('query', nextQuery.trim());
    try {
      const next = await api.get<StudioProjectListResult>(
        `/api/studio/projects?${params.toString()}`,
      );
      setProjects(next);
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'The Studio projects could not be loaded.',
      );
    } finally {
      setLoading(false);
    }
  }

  async function createProject() {
    if (!createForm.name.trim()) {
      setError('Name the project before creating it.');
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const response = await api.post<{ project: StudioProjectSummary }>('/api/studio/projects', {
        name: createForm.name.trim(),
        description: createForm.description.trim() || undefined,
        brief: createForm.brief.trim() || undefined,
        brandKitId: createForm.brandKitId || null,
      });
      setProjects((current) => ({
        ...current,
        items: [response.project, ...current.items],
        total: current.total + 1,
      }));
      setStatus((current) => ({ ...current, projects: current.projects + 1 }));
      setCreateOpen(false);
      setCreateForm({ ...EMPTY_CREATE });
      router.push(`/studio/${response.project.id}`);
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'The Studio project could not be created.',
      );
    } finally {
      setCreating(false);
    }
  }

  function replaceProject(project: StudioProjectSummary) {
    setProjects((current) => ({
      ...current,
      items: current.items.map((item) => (item.id === project.id ? project : item)),
    }));
  }

  async function toggleArchive(project: StudioProjectSummary) {
    setBusyId(project.id);
    setError(null);
    try {
      const nextStatus: StudioProjectStatus = project.status === 'active' ? 'archived' : 'active';
      const response = await api.patch<{ project: StudioProjectSummary }>(
        `/api/studio/projects/${project.id}`,
        { status: nextStatus },
      );
      replaceProject(response.project);
      setStatus((current) => ({
        ...current,
        archivedProjects: current.archivedProjects + (nextStatus === 'archived' ? 1 : -1),
      }));
      setNotice(nextStatus === 'archived' ? 'Project archived.' : 'Project restored.');
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'The project status could not be changed.',
      );
    } finally {
      setBusyId(null);
    }
  }

  async function deleteProject(project: StudioProjectSummary) {
    setBusyId(project.id);
    setError(null);
    try {
      await api.delete(`/api/studio/projects/${project.id}`);
      setProjects((current) => ({
        ...current,
        items: current.items.filter((item) => item.id !== project.id),
        total: Math.max(0, current.total - 1),
      }));
      setStatus((current) => ({
        ...current,
        projects: Math.max(0, current.projects - 1),
        archivedProjects:
          project.status === 'archived'
            ? Math.max(0, current.archivedProjects - 1)
            : current.archivedProjects,
      }));
      setConfirmDeleteId(null);
      setNotice('Project removed from Studio. Its media remains in your library.');
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'The Studio project could not be deleted.',
      );
    } finally {
      setBusyId(null);
    }
  }

  const hasPrevious = projects.offset > 0;
  const hasNext = projects.offset + projects.items.length < projects.total;

  return (
    <div className="ae-studio">
      <header className="ae-studio__hero">
        <div>
          <p className="ae-eyebrow">Creative intelligence</p>
          <p className="ae-lede">
            Move from a private brief to a real composition. Generated images, your uploads and
            reusable assets stay under your ownership and control.
          </p>
        </div>
        <button type="button" className="ae-button" onClick={() => setCreateOpen(true)}>
          New Studio project
        </button>
      </header>

      <section className="ae-studio__status" aria-label="Studio status">
        <div>
          <span className="ae-studio__stat">{status.projects}</span>
          <span className="ae-fineprint">projects</span>
        </div>
        <div>
          <span className="ae-studio__stat">{status.compositions}</span>
          <span className="ae-fineprint">compositions</span>
        </div>
        <div>
          <span className="ae-studio__stat">{status.exports}</span>
          <span className="ae-fineprint">verified exports</span>
        </div>
        <div className="ae-studio__status-detail">
          <StatusPill tone="positive">owner only</StatusPill>
          <span className="ae-fineprint">{status.editor.detail}</span>
        </div>
      </section>

      {error ? (
        <p className="ae-form-error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="ae-form-success" role="status">
          {notice}
        </p>
      ) : null}

      {createOpen ? (
        <section className="ae-card ae-studio__create" aria-labelledby="studio-create-title">
          <div className="ae-card__head">
            <div>
              <h2 className="ae-card__title" id="studio-create-title">
                Start a project
              </h2>
              <p className="ae-fineprint">
                A private conversation is created alongside the project. There is no fabricated
                provider status or automatic external action.
              </p>
            </div>
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--quiet"
              onClick={() => setCreateOpen(false)}
            >
              Close
            </button>
          </div>
          <div className="ae-form__grid">
            <label className="ae-field">
              <span>Project name</span>
              <input
                value={createForm.name}
                maxLength={120}
                onChange={(event) => setCreateForm({ ...createForm, name: event.target.value })}
                placeholder="Launch campaign"
              />
            </label>
            <label className="ae-field">
              <span>Brand kit</span>
              <select
                value={createForm.brandKitId}
                onChange={(event) =>
                  setCreateForm({ ...createForm, brandKitId: event.target.value })
                }
              >
                <option value="">No brand kit</option>
                {brandKits.map((kit) => (
                  <option key={kit.id} value={kit.id}>
                    {kit.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="ae-field ae-field--wide">
              <span>Short description</span>
              <input
                value={createForm.description}
                maxLength={2_000}
                onChange={(event) =>
                  setCreateForm({ ...createForm, description: event.target.value })
                }
                placeholder="What this visual work is for"
              />
            </label>
            <label className="ae-field ae-field--wide">
              <span>Private brief</span>
              <textarea
                value={createForm.brief}
                maxLength={4_000}
                rows={4}
                onChange={(event) => setCreateForm({ ...createForm, brief: event.target.value })}
                placeholder="Audience, message, constraints and what should not be claimed."
              />
            </label>
          </div>
          <div className="ae-card__footer">
            <button
              type="button"
              className="ae-button"
              onClick={() => void createProject()}
              disabled={creating}
            >
              {creating ? 'Creating…' : 'Create and open project'}
            </button>
            <button
              type="button"
              className="ae-button ae-button--quiet"
              onClick={() => setCreateForm({ ...EMPTY_CREATE })}
              disabled={creating}
            >
              Clear
            </button>
          </div>
        </section>
      ) : null}

      <section className="ae-studio__section" aria-labelledby="studio-projects-title">
        <div className="ae-section__head">
          <div>
            <h2 className="ae-section__title" id="studio-projects-title">
              Projects
            </h2>
            <p className="ae-fineprint">{projects.total} visible in this view.</p>
          </div>
          <div className="ae-jobs__filters">
            <label className="ae-field">
              <span>Search</span>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void loadProjects();
                }}
                placeholder="Project name"
              />
            </label>
            <label className="ae-field">
              <span>Status</span>
              <select
                value={filter}
                onChange={(event) => {
                  const next = event.target.value as StudioProjectStatus | 'all';
                  setFilter(next);
                  void loadProjects(query, next, sort);
                }}
              >
                <option value="active">Active</option>
                <option value="archived">Archived</option>
                <option value="all">All</option>
              </select>
            </label>
            <label className="ae-field">
              <span>Sort</span>
              <select
                value={sort}
                onChange={(event) => {
                  const next = event.target.value as typeof sort;
                  setSort(next);
                  void loadProjects(query, filter, next);
                }}
              >
                <option value="updated">Recently updated</option>
                <option value="created">Newest</option>
                <option value="name">Name</option>
              </select>
            </label>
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
            <span className="ae-empty__mark" aria-hidden="true" />
            <p className="ae-empty__title">No projects in this view</p>
            <p className="ae-empty__body">
              Create a project for a campaign, identity, presentation or reusable visual system.
            </p>
          </div>
        ) : (
          <ul className="ae-studio__projects">
            {projects.items.map((project) => (
              <li key={project.id} className="ae-card ae-studio-project">
                <div className="ae-studio-project__head">
                  <StatusPill tone={project.status === 'active' ? 'positive' : 'neutral'}>
                    {project.status}
                  </StatusPill>
                  <span className="ae-fineprint">{formatDate(project.updatedAt)}</span>
                </div>
                <h3 className="ae-card__title">
                  <Link href={`/studio/${project.id}`}>{project.name}</Link>
                </h3>
                {project.description ? (
                  <p className="ae-card__body">{project.description}</p>
                ) : (
                  <p className="ae-fineprint">No description supplied.</p>
                )}
                <dl className="ae-studio-project__metrics">
                  <div>
                    <dt>Compositions</dt>
                    <dd>{project.compositionCount}</dd>
                  </div>
                  <div>
                    <dt>Assets</dt>
                    <dd>{project.assetCount}</dd>
                  </div>
                </dl>
                <div className="ae-inline">
                  <Link className="ae-button ae-button--sm" href={`/studio/${project.id}`}>
                    Open workspace
                  </Link>
                  <button
                    type="button"
                    className="ae-button ae-button--sm ae-button--quiet"
                    onClick={() => void toggleArchive(project)}
                    disabled={busyId === project.id}
                  >
                    {project.status === 'active' ? 'Archive' : 'Restore'}
                  </button>
                  <button
                    type="button"
                    className="ae-button ae-button--sm ae-button--danger"
                    onClick={() => setConfirmDeleteId(project.id)}
                    disabled={busyId === project.id}
                  >
                    Delete
                  </button>
                </div>
                {confirmDeleteId === project.id ? (
                  <div className="ae-inline">
                    <StatusPill tone="warning">Remove project?</StatusPill>
                    <button
                      type="button"
                      className="ae-button ae-button--sm ae-button--danger"
                      onClick={() => void deleteProject(project)}
                      disabled={busyId === project.id}
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      className="ae-button ae-button--sm ae-button--quiet"
                      onClick={() => setConfirmDeleteId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {hasPrevious || hasNext ? (
          <div className="ae-pagination">
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--quiet"
              disabled={!hasPrevious || loading}
              onClick={() =>
                void loadProjects(query, filter, sort, projects.offset - projects.limit)
              }
            >
              Previous
            </button>
            <span className="ae-fineprint">
              {projects.offset + 1}–{projects.offset + projects.items.length} of {projects.total}
            </span>
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--quiet"
              disabled={!hasNext || loading}
              onClick={() =>
                void loadProjects(query, filter, sort, projects.offset + projects.limit)
              }
            >
              Next
            </button>
          </div>
        ) : null}
      </section>

      <section className="ae-studio__section" aria-labelledby="studio-brand-title">
        <div className="ae-section__head">
          <div>
            <h2 className="ae-section__title" id="studio-brand-title">
              Brand kits
            </h2>
            <p className="ae-fineprint">
              Reusable owner-defined colours, typography and layout preferences.
            </p>
          </div>
        </div>
        <BrandKitManager initial={brandKits} />
        {brandKits.length > 0 ? (
          <button
            type="button"
            className="ae-button ae-button--sm ae-button--quiet"
            onClick={() => {
              void api
                .get<{ brandKits: StudioBrandKit[] }>('/api/studio/brand-kits')
                .then((response) => setBrandKits(response.brandKits))
                .catch(() => undefined);
            }}
          >
            Refresh kits
          </button>
        ) : null}
      </section>

      <section className="ae-studio__section" aria-labelledby="studio-recent-title">
        <div className="ae-section__head">
          <div>
            <h2 className="ae-section__title" id="studio-recent-title">
              Recent media
            </h2>
            <p className="ae-fineprint">
              Existing images can be reused in any project. Nothing is copied until a composition
              references the asset.
            </p>
          </div>
          <Link className="ae-button ae-button--sm ae-button--quiet" href="/media">
            Open Media Library
          </Link>
        </div>
        {recentMedia.items.length === 0 ? (
          <div className="ae-empty">
            <span className="ae-empty__mark" aria-hidden="true" />
            <p className="ae-empty__title">No images yet</p>
            <p className="ae-empty__body">
              Upload an image in Chat or generate one after Gemini image generation is verified.
            </p>
          </div>
        ) : (
          <ul className="ae-studio__recent">
            {recentMedia.items.slice(0, 8).map((asset) => (
              <li key={asset.id}>
                <img src={asset.url} alt={asset.name} loading="lazy" />
                <span>{asset.name}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
