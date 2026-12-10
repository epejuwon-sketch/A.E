'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import { THREE_TEMPLATES } from '@/lib/modules/three/presets';
import type {
  ThreeProjectListResult,
  ThreeProjectStatus,
  ThreeProjectSummary,
  ThreeStudioStatus,
} from '@/lib/modules/three/types';

function date(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value));
}

export function ThreeLibrary({
  initial,
  status,
}: {
  initial: ThreeProjectListResult;
  status: ThreeStudioStatus;
}) {
  const router = useRouter();
  const [projects, setProjects] = useState(initial);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ThreeProjectStatus | 'all'>('active');
  const [sort, setSort] = useState<'updated' | 'created' | 'name'>('updated');
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    name: '',
    description: '',
    brief: '',
    templateId: 'vehicle',
  });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function load(nextQuery = query, nextFilter = filter, nextSort = sort) {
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
        await api.get<ThreeProjectListResult>(`/api/3d-studio/projects?${params.toString()}`),
      );
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The 3D projects could not load.');
    } finally {
      setLoading(false);
    }
  }

  async function createProject() {
    if (!form.name.trim()) {
      setError('Name the 3D project before creating it.');
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const response = await api.post<{ project: ThreeProjectSummary }>('/api/3d-studio/projects', {
        name: form.name.trim(),
        description: form.description.trim(),
        brief: form.brief.trim(),
        templateId: form.templateId,
      });
      router.push(`/3d-studio/${response.project.id}`);
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'The 3D project could not be created.',
      );
    } finally {
      setCreating(false);
    }
  }

  async function archive(project: ThreeProjectSummary) {
    setBusyId(project.id);
    setError(null);
    setNotice(null);
    try {
      await api.patch(`/api/3d-studio/projects/${project.id}`, {
        status: project.status === 'active' ? 'archived' : 'active',
      });
      await load();
      setNotice(
        project.status === 'active'
          ? `${project.name} archived.`
          : `${project.name} restored to active projects.`,
      );
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The project could not be updated.');
    } finally {
      setBusyId(null);
    }
  }

  async function remove(project: ThreeProjectSummary) {
    if (
      !window.confirm(`Delete ${project.name}? Versions remain in storage until retention cleanup.`)
    ) {
      return;
    }
    setBusyId(project.id);
    setError(null);
    setNotice(null);
    try {
      await api.delete(`/api/3d-studio/projects/${project.id}`);
      await load();
      setNotice(`${project.name} deleted.`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The project could not be deleted.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="ae-three-library">
      <section className="ae-three-hero">
        <div>
          <p className="ae-three-hero__eyebrow">A E · 3D Studio</p>
          <h1>Build worlds in the browser.</h1>
          <p className="ae-three-hero__copy">
            Procedural models, environments, animations and interactive game assets. Geometry is
            rendered with Three.js WebGL in your browser; scenes, versions and exports stay in your
            private workspace.
          </p>
          <div className="ae-three-hero__actions">
            <button type="button" className="ae-button" onClick={() => setOpen((value) => !value)}>
              {open ? 'Close creator' : 'New 3D project'}
            </button>
            <Link href="/media" className="ae-button ae-button--quiet">
              Open media library
            </Link>
          </div>
        </div>
        <dl className="ae-three-hero__status">
          <div>
            <dt>Engine</dt>
            <dd>
              {status.engine.library} {status.engine.version}
            </dd>
          </div>
          <div>
            <dt>Render path</dt>
            <dd>Browser WebGL</dd>
          </div>
          <div>
            <dt>Gemini</dt>
            <dd>
              {status.provider.usable ? 'verified' : status.provider.state.replaceAll('_', ' ')}
            </dd>
          </div>
          <div>
            <dt>Scene limit</dt>
            <dd>{status.limits.maxTriangles.toLocaleString()} triangles</dd>
          </div>
        </dl>
      </section>

      {open ? (
        <section className="ae-three-creator" aria-label="Create a 3D project">
          <div className="ae-three-creator__form">
            <h2>Start a scene</h2>
            <label className="ae-three-field">
              <span>Project name</span>
              <input
                value={form.name}
                maxLength={120}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                placeholder="Silver GT"
              />
            </label>
            <label className="ae-three-field">
              <span>Description</span>
              <input
                value={form.description}
                maxLength={2_000}
                onChange={(event) => setForm({ ...form, description: event.target.value })}
                placeholder="A detailed sports car for a racing prototype."
              />
            </label>
            <label className="ae-three-field">
              <span>Brief</span>
              <textarea
                rows={3}
                value={form.brief}
                maxLength={4_000}
                onChange={(event) => setForm({ ...form, brief: event.target.value })}
                placeholder="Brushed silver body, carbon details, studio lighting."
              />
            </label>
            <button
              type="button"
              className="ae-button"
              onClick={() => void createProject()}
              disabled={creating}
            >
              {creating ? 'Building scene…' : 'Create project'}
            </button>
          </div>
          <div className="ae-three-template-grid" role="radiogroup" aria-label="3D template">
            {THREE_TEMPLATES.map((template) => (
              <button
                key={template.id}
                type="button"
                className={`ae-three-template${form.templateId === template.id ? ' is-active' : ''}`}
                onClick={() => setForm({ ...form, templateId: template.id })}
                aria-pressed={form.templateId === template.id}
              >
                <span
                  className={`ae-three-template__art ae-three-template__art--${template.id}`}
                  aria-hidden="true"
                />
                <strong>{template.name}</strong>
                <span>{template.description}</span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <section className="ae-three-projects">
        <div className="ae-three-projects__head">
          <div>
            <p className="ae-three-panel__eyebrow">Workspace</p>
            <h2>3D projects</h2>
          </div>
          <div className="ae-three-toolbar">
            <label className="ae-three-search">
              <span className="sr-only">Search 3D projects</span>
              <input
                type="search"
                value={query}
                placeholder="Search scenes"
                onChange={(event) => {
                  setQuery(event.target.value);
                  void load(event.target.value);
                }}
              />
            </label>
            <select
              aria-label="Filter projects"
              value={filter}
              onChange={(event) => {
                const next = event.target.value as ThreeProjectStatus | 'all';
                setFilter(next);
                void load(query, next);
              }}
            >
              <option value="active">Active</option>
              <option value="archived">Archived</option>
              <option value="all">All</option>
            </select>
            <select
              aria-label="Sort projects"
              value={sort}
              onChange={(event) => {
                const next = event.target.value as 'updated' | 'created' | 'name';
                setSort(next);
                void load(query, filter, next);
              }}
            >
              <option value="updated">Updated</option>
              <option value="created">Created</option>
              <option value="name">Name</option>
            </select>
          </div>
        </div>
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
        {loading ? <p className="ae-three-empty">Loading projects…</p> : null}
        {!loading && projects.items.length === 0 ? (
          <div className="ae-three-empty-state">
            <h3>No 3D projects yet</h3>
            <p>
              Create a vehicle, an environment, an animated object or an interactive game scene.
            </p>
            <button type="button" className="ae-button" onClick={() => setOpen(true)}>
              Create the first project
            </button>
          </div>
        ) : (
          <ul className="ae-three-project-grid">
            {projects.items.map((project) => (
              <li key={project.id} className="ae-three-project-card">
                <Link href={`/3d-studio/${project.id}`} className="ae-three-project-card__link">
                  <div className="ae-three-project-card__art" aria-hidden="true">
                    <span>{project.objectCount}</span>
                    <small>objects</small>
                  </div>
                  <div className="ae-three-project-card__body">
                    <h3>{project.name}</h3>
                    <p>{project.description || project.brief || 'Procedural 3D scene'}</p>
                    <dl>
                      <div>
                        <dt>Version</dt>
                        <dd>{project.currentVersion}</dd>
                      </div>
                      <div>
                        <dt>Materials</dt>
                        <dd>{project.materialCount}</dd>
                      </div>
                      <div>
                        <dt>Animations</dt>
                        <dd>{project.animationCount}</dd>
                      </div>
                      <div>
                        <dt>Updated</dt>
                        <dd>{date(project.updatedAt)}</dd>
                      </div>
                    </dl>
                  </div>
                </Link>
                <div className="ae-three-project-card__actions">
                  <button
                    type="button"
                    className="ae-button ae-button--sm ae-button--quiet"
                    onClick={() => void archive(project)}
                    disabled={busyId === project.id}
                  >
                    {project.status === 'active' ? 'Archive' : 'Restore'}
                  </button>
                  <button
                    type="button"
                    className="ae-button ae-button--sm ae-button--danger"
                    onClick={() => void remove(project)}
                    disabled={busyId === project.id}
                  >
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
