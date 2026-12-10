'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';

import { StatusPill } from '@/components/ui/StatusPill';
import { ApiError, api } from '@/lib/client/api';
import type {
  GameLevel,
  GameProjectDetail,
  GameProjectDocument,
  GameStudioStatus,
} from '@/lib/modules/game/types';

import { AssetPanel } from './AssetPanel';
import { AssistantPanel } from './AssistantPanel';
import { BuildPanel } from './BuildPanel';
import { GamePreview } from './GamePreview';
import { LevelEditor } from './LevelEditor';
import { VersionsPanel } from './VersionsPanel';

type Tab = 'play' | 'levels' | 'game' | 'assets' | 'builds' | 'assistant' | 'versions';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'play', label: 'Play' },
  { id: 'levels', label: 'Levels' },
  { id: 'game', label: 'Game' },
  { id: 'assets', label: 'Assets' },
  { id: 'builds', label: 'Builds' },
  { id: 'assistant', label: 'Assistant' },
  { id: 'versions', label: 'Versions' },
];

export interface ThreeProjectOption {
  id: string;
  name: string;
  currentVersion: number;
  updatedAt: string;
}

function newLevel(source: GameLevel, index: number): GameLevel {
  const level = structuredClone(source);
  level.id = crypto.randomUUID();
  level.name = `Level ${index + 1}`;
  level.nextLevelId = null;
  level.entities = level.entities.filter((entity) => entity.kind === 'player');
  level.questions = [];
  return level;
}

export function GameStudioWorkspace({
  initial,
  status,
  threeProjects,
}: {
  initial: GameProjectDetail;
  status: GameStudioStatus;
  threeProjects: ThreeProjectOption[];
}) {
  const router = useRouter();
  const [project, setProject] = useState(initial);
  const [draft, setDraft] = useState<GameProjectDocument>(() => structuredClone(initial.project));
  const [levelId, setLevelId] = useState(initial.project.startLevelId);
  const [tab, setTab] = useState<Tab>('play');
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [removeLevel, setRemoveLevel] = useState(false);
  const [archive, setArchive] = useState(false);
  const [threeId, setThreeId] = useState(threeProjects[0]?.id ?? '');
  const dirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(project.project),
    [draft, project.project],
  );

  function accept(next: GameProjectDetail) {
    setProject(next);
    setDraft(structuredClone(next.project));
    if (!next.project.levels.some((level) => level.id === levelId)) {
      setLevelId(next.project.startLevelId);
    }
  }

  async function save() {
    if (saving || !dirty) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const result = await api.post<{ project: GameProjectDetail }>(
        `/api/game-studio/projects/${project.id}/versions`,
        { action: 'save', project: draft, expectedVersion: project.currentVersion },
      );
      accept(result.project);
      setNotice(`Saved version ${result.project.currentVersion}.`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The game could not be saved.');
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void save();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  async function duplicate() {
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<{ project: GameProjectDetail }>(
        `/api/game-studio/projects/${project.id}/duplicate`,
      );
      router.push(`/game-studio/${result.project.id}`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The game could not be duplicated.');
      setBusy(false);
    }
  }

  async function archiveProject() {
    setBusy(true);
    setError(null);
    try {
      await api.delete(`/api/game-studio/projects/${project.id}`);
      router.push('/game-studio');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The game could not be archived.');
      setBusy(false);
    }
  }

  function addLevel() {
    const source = draft.levels.find((level) => level.id === levelId) ?? draft.levels[0];
    if (!source) return;
    const level = newLevel(source, draft.levels.length);
    setDraft((current) => ({ ...current, levels: [...current.levels, level] }));
    setLevelId(level.id);
  }

  function confirmRemoveLevel() {
    const next = structuredClone(draft);
    if (next.levels.length <= 1) return;
    next.levels = next.levels.filter((level) => level.id !== levelId);
    for (const level of next.levels) {
      if (level.nextLevelId === levelId) level.nextLevelId = null;
    }
    if (next.startLevelId === levelId) next.startLevelId = next.levels[0]!.id;
    setDraft(next);
    setLevelId(next.startLevelId);
    setRemoveLevel(false);
  }

  function setStartLevel() {
    setDraft((current) => ({ ...current, startLevelId: levelId }));
  }

  async function importThree() {
    if (!threeId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await api.post<{ project: GameProjectDetail }>(
        `/api/game-studio/projects/${project.id}/three-scene`,
        { levelId, threeProjectId: threeId, expectedVersion: project.currentVersion },
      );
      accept(result.project);
      setNotice('Imported the 3D Studio scene into this level.');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The 3D scene could not be imported.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ae-game-workspace">
      <header className="ae-game-header">
        <div className="ae-game-header__identity">
          <Link href="/game-studio" className="ae-game-back">
            ← Games
          </Link>
          <div>
            <span className="ae-game-eyebrow">
              {draft.dimension.toUpperCase()} · {draft.genre}
            </span>
            <h1>{draft.title}</h1>
            <p>
              Version {project.currentVersion}
              {dirty ? ' · unsaved changes' : ' · saved'}
            </p>
          </div>
        </div>
        <div className="ae-game-header__actions">
          {dirty ? <StatusPill tone="warning">draft</StatusPill> : null}
          <button
            className="ae-button ae-button--primary"
            type="button"
            onClick={() => void save()}
            disabled={saving || !dirty}
          >
            {saving ? 'Saving…' : 'Save version'}
          </button>
          <button
            className="ae-button ae-button--quiet"
            type="button"
            onClick={() => void duplicate()}
            disabled={busy}
          >
            Duplicate
          </button>
          {archive ? (
            <span className="ae-game-inline">
              <button
                className="ae-button ae-button--sm ae-button--primary"
                type="button"
                onClick={() => void archiveProject()}
              >
                Confirm archive
              </button>
              <button
                className="ae-button ae-button--sm ae-button--quiet"
                type="button"
                onClick={() => setArchive(false)}
              >
                Cancel
              </button>
            </span>
          ) : (
            <button
              className="ae-button ae-button--quiet"
              type="button"
              onClick={() => setArchive(true)}
            >
              Archive
            </button>
          )}
        </div>
      </header>

      <nav className="ae-game-tabs" aria-label="Game Studio sections">
        {TABS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className={`ae-game-tab ${tab === entry.id ? 'is-active' : ''}`}
            aria-current={tab === entry.id ? 'page' : undefined}
            onClick={() => setTab(entry.id)}
          >
            {entry.label}
          </button>
        ))}
      </nav>

      {error ? (
        <p className="ae-game-error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="ae-game-notice" role="status">
          {notice}
        </p>
      ) : null}
      {removeLevel ? (
        <div className="ae-game-confirm">
          <span>Remove this level? Its entities will be deleted from the draft.</span>
          <button
            className="ae-button ae-button--sm ae-button--primary"
            type="button"
            onClick={confirmRemoveLevel}
          >
            Remove level
          </button>
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="button"
            onClick={() => setRemoveLevel(false)}
          >
            Cancel
          </button>
        </div>
      ) : null}

      {tab === 'play' ? (
        <div className="ae-game-play">
          <GamePreview projectId={project.id} version={project.currentVersion} />
          <aside className="ae-game-play__side">
            <section className="ae-game-panel">
              <span className="ae-game-eyebrow">This build</span>
              <h2>{project.name}</h2>
              <p>{project.description || project.brief || 'A private A E game.'}</p>
              <dl className="ae-game-detail-list">
                <div>
                  <dt>Levels</dt>
                  <dd>{project.metrics.levelCount}</dd>
                </div>
                <div>
                  <dt>Entities</dt>
                  <dd>{project.metrics.entityCount}</dd>
                </div>
                <div>
                  <dt>Collectibles</dt>
                  <dd>{project.metrics.collectibleCount}</dd>
                </div>
                <div>
                  <dt>Estimated triangles</dt>
                  <dd>{project.metrics.estimatedTriangles.toLocaleString()}</dd>
                </div>
              </dl>
              {dirty ? (
                <p className="ae-game-muted">
                  Preview shows saved version {project.currentVersion}. Save to update it.
                </p>
              ) : null}
              {project.metrics.warnings.length ? (
                <ul className="ae-game-warnings">
                  {project.metrics.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              ) : null}
            </section>
          </aside>
        </div>
      ) : null}

      {tab === 'levels' ? (
        <LevelEditor
          project={draft}
          levelId={levelId}
          onChange={setDraft}
          onSelectLevel={setLevelId}
          onAddLevel={addLevel}
          onRemoveLevel={() => setRemoveLevel(true)}
          onSetStart={setStartLevel}
        />
      ) : null}

      {tab === 'game' ? (
        <div className="ae-game-settings">
          <section className="ae-game-panel">
            <header className="ae-game-panel__head">
              <div>
                <span className="ae-game-eyebrow">Identity</span>
                <h2>Game settings</h2>
              </div>
            </header>
            <div className="ae-game-form-grid">
              <label className="ae-game-field ae-game-field--wide">
                <span>Title</span>
                <input
                  className="ae-input"
                  value={draft.title}
                  maxLength={120}
                  onChange={(event) =>
                    setDraft((current) => ({ ...current, title: event.target.value }))
                  }
                />
              </label>
              <label className="ae-game-field ae-game-field--wide">
                <span>Description</span>
                <textarea
                  className="ae-textarea"
                  rows={3}
                  value={draft.description}
                  maxLength={2000}
                  onChange={(event) =>
                    setDraft((current) => ({ ...current, description: event.target.value }))
                  }
                />
              </label>
              <label className="ae-game-field">
                <span>Genre</span>
                <select
                  className="ae-select"
                  value={draft.genre}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      genre: event.target.value as GameProjectDocument['genre'],
                    }))
                  }
                >
                  {[
                    'platformer',
                    'puzzle',
                    'arcade',
                    'exploration',
                    'racing',
                    'adventure',
                    'obstacle',
                    'educational',
                    'sandbox',
                    'strategy',
                    'sports',
                  ].map((genre) => (
                    <option key={genre} value={genre}>
                      {genre}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ae-game-field">
                <span>Dimension</span>
                <select
                  className="ae-select"
                  value={draft.dimension}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      dimension: event.target.value as GameProjectDocument['dimension'],
                    }))
                  }
                >
                  <option value="2d">2D</option>
                  <option value="3d">3D</option>
                </select>
              </label>
              <label className="ae-game-field">
                <span>Accent</span>
                <input
                  className="ae-input ae-game-color"
                  type="color"
                  value={draft.ui.accent}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      ui: { ...current.ui, accent: event.target.value },
                    }))
                  }
                />
              </label>
            </div>
          </section>

          <section className="ae-game-panel">
            <header className="ae-game-panel__head">
              <div>
                <span className="ae-game-eyebrow">Player</span>
                <h2>Movement and resilience</h2>
              </div>
            </header>
            <div className="ae-game-form-grid">
              {(
                [
                  ['speed', 'Speed', 0.1, 2000, 0.1],
                  ['jumpVelocity', 'Jump velocity', 0, 5000, 0.1],
                  ['gravity', 'Gravity', 0, 20000, 0.1],
                  ['health', 'Health', 1, 100, 1],
                ] as const
              ).map(([key, label, min, max, step]) => (
                <label className="ae-game-field" key={key}>
                  <span>{label}</span>
                  <input
                    className="ae-input"
                    type="number"
                    min={min}
                    max={max}
                    step={step}
                    value={draft.player[key]}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        player: { ...current.player, [key]: Number(event.target.value) },
                      }))
                    }
                  />
                </label>
              ))}
            </div>
          </section>

          <section className="ae-game-panel">
            <header className="ae-game-panel__head">
              <div>
                <span className="ae-game-eyebrow">3D Studio</span>
                <h2>Import a scene into this level</h2>
                <p className="ae-game-muted">
                  The scene is snapshotted at its exact saved version. The game never reads another
                  owner’s data.
                </p>
              </div>
            </header>
            {threeProjects.length === 0 ? (
              <p className="ae-game-muted">
                No saved 3D Studio projects. Create one in <Link href="/3d-studio">3D Studio</Link>.
              </p>
            ) : (
              <div className="ae-game-inline ae-game-inline--wrap">
                <select
                  className="ae-select"
                  value={threeId}
                  aria-label="Choose a 3D Studio project"
                  onChange={(event) => setThreeId(event.target.value)}
                >
                  {threeProjects.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.name} · v{entry.currentVersion}
                    </option>
                  ))}
                </select>
                <button
                  className="ae-button ae-button--primary"
                  type="button"
                  disabled={busy}
                  onClick={() => void importThree()}
                >
                  {busy ? 'Importing…' : 'Import into selected level'}
                </button>
              </div>
            )}
          </section>
        </div>
      ) : null}

      {tab === 'assets' ? <AssetPanel project={project} onChange={accept} /> : null}
      {tab === 'builds' ? <BuildPanel project={project} onChange={accept} /> : null}
      {tab === 'assistant' ? (
        <AssistantPanel project={project} status={status} onProject={accept} />
      ) : null}
      {tab === 'versions' ? <VersionsPanel project={project} onProject={accept} /> : null}
    </div>
  );
}
