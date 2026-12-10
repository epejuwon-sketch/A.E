'use client';

import { useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import {
  captureVideoFrame,
  disposeVideoSource,
  extractFilmstrip,
  openVideoSource,
} from '@/lib/modules/video/derived';
import type {
  VideoProjectAsset,
  VideoProjectDetail,
  VideoStudioStatus,
} from '@/lib/modules/video/types';

function uniqueFrameName(prefix: string, frameIndex: number | null): string {
  return `${prefix}-${frameIndex ?? 'single'}-${Date.now()}.jpg`;
}

async function uploadFrame(conversationId: string, name: string, blob: Blob): Promise<string> {
  const form = new FormData();
  form.set('conversationId', conversationId);
  form.set('file', new File([blob], name, { type: 'image/jpeg' }));
  const response = await fetch('/api/attachments', { method: 'POST', body: form });
  const body = (await response.json()) as {
    attachment?: { id: string };
    error?: { message?: string };
  };
  if (!response.ok || !body.attachment) {
    throw new Error(body.error?.message ?? 'The derived frame could not be uploaded.');
  }
  return body.attachment.id;
}

export function ProductionPanel({
  project,
  assets,
  status,
  onProjectChange,
}: {
  project: VideoProjectDetail;
  assets: VideoProjectAsset[];
  status: VideoStudioStatus;
  onProjectChange: (project: VideoProjectDetail) => void;
}) {
  const videos = assets.filter((entry) => entry.asset.kind === 'video');
  const [sourceId, setSourceId] = useState(videos[0]?.asset.id ?? '');
  const [time, setTime] = useState(1);
  const [frames, setFrames] = useState(6);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const source = videos.find((entry) => entry.asset.id === sourceId) ?? videos[0] ?? null;
  const selected = project.derivedAssets.find((entry) => entry.selected) ?? null;

  async function record(
    sourceAssetId: string,
    attachmentId: string,
    kind: 'thumbnail' | 'filmstrip_frame',
    frame: { timeSeconds: number; width: number; height: number },
    frameIndex: number | null,
  ) {
    const response = await api.post<{ project: VideoProjectDetail }>(
      `/api/video-studio/projects/${project.id}/derived`,
      {
        sourceAttachmentId: sourceAssetId,
        attachmentId,
        kind,
        timeSeconds: frame.timeSeconds,
        frameIndex,
        width: frame.width,
        height: frame.height,
        selected: false,
      },
    );
    onProjectChange(response.project);
  }

  async function thumbnail() {
    if (!source) {
      setError('Link a video into this project first.');
      return;
    }
    setBusy('thumbnail');
    setError(null);
    setNotice(null);
    try {
      const videoElement = await openVideoSource(source.asset.url);
      let frame: Awaited<ReturnType<typeof captureVideoFrame>>;
      try {
        frame = await captureVideoFrame(
          videoElement,
          time,
          status.mediaProduction.thumbnailMaxWidth,
        );
      } finally {
        disposeVideoSource(videoElement);
      }
      const attachmentId = await uploadFrame(
        project.conversationId,
        uniqueFrameName('thumbnail', null),
        frame.blob,
      );
      await record(source.asset.id, attachmentId, 'thumbnail', frame, null);
      setNotice(
        `Thumbnail extracted at ${frame.timeSeconds.toFixed(2)}s (${frame.width}×${frame.height}) and verified from its image header.`,
      );
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : caught instanceof Error
            ? caught.message
            : 'Thumbnail extraction failed.',
      );
    } finally {
      setBusy(null);
    }
  }

  async function filmstrip() {
    if (!source) {
      setError('Link a video into this project first.');
      return;
    }
    setBusy('filmstrip');
    setError(null);
    setNotice(null);
    try {
      const videoElement = await openVideoSource(source.asset.url);
      let captured: Awaited<ReturnType<typeof extractFilmstrip>>;
      try {
        captured = await extractFilmstrip(
          videoElement,
          Math.min(frames, status.mediaProduction.maxFilmstripFrames),
          videoElement.duration,
          status.mediaProduction.thumbnailMaxWidth,
        );
      } finally {
        disposeVideoSource(videoElement);
      }
      for (let index = 0; index < captured.length; index += 1) {
        const frame = captured[index]!;
        const attachmentId = await uploadFrame(
          project.conversationId,
          uniqueFrameName('filmstrip', index + 1),
          frame.blob,
        );
        await record(source.asset.id, attachmentId, 'filmstrip_frame', frame, index);
      }
      setNotice(
        `${captured.length} filmstrip frames extracted in this browser and stored with provenance.`,
      );
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : caught instanceof Error
            ? caught.message
            : 'Filmstrip extraction failed.',
      );
    } finally {
      setBusy(null);
    }
  }

  async function select(derivedId: string, selectedValue: boolean) {
    setBusy(derivedId);
    setError(null);
    try {
      const response = await api.patch<{ project: VideoProjectDetail }>(
        `/api/video-studio/projects/${project.id}/derived/${derivedId}`,
        { selected: selectedValue },
      );
      onProjectChange(response.project);
      setNotice(selectedValue ? 'Project thumbnail selected.' : 'Thumbnail selection cleared.');
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'The thumbnail selection was not saved.',
      );
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="ae-video-production" aria-label="Video production media">
      <div className="ae-section__head">
        <div>
          <p className="ae-eyebrow">Production</p>
          <h4 className="ae-section__title">Thumbnails and filmstrips</h4>
          <p className="ae-muted">
            Frames are decoded and encoded locally in this browser. The server validates image
            headers and stores provenance; it does not invent a poster image.
          </p>
        </div>
        <span className="ae-pill ae-pill--neutral">
          {project.derivedAssets.length}/{status.mediaProduction.derivedLimitPerProject} derived
        </span>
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

      {videos.length === 0 ? (
        <p className="ae-muted">
          No source video is linked. Upload or link a video in the Media tab before extracting
          frames.
        </p>
      ) : (
        <div className="ae-video-production__controls">
          <label className="ae-field">
            <span>Source video</span>
            <select
              value={source?.asset.id ?? ''}
              onChange={(event) => setSourceId(event.target.value)}
            >
              {videos.map((entry) => (
                <option key={entry.asset.id} value={entry.asset.id}>
                  {entry.asset.name}
                </option>
              ))}
            </select>
          </label>
          <label className="ae-field">
            <span>Frame time (source seconds)</span>
            <input
              type="number"
              min={0}
              step={0.1}
              value={time}
              onChange={(event) => setTime(Math.max(0, Number(event.target.value)))}
            />
          </label>
          <button
            type="button"
            className="ae-button ae-button--sm ae-button--primary"
            onClick={() => void thumbnail()}
            disabled={busy !== null}
          >
            {busy === 'thumbnail' ? 'Extracting…' : 'Extract thumbnail'}
          </button>
          <label className="ae-field">
            <span>Filmstrip frames</span>
            <input
              type="number"
              min={2}
              max={status.mediaProduction.maxFilmstripFrames}
              value={frames}
              onChange={(event) => setFrames(Math.max(2, Number(event.target.value)))}
            />
          </label>
          <button
            type="button"
            className="ae-button ae-button--sm ae-button--quiet"
            onClick={() => void filmstrip()}
            disabled={busy !== null}
          >
            {busy === 'filmstrip' ? 'Extracting frames…' : 'Extract filmstrip'}
          </button>
        </div>
      )}

      {source ? (
        <video
          className="ae-video-production__source"
          src={`${source.asset.url}#t=${time}`}
          controls
          preload="metadata"
          playsInline
        >
          <track kind="captions" />
        </video>
      ) : null}

      {selected ? (
        <div className="ae-video-production__selected">
          <img src={selected.url} alt="Selected project thumbnail" />
          <div>
            <strong>Selected thumbnail</strong>
            <span className="ae-muted ae-text-xs">
              {selected.width}×{selected.height} at {selected.timeSeconds.toFixed(2)}s ·{' '}
              {selected.method.replaceAll('_', ' ')}
            </span>
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--quiet"
              onClick={() => void select(selected.id, false)}
              disabled={busy !== null}
            >
              Clear selection
            </button>
          </div>
        </div>
      ) : (
        <p className="ae-muted ae-text-xs">No thumbnail is selected for this project.</p>
      )}

      {project.derivedAssets.length > 0 ? (
        <ul className="ae-video-production__grid" aria-label="Derived media">
          {project.derivedAssets.map((entry) => (
            <li key={entry.id} className="ae-video-production__card">
              <img src={entry.url} alt={`${entry.kind} at ${entry.timeSeconds.toFixed(1)}s`} />
              <span className="ae-muted ae-text-xs">
                {entry.kind.replaceAll('_', ' ')} · {entry.width}×{entry.height} ·{' '}
                {entry.timeSeconds.toFixed(2)}s
                {entry.frameIndex !== null ? ` · frame ${entry.frameIndex + 1}` : ''}
              </span>
              {entry.kind === 'thumbnail' ? (
                <button
                  type="button"
                  className="ae-button ae-button--sm ae-button--quiet"
                  onClick={() => void select(entry.id, !entry.selected)}
                  disabled={busy !== null}
                >
                  {entry.selected ? 'Selected' : 'Select as thumbnail'}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      <p className="ae-muted ae-text-xs">{status.mediaProduction.detail}</p>
    </section>
  );
}
