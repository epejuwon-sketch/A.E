'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';

import { StatusPill } from '@/components/ui/StatusPill';
import { ApiError, api } from '@/lib/client/api';
import type { GameTemplateSummary } from '@/lib/modules/game/presets';
import type {
  GameProjectDetail,
  GameProjectListResult,
  GameProjectStatus,
  GameStudioStatus,
} from '@/lib/modules/game/types';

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
  templateId: 'platformer',
};

export function GameStudioLibrary({
  initial,
  templates,
  status,
}: {
  initial: GameProjectListResult;
  templates: GameTemplateSummary[];
  status: GameStudioStatus;
}) {
  const router = useRouter();
  const [projects, setProjects] = useState(initial);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<GameProjectStatus | 'all'>('active');
  const [sort, setSort] = useState<'updated' | 'created' | 'name'>('updated');
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ ...EMPTY });
  const [error, setError] = useState<string | null>(null);

  const selectedTemplate = useMemo(
    () => templates.find((template) => template.id === form.templateId) ?? templates[0],
    [form.templateId, templates],
  );

  async function load(nextQuery = query, nextFilter = filter, nextSort = sort) {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({
      status: nextFilter,
      sort: nextSort,
      limit: '48',
      offset: '0',
    });
    if (nextQuery.trim()) params.set('query', nextQuery.trim());
    try {
      setProjects(await api.get<GameProjectListResult>(`/api/game-studio/projects?${params}`));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The game library could not load.');
    } finally {
      setLoading(false);
    }
  }

  async function create() {
    if (!form.name.trim() || creating) return;
    setCreating(true);
    setError(null);
    try {
      const result = await api.post<{ project: GameProjectDetail }>('/api/game-studio/projects', {
        name: form.name.trim(),
        description: form.description.trim() || undefined,
        brief: form.brief.trim() || undefined,
        templateId: form.templateId,
      });
      router.push(`/game-studio/${result.project.id}`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The game could not be created.');
      setCreating(false);
    }
  }

  return (
    <div className="ae-game-library">
      <section className="ae-game-status" aria-label="Game Studio readiness">
        <div>
          <span className="ae-game-status__label">Storage</span>
          <StatusPill tone={status.storage.ready ? 'positive' : 'warning'}>
            {status.storage.ready ? 'ready' : 'unavailable'}
          </StatusPill>
        </div>
        <div>
          <span className="ae-game-status__label">Runtime</span>
          <StatusPill tone={status.runtime.bundleReady ? 'positive' : 'warning'}>
            {status.runtime.bundleReady ? `v${status.runtime.version}` : 'bundle missing'}
          </StatusPill>
        </div>
        <div>
          <span className="ae-game-status__label">Gemini</span>
          <StatusPill
            tone={
              status.provider.usable
                ? 'positive'
                : status.provider.state === 'unconfigured'
                  ? 'warning'
                  : 'neutral'
            }
          >
            {status.provider.state.replaceAll('_', ' ')}
          </StatusPill>
        </div>
        <div>
          <span className="ae-game-status__label">Projects</span>
          <strong>{status.projects}</strong>
        </div>
        <div>
          <span className="ae-game-status__label">Builds</span>
          <strong>{status.builds}</strong>
        </div>
      </section>

      <div className="ae-game-toolbar">
        <form
          className="ae-game-search"
          onSubmit={(event) => {
            event.preventDefault();
            void load();
          }}
        >
          <input
            className="ae-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search games"
            aria-label="Search games"
          />
          <button className="ae-button ae-button--sm" type="submit" disabled={loading}>
            Search
          </button>
        </form>
        <select
          className="ae-select"
          value={filter}
          aria-label="Filter by status"
          onChange={(event) => {
            const next = event.target.value as GameProjectStatus | 'all';
            setFilter(next);
            void load(query, next, sort);
          }}
        >
          <option value="active">Active</option>
          <option value="archived">Archived</option>
          <option value="all">All</option>
        </select>
        <select
          className="ae-select"
          value={sort}
          aria-label="Sort games"
          onChange={(event) => {
            const next = event.target.value as 'updated' | 'created' | 'name';
            setSort(next);
            void load(query, filter, next);
          }}
        >
          <option value="updated">Recently updated</option>
          <option value="created">Newest</option>
          <option value="name">Name</option>
        </select>
        <button
          className="ae-button ae-button--primary ae-button--sm"
          type="button"
          onClick={() => setOpen((value) => !value)}
        >
          {open ? 'Close' : 'New game'}
        </button>
      </div>

      {error ? (
        <p className="ae-game-error" role="alert">
          {error}
        </p>
      ) : null}

      {open ? (
        <section className="ae-game-create" aria-label="Create a game">
          <div className="ae-game-create__templates">
            {templates.map((template) => (
              <button
                key={template.id}
                type="button"
                className={`ae-game-template ${form.templateId === template.id ? 'is-selected' : ''}`}
                onClick={() => setForm((value) => ({ ...value, templateId: template.id }))}
              >
                <span
                  className="ae-game-template__accent"
                  style={{ background: template.accent }}
                />
                <span className="ae-game-template__name">{template.name}</span>
                <span className="ae-game-template__meta">
                  {template.dimension.toUpperCase()} · {template.genre}
                </span>
                <span className="ae-game-template__description">{template.description}</span>
              </button>
            ))}
          </div>
          <div className="ae-game-create__form">
            <label className="ae-game-field">
              <span>Name</span>
              <input
                className="ae-input"
                value={form.name}
                maxLength={120}
                onChange={(event) => setForm((value) => ({ ...value, name: event.target.value }))}
                placeholder={selectedTemplate?.name ?? 'Untitled game'}
              />
            </label>
            <label className="ae-game-field">
              <span>Description</span>
              <input
                className="ae-input"
                value={form.description}
                maxLength={2000}
                onChange={(event) =>
                  setForm((value) => ({ ...value, description: event.target.value }))
                }
                placeholder="What the player should feel"
              />
            </label>
            <label className="ae-game-field">
              <span>Brief</span>
              <textarea
                className="ae-textarea"
                value={form.brief}
                maxLength={4000}
                rows={4}
                onChange={(event) => setForm((value) => ({ ...value, brief: event.target.value }))}
                placeholder="Setting, objective, mechanics, tone"
              />
            </label>
            <button
              className="ae-button ae-button--primary"
              type="button"
              onClick={() => void create()}
              disabled={creating || !form.name.trim()}
            >
              {creating ? 'Creating…' : 'Create playable game'}
            </button>
          </div>
        </section>
      ) : null}

      {projects.items.length === 0 ? (
        <div className="ae-game-empty">
          <h2>No games yet</h2>
          <p>Start from a validated template, then shape levels, entities and objectives.</p>
          <button
            className="ae-button ae-button--primary"
            type="button"
            onClick={() => setOpen(true)}
          >
            Create the first game
          </button>
        </div>
      ) : (
        <div className="ae-game-grid">
          {projects.items.map((project) => (
            <Link key={project.id} href={`/game-studio/${project.id}`} className="ae-game-card">
              <div className="ae-game-card__top">
                <span className={`ae-game-card__dimension is-${project.dimension}`}>
                  {project.dimension.toUpperCase()}
                </span>
                <span className="ae-game-card__genre">{project.genre}</span>
              </div>
              <h2>{project.name}</h2>
              <p>{project.description || project.brief || 'A private A E game project.'}</p>
              <dl className="ae-game-card__stats">
                <div>
                  <dt>Levels</dt>
                  <dd>{project.levelCount}</dd>
                </div>
                <div>
                  <dt>Entities</dt>
                  <dd>{project.entityCount}</dd>
                </div>
                <div>
                  <dt>Builds</dt>
                  <dd>{project.buildCount}</dd>
                </div>
              </dl>
              <div className="ae-game-card__foot">
                <span>v{project.currentVersion}</span>
                <span>{date(project.updatedAt)}</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
