'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { StatusPill } from '@/components/ui/StatusPill';
import { ApiError, api } from '@/lib/client/api';
import { STUDIO_FONTS, studioFontCss } from '@/lib/modules/studio/fonts';
import {
  applyBrandKit,
  createImageElement,
  createShapeElement,
  createTextElement,
  clampDimension,
  resizeDocument,
  studioElementId,
} from '@/lib/modules/studio/document';
import { STUDIO_MAX_ELEMENTS, STUDIO_PRESETS } from '@/lib/modules/studio/presets';
import type {
  StudioBrandKit,
  StudioCanvasDocument,
  StudioComposition,
  StudioCompositionVersion,
  StudioElement,
  StudioExport,
  StudioProjectAsset,
  StudioShapeElement,
  StudioTextElement,
} from '@/lib/modules/studio/types';

import { renderCompositionBlob } from './render';

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function formatBytes(value: number): string {
  if (value < 1_024) return `${value} B`;
  if (value < 1_048_576) return `${Math.round(value / 1_024)} KB`;
  return `${(value / 1_048_576).toFixed(1)} MB`;
}

function slug(value: string): string {
  const base = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return base || 'composition';
}

function numberValue(value: string, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function patchById(
  document: StudioCanvasDocument,
  id: string,
  patch: Record<string, unknown>,
): StudioCanvasDocument {
  return {
    ...document,
    elements: document.elements.map((element) =>
      element.id === id ? { ...element, ...patch } : element,
    ),
  };
}

function elementLabel(element: StudioElement): string {
  if (element.type === 'text') {
    const text = element.text.trim();
    return text ? `Text · ${text.slice(0, 28)}` : 'Text · empty';
  }
  if (element.type === 'image') return 'Image layer';
  return `Shape · ${element.shape}`;
}

export function CompositionEditor({
  composition,
  project,
  assets,
  brandKit,
  exports,
  onSaved,
  onDeleted,
  onRefreshProject,
}: {
  composition: StudioComposition;
  project: { id: string; conversationId: string; name: string };
  assets: StudioProjectAsset[];
  brandKit: StudioBrandKit | null;
  exports: StudioExport[];
  onSaved: (composition: StudioComposition) => void;
  onDeleted: (compositionId: string) => void;
  onRefreshProject: () => Promise<void>;
}) {
  const [document, setDocument] = useState<StudioCanvasDocument>(composition.document);
  const [name, setName] = useState(composition.name);
  const [baseName, setBaseName] = useState(composition.name);
  const [selectedId, setSelectedId] = useState<string | null>(
    composition.document.elements.at(-1)?.id ?? null,
  );
  const [past, setPast] = useState<StudioCanvasDocument[]>([]);
  const [future, setFuture] = useState<StudioCanvasDocument[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportFormat, setExportFormat] = useState<'png' | 'jpeg'>('png');
  const [quality, setQuality] = useState(90);
  const [versions, setVersions] = useState<StudioCompositionVersion[]>([]);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [scale, setScale] = useState(0.4);
  const [widthDraft, setWidthDraft] = useState(String(composition.width));
  const [heightDraft, setHeightDraft] = useState(String(composition.height));
  const [presetId, setPresetId] = useState('social-square');
  const canvasWrapper = useRef<HTMLDivElement>(null);
  const activeCompositionId = useRef(composition.id);
  const dragRef = useRef<{
    id: string;
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    base: StudioCanvasDocument;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    if (activeCompositionId.current === composition.id) return;
    activeCompositionId.current = composition.id;
    setDocument(composition.document);
    setName(composition.name);
    setBaseName(composition.name);
    setSelectedId(composition.document.elements.at(-1)?.id ?? null);
    setPast([]);
    setFuture([]);
    setDirty(false);
    setWidthDraft(String(composition.width));
    setHeightDraft(String(composition.height));
    setVersions([]);
    setVersionsOpen(false);
    setError(null);
    setNotice(null);
    setConfirmDelete(false);
  }, [composition]);

  const measure = useCallback(() => {
    const wrapper = canvasWrapper.current;
    if (!wrapper) return;
    const width = wrapper.clientWidth;
    if (width <= 0) return;
    setScale(Math.min(1, width / document.canvas.width));
  }, [document.canvas.width]);

  useEffect(() => {
    measure();
    const wrapper = canvasWrapper.current;
    if (!wrapper || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(wrapper);
    return () => observer.disconnect();
  }, [measure]);

  const selected = useMemo(
    () => document.elements.find((element) => element.id === selectedId) ?? null,
    [document.elements, selectedId],
  );

  function commit(next: StudioCanvasDocument) {
    setPast((current) => [...current, document].slice(-40));
    setFuture([]);
    setDocument(next);
    setDirty(true);
    setNotice(null);
  }

  function patchElement(id: string, patch: Record<string, unknown>, record = true) {
    const next = patchById(document, id, patch);
    if (record) commit(next);
    else {
      setDocument(next);
      setDirty(true);
    }
  }

  function undo() {
    const previous = past.at(-1);
    if (!previous) return;
    setPast((current) => current.slice(0, -1));
    setFuture((current) => [document, ...current].slice(0, 40));
    setDocument(previous);
    setDirty(true);
  }

  function redo() {
    const next = future[0];
    if (!next) return;
    setFuture((current) => current.slice(1));
    setPast((current) => [...current, document].slice(-40));
    setDocument(next);
    setDirty(true);
  }

  function addElement(element: StudioElement) {
    if (document.elements.length >= STUDIO_MAX_ELEMENTS) {
      setError(`A composition supports up to ${STUDIO_MAX_ELEMENTS} layers.`);
      return;
    }
    commit({ ...document, elements: [...document.elements, element] });
    setSelectedId(element.id);
  }

  function removeElement(id: string) {
    commit({ ...document, elements: document.elements.filter((element) => element.id !== id) });
    setSelectedId(null);
  }

  function duplicateElement(element: StudioElement) {
    if (document.elements.length >= STUDIO_MAX_ELEMENTS) {
      setError(`A composition supports up to ${STUDIO_MAX_ELEMENTS} layers.`);
      return;
    }
    const copy = {
      ...element,
      id: studioElementId(),
      x: element.x + 24,
      y: element.y + 24,
    };
    commit({ ...document, elements: [...document.elements, copy] });
    setSelectedId(copy.id);
  }

  function moveLayer(element: StudioElement, direction: -1 | 1) {
    const elements = [...document.elements];
    const index = elements.findIndex((entry) => entry.id === element.id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= elements.length) return;
    const [entry] = elements.splice(index, 1);
    if (!entry) return;
    elements.splice(target, 0, entry);
    commit({ ...document, elements });
  }

  function beginDrag(event: React.PointerEvent<HTMLDivElement>, element: StudioElement) {
    if (event.button !== 0) return;
    event.stopPropagation();
    setSelectedId(element.id);
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      id: element.id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: element.x,
      originY: element.y,
      base: document,
      moved: false,
    };
  }

  function moveDrag(event: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.preventDefault();
    const dx = (event.clientX - drag.startX) / Math.max(0.02, scale);
    const dy = (event.clientY - drag.startY) / Math.max(0.02, scale);
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) drag.moved = true;
    setDocument((current) =>
      patchById(current, drag.id, {
        x: Math.round(drag.originX + dx),
        y: Math.round(drag.originY + dy),
      }),
    );
    setDirty(true);
  }

  function endDrag(event: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.moved) {
      setPast((current) => [...current, drag.base].slice(-40));
      setFuture([]);
    }
    dragRef.current = null;
  }

  function handleStageKey(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!selected) return;
    if (event.key === 'Escape') {
      setSelectedId(null);
      return;
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      removeElement(selected.id);
      return;
    }
    const step = event.shiftKey ? 10 : 1;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      patchElement(selected.id, {
        x: selected.x + (event.key === 'ArrowLeft' ? -step : step),
      });
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      patchElement(selected.id, {
        y: selected.y + (event.key === 'ArrowUp' ? -step : step),
      });
    }
  }

  async function persist(): Promise<StudioComposition | null> {
    if (!dirty && name === baseName) return composition;
    setSaving(true);
    setError(null);
    try {
      const response = await api.patch<{ composition: StudioComposition }>(
        `/api/studio/compositions/${composition.id}`,
        { name: name.trim() || composition.name, document },
      );
      setDocument(response.composition.document);
      setName(response.composition.name);
      setBaseName(response.composition.name);
      setWidthDraft(String(response.composition.width));
      setHeightDraft(String(response.composition.height));
      setDirty(false);
      onSaved(response.composition);
      return response.composition;
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : 'The composition could not be saved. Your browser draft is still present.',
      );
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function save() {
    const saved = await persist();
    if (saved) setNotice(`Version ${saved.currentVersion} saved.`);
  }

  async function exportComposition() {
    setExporting(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await persist();
      if (!saved) return;
      const blob = await renderCompositionBlob(saved.document, exportFormat, quality);
      const extension = exportFormat === 'png' ? 'png' : 'jpg';
      const form = new FormData();
      form.set('conversationId', project.conversationId);
      form.set(
        'file',
        new File([blob], `${slug(saved.name)}-v${saved.currentVersion}.${extension}`, {
          type: exportFormat === 'png' ? 'image/png' : 'image/jpeg',
        }),
      );
      const response = await fetch('/api/attachments', {
        method: 'POST',
        body: form,
        credentials: 'same-origin',
      });
      const payload = (await response.json()) as {
        attachment?: { id: string };
        error?: { message?: string };
      };
      if (!response.ok || !payload.attachment) {
        throw new Error(payload.error?.message ?? 'The rendered file could not be uploaded.');
      }
      const recorded = await api.post<{ export: StudioExport }>(
        `/api/studio/compositions/${composition.id}/exports`,
        {
          attachmentId: payload.attachment.id,
          format: exportFormat,
          compositionVersion: saved.currentVersion,
          quality: exportFormat === 'jpeg' ? quality : null,
        },
      );
      setNotice(
        `Export verified and recorded: ${recorded.export.width} × ${recorded.export.height}, ${formatBytes(
          recorded.export.fileSizeBytes,
        )}.`,
      );
      await onRefreshProject();
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : caught instanceof Error
            ? caught.message
            : 'The composition could not be exported.',
      );
    } finally {
      setExporting(false);
    }
  }

  async function loadVersions() {
    setVersionsLoading(true);
    setError(null);
    try {
      const response = await api.get<{
        versions: StudioCompositionVersion[];
      }>(`/api/studio/compositions/${composition.id}/versions`);
      setVersions(response.versions);
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'Version history could not be loaded.',
      );
    } finally {
      setVersionsLoading(false);
    }
  }

  async function restore(version: StudioCompositionVersion) {
    setSaving(true);
    setError(null);
    try {
      const response = await api.post<{ composition: StudioComposition }>(
        `/api/studio/compositions/${composition.id}/versions`,
        { version: version.version },
      );
      setDocument(response.composition.document);
      setName(response.composition.name);
      setBaseName(response.composition.name);
      setPast([]);
      setFuture([]);
      setDirty(false);
      setWidthDraft(String(response.composition.width));
      setHeightDraft(String(response.composition.height));
      onSaved(response.composition);
      await loadVersions();
      setNotice(
        `Version ${version.version} restored as version ${response.composition.currentVersion}.`,
      );
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The version could not be restored.');
    } finally {
      setSaving(false);
    }
  }

  async function removeComposition() {
    setSaving(true);
    setError(null);
    try {
      await api.delete(`/api/studio/compositions/${composition.id}`);
      onDeleted(composition.id);
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'The composition could not be deleted.',
      );
      setSaving(false);
    }
  }

  function applyCanvasSize() {
    const width = clampDimension(numberValue(widthDraft, document.canvas.width));
    const height = clampDimension(numberValue(heightDraft, document.canvas.height));
    setWidthDraft(String(width));
    setHeightDraft(String(height));
    commit(resizeDocument(document, width, height));
  }

  function applyPreset() {
    const preset = STUDIO_PRESETS.find((entry) => entry.id === presetId);
    if (!preset) return;
    setWidthDraft(String(preset.width));
    setHeightDraft(String(preset.height));
    commit({
      ...resizeDocument(document, preset.width, preset.height),
      canvas: { ...document.canvas, width: preset.width, height: preset.height },
    });
  }

  const compositionExports = exports.filter((entry) => entry.compositionId === composition.id);

  return (
    <section className="ae-studio-editor" aria-label={`Composition editor: ${composition.name}`}>
      <header className="ae-studio-editor__head">
        <div className="ae-studio-editor__identity">
          <input
            className="ae-studio-editor__name"
            value={name}
            maxLength={120}
            onChange={(event) => {
              setName(event.target.value);
              setDirty(true);
            }}
            aria-label="Composition name"
          />
          <div className="ae-inline">
            <StatusPill tone={dirty ? 'warning' : 'positive'}>
              {dirty ? 'unsaved draft' : `version ${composition.currentVersion}`}
            </StatusPill>
            <span className="ae-fineprint">
              {document.canvas.width} × {document.canvas.height}
            </span>
          </div>
        </div>
        <div className="ae-studio-editor__actions">
          <button
            type="button"
            className="ae-button ae-button--sm ae-button--quiet"
            onClick={undo}
            disabled={past.length === 0 || saving}
            aria-label="Undo"
          >
            Undo
          </button>
          <button
            type="button"
            className="ae-button ae-button--sm ae-button--quiet"
            onClick={redo}
            disabled={future.length === 0 || saving}
            aria-label="Redo"
          >
            Redo
          </button>
          <button
            type="button"
            className="ae-button ae-button--sm"
            onClick={() => void save()}
            disabled={saving || (!dirty && name === baseName)}
          >
            {saving ? 'Saving…' : 'Save version'}
          </button>
          <button
            type="button"
            className="ae-button ae-button--sm ae-button--quiet"
            onClick={() => {
              setConfirmDelete(true);
              setError(null);
            }}
          >
            Delete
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
      {confirmDelete ? (
        <div className="ae-studio-editor__confirm">
          <StatusPill tone="warning">
            Delete this composition and keep its earlier exports?
          </StatusPill>
          <button
            type="button"
            className="ae-button ae-button--sm ae-button--danger"
            onClick={() => void removeComposition()}
            disabled={saving}
          >
            Confirm delete
          </button>
          <button
            type="button"
            className="ae-button ae-button--sm ae-button--quiet"
            onClick={() => setConfirmDelete(false)}
          >
            Cancel
          </button>
        </div>
      ) : null}

      <div className="ae-studio-editor__main">
        <aside className="ae-studio-editor__panel ae-studio-editor__panel--layers">
          <div className="ae-studio-editor__panel-head">
            <h3 className="ae-card__title">Layers</h3>
            <span className="ae-fineprint">
              {document.elements.length}/{STUDIO_MAX_ELEMENTS}
            </span>
          </div>
          <div className="ae-inline ae-studio-editor__add">
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--quiet"
              onClick={() => addElement(createTextElement(document))}
            >
              Add text
            </button>
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--quiet"
              onClick={() => addElement(createShapeElement(document))}
            >
              Add shape
            </button>
          </div>
          <ul className="ae-studio-editor__layers">
            {[...document.elements].reverse().map((element) => (
              <li key={element.id}>
                <button
                  type="button"
                  className={`ae-studio-editor__layer ${selectedId === element.id ? 'is-active' : ''}`}
                  onClick={() => setSelectedId(element.id)}
                >
                  <span
                    className={`ae-studio-editor__layer-mark ae-studio-editor__layer-mark--${element.type}`}
                  />
                  <span>{elementLabel(element)}</span>
                </button>
              </li>
            ))}
          </ul>
          {assets.length > 0 ? (
            <>
              <div className="ae-studio-editor__panel-head">
                <h3 className="ae-card__title">Project assets</h3>
                <span className="ae-fineprint">{assets.length}</span>
              </div>
              <ul className="ae-studio-editor__assets">
                {assets.map((entry) => (
                  <li key={entry.asset.id}>
                    <img src={entry.asset.url} alt={entry.asset.name} loading="lazy" />
                    <div>
                      <span>{entry.asset.name}</span>
                      <button
                        type="button"
                        className="ae-button ae-button--sm ae-button--quiet"
                        onClick={() => addElement(createImageElement(document, entry.asset.id))}
                      >
                        Add to canvas
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="ae-fineprint">
              Link images from the assistant panel or add generated images in the project
              conversation.
            </p>
          )}
        </aside>

        <div className="ae-studio-editor__canvas-wrap">
          <div
            ref={canvasWrapper}
            className="ae-studio-editor__canvas-measure"
            style={{ height: `${Math.max(140, document.canvas.height * scale)}px` }}
          >
            {/* eslint-disable jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex, jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
            <div
              className="ae-studio-editor__stage"
              role="application"
              tabIndex={0}
              aria-label="Composition canvas. Select a layer and use arrow keys to move it. Delete removes it."
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onKeyDown={handleStageKey}
              onClick={(event) => {
                if (event.target === event.currentTarget) setSelectedId(null);
              }}
              style={{
                width: document.canvas.width,
                height: document.canvas.height,
                background: document.canvas.background,
                transform: `scale(${scale})`,
              }}
            >
              {document.elements.map((element) => (
                <div
                  key={element.id}
                  className={`ae-studio-editor__element ${
                    selectedId === element.id ? 'is-selected' : ''
                  }`}
                  style={{
                    left: element.x,
                    top: element.y,
                    width: element.width,
                    height: element.height,
                    opacity: element.opacity,
                    touchAction: 'none',
                  }}
                  onPointerDown={(event) => beginDrag(event, element)}
                  onClick={(event) => event.stopPropagation()}
                >
                  {element.type === 'image' ? (
                    <img
                      src={`/api/attachments/${element.assetId}`}
                      alt=""
                      draggable={false}
                      style={{
                        objectFit: element.fit,
                        borderRadius: element.radius,
                      }}
                    />
                  ) : element.type === 'text' ? (
                    <div
                      className="ae-studio-editor__text"
                      style={{
                        color: element.color,
                        background: element.backgroundColor ?? 'transparent',
                        fontFamily: studioFontCss(element.fontFamily),
                        fontWeight: element.fontWeight,
                        fontSize: element.fontSize,
                        lineHeight: element.lineHeight,
                        letterSpacing: element.letterSpacing,
                        textAlign: element.align,
                        padding: Math.min(24, Math.round(element.fontSize * 0.4)),
                      }}
                    >
                      {element.text || ' '}
                    </div>
                  ) : (
                    <div
                      style={{
                        width: '100%',
                        height: '100%',
                        background: element.fill,
                        borderRadius: element.shape === 'ellipse' ? '50%' : `${element.radius}px`,
                      }}
                    />
                  )}
                </div>
              ))}
            </div>
          </div>
          <p className="ae-fineprint ae-studio-editor__hint">
            Drag on the canvas. Arrow keys nudge; Shift moves further. Undo and redo are local.
          </p>
        </div>

        <aside className="ae-studio-editor__panel ae-studio-editor__panel--inspector">
          <div className="ae-studio-editor__panel-head">
            <h3 className="ae-card__title">Inspector</h3>
            {selected ? (
              <div className="ae-inline">
                <button
                  type="button"
                  className="ae-button ae-button--sm ae-button--quiet"
                  onClick={() => duplicateElement(selected)}
                >
                  Duplicate
                </button>
                <button
                  type="button"
                  className="ae-button ae-button--sm ae-button--quiet"
                  onClick={() => moveLayer(selected, 1)}
                >
                  Raise
                </button>
                <button
                  type="button"
                  className="ae-button ae-button--sm ae-button--quiet"
                  onClick={() => moveLayer(selected, -1)}
                >
                  Lower
                </button>
              </div>
            ) : null}
          </div>

          {!selected ? (
            <div className="ae-studio-editor__canvas-settings">
              <p className="ae-fineprint">
                Select a layer to edit it. Canvas settings apply to the whole composition.
              </p>
              <div className="ae-form__grid">
                <label className="ae-field">
                  <span>Width</span>
                  <input
                    type="number"
                    min={64}
                    max={4096}
                    value={widthDraft}
                    onChange={(event) => setWidthDraft(event.target.value)}
                  />
                </label>
                <label className="ae-field">
                  <span>Height</span>
                  <input
                    type="number"
                    min={64}
                    max={4096}
                    value={heightDraft}
                    onChange={(event) => setHeightDraft(event.target.value)}
                  />
                </label>
                <label className="ae-field">
                  <span>Background</span>
                  <input
                    type="color"
                    value={document.canvas.background}
                    onChange={(event) =>
                      commit({
                        ...document,
                        canvas: { ...document.canvas, background: event.target.value },
                      })
                    }
                  />
                </label>
                <div className="ae-field">
                  <span>Preset</span>
                  <div className="ae-inline">
                    <select value={presetId} onChange={(event) => setPresetId(event.target.value)}>
                      {STUDIO_PRESETS.map((preset) => (
                        <option key={preset.id} value={preset.id}>
                          {preset.name} · {preset.width}×{preset.height}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="ae-button ae-button--sm ae-button--quiet"
                      onClick={applyPreset}
                    >
                      Apply
                    </button>
                  </div>
                </div>
              </div>
              <button type="button" className="ae-button ae-button--sm" onClick={applyCanvasSize}>
                Apply canvas size
              </button>
              {brandKit ? (
                <button
                  type="button"
                  className="ae-button ae-button--sm ae-button--quiet"
                  onClick={() => commit(applyBrandKit(document, brandKit))}
                >
                  Apply brand kit: {brandKit.name}
                </button>
              ) : null}
            </div>
          ) : (
            <div className="ae-studio-editor__form">
              <p className="ae-fineprint">{elementLabel(selected)}</p>
              <div className="ae-form__grid">
                <label className="ae-field">
                  <span>X</span>
                  <input
                    type="number"
                    value={selected.x}
                    onChange={(event) =>
                      patchElement(selected.id, { x: numberValue(event.target.value, selected.x) })
                    }
                  />
                </label>
                <label className="ae-field">
                  <span>Y</span>
                  <input
                    type="number"
                    value={selected.y}
                    onChange={(event) =>
                      patchElement(selected.id, { y: numberValue(event.target.value, selected.y) })
                    }
                  />
                </label>
                <label className="ae-field">
                  <span>Width</span>
                  <input
                    type="number"
                    min={1}
                    value={selected.width}
                    onChange={(event) =>
                      patchElement(selected.id, {
                        width: Math.max(1, numberValue(event.target.value, selected.width)),
                      })
                    }
                  />
                </label>
                <label className="ae-field">
                  <span>Height</span>
                  <input
                    type="number"
                    min={1}
                    value={selected.height}
                    onChange={(event) =>
                      patchElement(selected.id, {
                        height: Math.max(1, numberValue(event.target.value, selected.height)),
                      })
                    }
                  />
                </label>
                <label className="ae-field">
                  <span>Opacity</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={selected.opacity}
                    onChange={(event) =>
                      patchElement(selected.id, { opacity: Number(event.target.value) })
                    }
                  />
                </label>
              </div>

              {selected.type === 'text' ? (
                <TextInspector
                  element={selected}
                  onChange={(patch) => patchElement(selected.id, patch)}
                />
              ) : null}
              {selected.type === 'image' ? (
                <div className="ae-form__grid">
                  <label className="ae-field">
                    <span>Fit</span>
                    <select
                      value={selected.fit}
                      onChange={(event) =>
                        patchElement(selected.id, {
                          fit: event.target.value,
                        })
                      }
                    >
                      <option value="cover">Cover</option>
                      <option value="contain">Contain</option>
                    </select>
                  </label>
                  <label className="ae-field">
                    <span>Corner radius</span>
                    <input
                      type="number"
                      min={0}
                      max={512}
                      value={selected.radius}
                      onChange={(event) =>
                        patchElement(selected.id, {
                          radius: Math.max(0, numberValue(event.target.value, selected.radius)),
                        })
                      }
                    />
                  </label>
                </div>
              ) : null}
              {selected.type === 'shape' ? (
                <ShapeInspector
                  element={selected}
                  onChange={(patch) => patchElement(selected.id, patch)}
                />
              ) : null}
              <button
                type="button"
                className="ae-button ae-button--sm ae-button--danger"
                onClick={() => removeElement(selected.id)}
              >
                Remove layer
              </button>
            </div>
          )}
        </aside>
      </div>

      <div className="ae-studio-editor__footer">
        <section className="ae-card ae-studio-editor__export">
          <div>
            <h3 className="ae-card__title">Export</h3>
            <p className="ae-fineprint">
              The browser renders the file, then the server verifies its header and dimensions
              before recording provenance.
            </p>
          </div>
          <div className="ae-inline">
            <label className="ae-field">
              <span>Format</span>
              <select
                value={exportFormat}
                onChange={(event) => setExportFormat(event.target.value as 'png' | 'jpeg')}
              >
                <option value="png">PNG</option>
                <option value="jpeg">JPEG</option>
              </select>
            </label>
            {exportFormat === 'jpeg' ? (
              <label className="ae-field">
                <span>Quality {quality}</span>
                <input
                  type="range"
                  min={40}
                  max={100}
                  value={quality}
                  onChange={(event) => setQuality(Number(event.target.value))}
                />
              </label>
            ) : null}
            <button
              type="button"
              className="ae-button"
              onClick={() => void exportComposition()}
              disabled={exporting || saving}
            >
              {exporting ? 'Rendering and verifying…' : 'Export composition'}
            </button>
          </div>
          {compositionExports.length > 0 ? (
            <ul className="ae-studio-editor__exports">
              {compositionExports.slice(0, 5).map((entry) => (
                <li key={entry.id}>
                  <a href={entry.url} target="_blank" rel="noreferrer">
                    {entry.format.toUpperCase()} · {entry.width}×{entry.height} ·{' '}
                    {formatBytes(entry.fileSizeBytes)}
                  </a>
                  <span className="ae-fineprint">
                    version {entry.compositionVersion} · {formatDate(entry.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="ae-fineprint">No verified exports for this composition yet.</p>
          )}
        </section>

        <section className="ae-card ae-studio-editor__versions">
          <div className="ae-card__head">
            <div>
              <h3 className="ae-card__title">Version history</h3>
              <p className="ae-fineprint">
                Every save and restore creates a durable version. Exports record the exact version.
              </p>
            </div>
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--quiet"
              onClick={() => {
                const next = !versionsOpen;
                setVersionsOpen(next);
                if (next) void loadVersions();
              }}
            >
              {versionsOpen ? 'Hide' : 'Show versions'}
            </button>
          </div>
          {versionsOpen ? (
            versionsLoading ? (
              <p className="ae-fineprint">Loading versions…</p>
            ) : versions.length === 0 ? (
              <p className="ae-fineprint">No versions returned.</p>
            ) : (
              <ul className="ae-studio-editor__version-list">
                {versions.map((version) => (
                  <li key={version.id}>
                    <div>
                      <strong>Version {version.version}</strong>
                      <span className="ae-fineprint">
                        {version.width}×{version.height} · {version.document.elements.length} layers
                        · {formatDate(version.createdAt)}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="ae-button ae-button--sm ae-button--quiet"
                      onClick={() => void restore(version)}
                      disabled={saving}
                    >
                      Restore
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : null}
        </section>
      </div>
    </section>
  );
}

function TextInspector({
  element,
  onChange,
}: {
  element: StudioTextElement;
  onChange: (patch: Record<string, unknown>) => void;
}) {
  return (
    <div className="ae-studio-editor__text-settings">
      <label className="ae-field">
        <span>Text</span>
        <textarea
          value={element.text}
          maxLength={4_000}
          rows={4}
          onChange={(event) => onChange({ text: event.target.value })}
        />
      </label>
      <div className="ae-form__grid">
        <label className="ae-field">
          <span>Font</span>
          <select
            value={element.fontFamily}
            onChange={(event) => onChange({ fontFamily: event.target.value })}
          >
            {STUDIO_FONTS.map((font) => (
              <option key={font.id} value={font.id}>
                {font.label}
              </option>
            ))}
          </select>
        </label>
        <label className="ae-field">
          <span>Size</span>
          <input
            type="number"
            min={8}
            max={512}
            value={element.fontSize}
            onChange={(event) =>
              onChange({ fontSize: Math.max(8, numberValue(event.target.value, element.fontSize)) })
            }
          />
        </label>
        <label className="ae-field">
          <span>Weight</span>
          <select
            value={element.fontWeight}
            onChange={(event) => onChange({ fontWeight: Number(event.target.value) })}
          >
            <option value={400}>Regular</option>
            <option value={500}>Medium</option>
            <option value={600}>Semibold</option>
            <option value={700}>Bold</option>
          </select>
        </label>
        <label className="ae-field">
          <span>Alignment</span>
          <select
            value={element.align}
            onChange={(event) => onChange({ align: event.target.value })}
          >
            <option value="left">Left</option>
            <option value="center">Centre</option>
            <option value="right">Right</option>
          </select>
        </label>
        <label className="ae-field">
          <span>Text colour</span>
          <input
            type="color"
            value={element.color}
            onChange={(event) => onChange({ color: event.target.value })}
          />
        </label>
        <label className="ae-field">
          <span>Background</span>
          <input
            type="color"
            value={element.backgroundColor ?? '#000000'}
            onChange={(event) => onChange({ backgroundColor: event.target.value })}
          />
        </label>
        <label className="ae-field">
          <span>Line height</span>
          <input
            type="number"
            min={0.8}
            max={3}
            step={0.05}
            value={element.lineHeight}
            onChange={(event) =>
              onChange({ lineHeight: numberValue(event.target.value, element.lineHeight) })
            }
          />
        </label>
        <label className="ae-field">
          <span>Letter spacing</span>
          <input
            type="number"
            min={-5}
            max={50}
            step={0.5}
            value={element.letterSpacing}
            onChange={(event) =>
              onChange({ letterSpacing: numberValue(event.target.value, element.letterSpacing) })
            }
          />
        </label>
      </div>
      {element.backgroundColor ? (
        <button
          type="button"
          className="ae-button ae-button--sm ae-button--quiet"
          onClick={() => onChange({ backgroundColor: null })}
        >
          Clear text background
        </button>
      ) : null}
    </div>
  );
}

function ShapeInspector({
  element,
  onChange,
}: {
  element: StudioShapeElement;
  onChange: (patch: Record<string, unknown>) => void;
}) {
  return (
    <div className="ae-form__grid">
      <label className="ae-field">
        <span>Shape</span>
        <select value={element.shape} onChange={(event) => onChange({ shape: event.target.value })}>
          <option value="rectangle">Rectangle</option>
          <option value="ellipse">Ellipse</option>
          <option value="line">Line</option>
        </select>
      </label>
      <label className="ae-field">
        <span>Fill</span>
        <input
          type="color"
          value={element.fill}
          onChange={(event) => onChange({ fill: event.target.value })}
        />
      </label>
      <label className="ae-field">
        <span>Corner radius</span>
        <input
          type="number"
          min={0}
          max={512}
          value={element.radius}
          onChange={(event) => onChange({ radius: Math.max(0, Number(event.target.value)) })}
        />
      </label>
    </div>
  );
}
