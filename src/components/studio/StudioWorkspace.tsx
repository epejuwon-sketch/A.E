'use client';

import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';

import { StatusPill } from '@/components/ui/StatusPill';
import { ApiError, api } from '@/lib/client/api';
import { createBlankDocument, createStarterDocument } from '@/lib/modules/studio/document';
import { STUDIO_PRESETS, studioPreset } from '@/lib/modules/studio/presets';
import type {
  StudioBrandKit,
  StudioComposition,
  StudioProjectDetail,
  StudioProjectStatus,
  StudioProjectSummary,
} from '@/lib/modules/studio/types';

import { CompositionEditor } from './CompositionEditor';
import { StudioAssistant } from './StudioAssistant';

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value));
}

export function StudioWorkspace({
  initial,
  brandKits,
}: {
  initial: StudioProjectDetail;
  brandKits: StudioBrandKit[];
}) {
  const [project, setProject] = useState(initial);
  const [activeId, setActiveId] = useState<string | null>(initial.compositions[0]?.id ?? null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [settings, setSettings] = useState({
    name: initial.name,
    description: initial.description,
    brief: initial.brief,
    brandKitId: initial.brandKitId ?? '',
    status: initial.status,
  });
  const [createOpen, setCreateOpen] = useState(initial.compositions.length === 0);
  const [compositionName, setCompositionName] = useState('Visual direction');
  const [presetId, setPresetId] = useState('social-square');
  const [starter, setStarter] = useState(true);

  const activeComposition = useMemo(
    () => project.compositions.find((composition) => composition.id === activeId) ?? null,
    [activeId, project.compositions],
  );

  const refreshProject = useCallback(async () => {
    try {
      const response = await api.get<{ project: StudioProjectDetail }>(
        `/api/studio/projects/${project.id}`,
      );
      setProject(response.project);
      setActiveId((current) => {
        if (current && response.project.compositions.some((entry) => entry.id === current)) {
          return current;
        }
        return response.project.compositions[0]?.id ?? null;
      });
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'The Studio project could not be refreshed.',
      );
    }
  }, [project.id]);

  function onSaved(composition: StudioComposition) {
    setProject((current) => ({
      ...current,
      compositions: current.compositions.map((entry) =>
        entry.id === composition.id ? composition : entry,
      ),
    }));
  }

  function onDeleted(compositionId: string) {
    setProject((current) => {
      const compositions = current.compositions.filter((entry) => entry.id !== compositionId);
      setActiveId(compositions[0]?.id ?? null);
      return { ...current, compositions, compositionCount: compositions.length };
    });
    setNotice('Composition deleted. Earlier verified exports remain in your media library.');
  }

  async function createComposition() {
    if (!compositionName.trim()) {
      setError('Name the composition before creating it.');
      return;
    }
    const preset = studioPreset(presetId);
    const document = starter
      ? createStarterDocument({
          title: compositionName.trim(),
          width: preset.width,
          height: preset.height,
          brandKit: project.brandKit,
        })
      : createBlankDocument(preset.width, preset.height);
    setBusy(true);
    setError(null);
    try {
      const response = await api.post<{ composition: StudioComposition }>(
        `/api/studio/projects/${project.id}/compositions`,
        { name: compositionName.trim(), document },
      );
      setProject((current) => ({
        ...current,
        compositions: [response.composition, ...current.compositions],
        compositionCount: current.compositionCount + 1,
      }));
      setActiveId(response.composition.id);
      setCreateOpen(false);
      setNotice('Composition created. Its first version is stored durably.');
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'The composition could not be created.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function saveSettings() {
    setBusy(true);
    setError(null);
    try {
      const response = await api.patch<{ project: StudioProjectSummary }>(
        `/api/studio/projects/${project.id}`,
        {
          name: settings.name.trim(),
          description: settings.description,
          brief: settings.brief,
          brandKitId: settings.brandKitId || null,
          status: settings.status,
        },
      );
      setProject((current) => ({
        ...current,
        ...response.project,
        compositions: current.compositions,
        exports: current.exports,
        assets: current.assets,
        brandKit: brandKits.find((kit) => kit.id === response.project.brandKitId) ?? null,
      }));
      setEditOpen(false);
      setNotice('Project settings saved.');
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'Project settings could not be saved.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function toggleArchive() {
    setBusy(true);
    setError(null);
    try {
      const nextStatus: StudioProjectStatus = project.status === 'active' ? 'archived' : 'active';
      const response = await api.patch<{ project: StudioProjectSummary }>(
        `/api/studio/projects/${project.id}`,
        { status: nextStatus },
      );
      setProject((current) => ({ ...current, ...response.project }));
      setSettings((current) => ({ ...current, status: nextStatus }));
      setNotice(nextStatus === 'archived' ? 'Project archived.' : 'Project restored.');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The project could not be updated.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ae-studio-workspace">
      <div className="ae-studio-workspace__bar">
        <Link href="/studio" className="ae-button ae-button--sm ae-button--quiet">
          Back to Studio
        </Link>
        <div className="ae-inline">
          <StatusPill tone={project.status === 'active' ? 'positive' : 'neutral'}>
            {project.status}
          </StatusPill>
          <Link
            href={`/chat/${project.conversationId}`}
            className="ae-button ae-button--sm ae-button--quiet"
          >
            Project conversation
          </Link>
        </div>
      </div>

      <header className="ae-studio-workspace__hero">
        <div>
          <p className="ae-eyebrow">Studio project</p>
          <h1 className="ae-studio-workspace__title">{project.name}</h1>
          <p className="ae-lede">
            {project.description || 'No description supplied. The private brief is below.'}
          </p>
        </div>
        <div className="ae-inline">
          <button
            type="button"
            className="ae-button ae-button--sm ae-button--quiet"
            onClick={() => {
              setSettings({
                name: project.name,
                description: project.description,
                brief: project.brief,
                brandKitId: project.brandKitId ?? '',
                status: project.status,
              });
              setEditOpen((current) => !current);
            }}
          >
            Project settings
          </button>
          <button
            type="button"
            className="ae-button ae-button--sm ae-button--quiet"
            onClick={() => void toggleArchive()}
            disabled={busy}
          >
            {project.status === 'active' ? 'Archive project' : 'Restore project'}
          </button>
        </div>
      </header>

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

      <div className="ae-studio-workspace__summary">
        <div className="ae-card">
          <h2 className="ae-card__title">Private brief</h2>
          <p className="ae-card__body">
            {project.brief ||
              'No brief supplied. Add one to give image prompts and layouts context.'}
          </p>
        </div>
        <div className="ae-card">
          <h2 className="ae-card__title">Brand direction</h2>
          {project.brandKit ? (
            <>
              <div className="ae-inline">
                <span
                  className="ae-studio-workspace__swatch"
                  style={{ background: project.brandKit.primaryColor }}
                />
                <span
                  className="ae-studio-workspace__swatch"
                  style={{ background: project.brandKit.secondaryColor }}
                />
                <strong>{project.brandKit.name}</strong>
              </div>
              <p className="ae-fineprint">
                {project.brandKit.headingFont} headings · {project.brandKit.bodyFont} body
              </p>
            </>
          ) : (
            <p className="ae-fineprint">
              No brand kit selected. Create one in the Studio library and assign it here.
            </p>
          )}
          <p className="ae-fineprint">
            {project.compositions.length}{' '}
            {project.compositions.length === 1 ? 'composition' : 'compositions'} ·{' '}
            {project.assets.length} available image{project.assets.length === 1 ? '' : 's'} ·{' '}
            {project.exports.length} verified export{project.exports.length === 1 ? '' : 's'}
          </p>
        </div>
        <div className="ae-card">
          <h2 className="ae-card__title">Project record</h2>
          <p className="ae-fineprint">Created {formatDate(project.createdAt)}</p>
          <p className="ae-fineprint">Updated {formatDate(project.updatedAt)}</p>
          <p className="ae-fineprint">
            The project owns a dedicated conversation. Media remains private and owner-scoped.
          </p>
        </div>
      </div>

      {editOpen ? (
        <section
          className="ae-card ae-studio-workspace__settings"
          aria-labelledby="project-settings"
        >
          <div className="ae-card__head">
            <h2 className="ae-card__title" id="project-settings">
              Project settings
            </h2>
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--quiet"
              onClick={() => setEditOpen(false)}
            >
              Close
            </button>
          </div>
          <div className="ae-form__grid">
            <label className="ae-field">
              <span>Name</span>
              <input
                value={settings.name}
                maxLength={120}
                onChange={(event) => setSettings({ ...settings, name: event.target.value })}
              />
            </label>
            <label className="ae-field">
              <span>Brand kit</span>
              <select
                value={settings.brandKitId}
                onChange={(event) => setSettings({ ...settings, brandKitId: event.target.value })}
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
              <span>Description</span>
              <input
                value={settings.description}
                maxLength={2_000}
                onChange={(event) => setSettings({ ...settings, description: event.target.value })}
              />
            </label>
            <label className="ae-field ae-field--wide">
              <span>Private brief</span>
              <textarea
                value={settings.brief}
                maxLength={4_000}
                rows={4}
                onChange={(event) => setSettings({ ...settings, brief: event.target.value })}
              />
            </label>
          </div>
          <div className="ae-card__footer">
            <button
              type="button"
              className="ae-button"
              onClick={() => void saveSettings()}
              disabled={busy}
            >
              {busy ? 'Saving…' : 'Save project settings'}
            </button>
          </div>
        </section>
      ) : null}

      <section className="ae-studio-workspace__compositions" aria-labelledby="compositions-title">
        <div className="ae-section__head">
          <div>
            <h2 className="ae-section__title" id="compositions-title">
              Compositions
            </h2>
            <p className="ae-fineprint">
              Canvas work is local. Saving a version is explicit; the server stores the document.
            </p>
          </div>
          <button
            type="button"
            className="ae-button ae-button--sm"
            onClick={() => setCreateOpen(true)}
          >
            New composition
          </button>
        </div>
        {project.compositions.length > 0 ? (
          <div className="ae-studio-workspace__tabs" role="tablist" aria-label="Compositions">
            {project.compositions.map((composition) => (
              <button
                key={composition.id}
                type="button"
                role="tab"
                aria-selected={activeId === composition.id}
                className={`ae-studio-workspace__tab ${
                  activeId === composition.id ? 'is-active' : ''
                }`}
                onClick={() => setActiveId(composition.id)}
              >
                <span>{composition.name}</span>
                <span className="ae-fineprint">
                  v{composition.currentVersion} · {composition.width}×{composition.height}
                </span>
              </button>
            ))}
          </div>
        ) : null}
      </section>

      {createOpen ? (
        <section
          className="ae-card ae-studio-workspace__create"
          aria-labelledby="create-composition"
        >
          <div className="ae-card__head">
            <div>
              <h2 className="ae-card__title" id="create-composition">
                Create a composition
              </h2>
              <p className="ae-fineprint">
                Choose a practical starting size. These presets are general formats, not official
                platform specifications.
              </p>
            </div>
            {project.compositions.length > 0 ? (
              <button
                type="button"
                className="ae-button ae-button--sm ae-button--quiet"
                onClick={() => setCreateOpen(false)}
              >
                Close
              </button>
            ) : null}
          </div>
          <div className="ae-form__grid">
            <label className="ae-field">
              <span>Name</span>
              <input
                value={compositionName}
                maxLength={120}
                onChange={(event) => setCompositionName(event.target.value)}
              />
            </label>
            <label className="ae-field">
              <span>Starting size</span>
              <select value={presetId} onChange={(event) => setPresetId(event.target.value)}>
                {STUDIO_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.name} · {preset.width}×{preset.height}
                  </option>
                ))}
              </select>
            </label>
            <label className="ae-field ae-field--wide">
              <span>Start</span>
              <select
                value={starter ? 'starter' : 'blank'}
                onChange={(event) => setStarter(event.target.value === 'starter')}
              >
                <option value="starter">Starter layout with owner text and heading</option>
                <option value="blank">Blank canvas</option>
              </select>
              <span className="ae-fineprint">
                {studioPreset(presetId).description}
                {project.brandKit
                  ? ' The selected brand kit is applied to starter text and accents.'
                  : ''}
              </span>
            </label>
          </div>
          <div className="ae-card__footer">
            <button
              type="button"
              className="ae-button"
              onClick={() => void createComposition()}
              disabled={busy}
            >
              {busy ? 'Creating…' : 'Create composition'}
            </button>
          </div>
        </section>
      ) : null}

      {activeComposition ? (
        <div className="ae-studio-workspace__editor">
          <CompositionEditor
            composition={activeComposition}
            project={project}
            assets={project.assets}
            brandKit={project.brandKit}
            exports={project.exports}
            onSaved={onSaved}
            onDeleted={onDeleted}
            onRefreshProject={refreshProject}
          />
          <StudioAssistant
            project={project}
            assets={project.assets}
            brandKit={project.brandKit}
            onRefreshProject={refreshProject}
          />
        </div>
      ) : !createOpen ? (
        <div className="ae-empty">
          <span className="ae-empty__mark" aria-hidden="true" />
          <p className="ae-empty__title">No composition selected</p>
          <p className="ae-empty__body">Create a composition to open the visual editor.</p>
          <button type="button" className="ae-button" onClick={() => setCreateOpen(true)}>
            Create composition
          </button>
        </div>
      ) : null}
    </div>
  );
}
