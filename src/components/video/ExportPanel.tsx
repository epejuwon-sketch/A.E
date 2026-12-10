'use client';

import { useEffect, useRef, useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import {
  detectVideoCapabilities,
  recordTimeline,
  type VideoBrowserCapabilities,
} from '@/lib/modules/video/browser';
import {
  VIDEO_EXPORT_PRESETS,
  estimateExportBytes,
  formatEstimatedSize,
  resolveVideoExportPreset,
  type VideoExportPresetId,
} from '@/lib/modules/video/export-presets';
import { timelineDuration } from '@/lib/modules/video/motion';
import { disposeTimelineResources, loadTimelineResources } from '@/lib/modules/video/render';
import type {
  VideoExportFormat,
  VideoProjectDetail,
  VideoProjectExport,
  VideoStudioStatus,
} from '@/lib/modules/video/types';

function formatBytes(value: number): string {
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTime(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function safeName(value: string): string {
  return (
    value
      .replace(/[^A-Za-z0-9._-]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'video'
  );
}

function even(value: number): number {
  return Math.max(128, Math.round(value / 2) * 2);
}

function baseMime(value: string): string {
  return value.split(';')[0]?.trim() || value;
}

export function ExportPanel({
  project,
  status,
  dirty,
  onProjectChange,
}: {
  project: VideoProjectDetail;
  status: VideoStudioStatus;
  dirty: boolean;
  onProjectChange: (project: VideoProjectDetail) => void;
}) {
  const [capabilities, setCapabilities] = useState<VideoBrowserCapabilities | null>(null);
  const [format, setFormat] = useState<VideoExportFormat>('webm');
  const [presetId, setPresetId] = useState<VideoExportPresetId>('custom');
  const [scale, setScale] = useState(1);
  const [fps, setFps] = useState(project.fps);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [exported, setExported] = useState<VideoProjectExport | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const duration = timelineDuration(project.timeline);
  const resolution = resolveVideoExportPreset(presetId, project);
  const customWidth = even(project.width * scale);
  const customHeight = even(project.height * scale);
  const outputWidth =
    presetId === 'custom' ? customWidth : (resolution.output?.width ?? customWidth);
  const outputHeight =
    presetId === 'custom' ? customHeight : (resolution.output?.height ?? customHeight);
  const outputFps = presetId === 'custom' ? fps : (resolution.output?.fps ?? fps);
  const videoBitsPerSecond =
    presetId === 'custom' ? 4_000_000 : (resolution.output?.videoBitsPerSecond ?? 4_000_000);
  const audioBitsPerSecond =
    presetId === 'custom' ? 128_000 : (resolution.output?.audioBitsPerSecond ?? 128_000);
  const selected = capabilities?.formats.find((entry) => entry.format === format) ?? null;
  const estimatedBytes = estimateExportBytes(
    duration,
    { videoBitsPerSecond, audioBitsPerSecond },
    true,
  );
  const acceptedNarration = project.narration.filter(
    (script) => script.status === 'accepted',
  ).length;

  useEffect(() => {
    const detected = detectVideoCapabilities();
    // Browser capabilities are only knowable after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCapabilities(detected);
    if (!detected.formats.some((entry) => entry.format === 'webm') && detected.formats[0]) {
      setFormat(detected.formats[0].format);
    }
  }, []);

  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = 'A video export is still recording.';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    [],
  );

  async function startExport() {
    if (!selected) {
      setError('This browser did not report a concrete video encoder.');
      return;
    }
    if (dirty) {
      setError(
        'Save the current timeline before exporting. Exports always reference a saved version.',
      );
      return;
    }
    if (duration <= 0) {
      setError('Add at least one scene before exporting.');
      return;
    }
    if (!resolution.supported) {
      setError(resolution.reason ?? 'This preset is not supported for the current canvas.');
      return;
    }
    if (outputWidth > project.width || outputHeight > project.height) {
      setError('The output resolution cannot exceed the project canvas.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    setExported(null);
    setProgress(0);
    setStage('Preparing media…');
    const controller = new AbortController();
    abortRef.current = controller;
    let resources: Awaited<ReturnType<typeof loadTimelineResources>> | null = null;
    try {
      resources = await loadTimelineResources(project.timeline);
      setStage('Recording in this browser…');
      const recorded = await recordTimeline({
        timeline: project.timeline,
        resources,
        mimeType: selected.mimeType,
        width: outputWidth,
        height: outputHeight,
        fps: outputFps,
        duration,
        videoBitsPerSecond,
        audioBitsPerSecond,
        signal: controller.signal,
        onProgress: (value) => setProgress(value),
      });
      setStage('Uploading the recording…');
      const extension = recorded.mimeType.includes('mp4') ? 'mp4' : 'webm';
      const file = new File(
        [recorded.blob],
        `${safeName(project.name)}-v${project.currentVersion}.${extension}`,
        { type: baseMime(recorded.mimeType) },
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
        throw new Error(uploadBody.error?.message ?? 'The exported video could not be uploaded.');
      }
      setStage('Verifying export provenance…');
      const response = await api.post<{ export: VideoProjectExport }>(
        `/api/video-studio/projects/${project.id}/exports`,
        {
          attachmentId: uploadBody.attachment.id,
          projectVersion: project.currentVersion,
          format: extension,
          width: outputWidth,
          height: outputHeight,
          fps: outputFps,
          durationSeconds: duration,
          presetId,
          videoBitsPerSecond,
          audioBitsPerSecond,
        },
      );
      setExported(response.export);
      onProjectChange({
        ...project,
        exports: [response.export, ...project.exports],
        exportCount: project.exportCount + 1,
      });
      setNotice(
        'Export recorded. Container, dimensions and duration were read back from the uploaded file.',
      );
      setStage(null);
      setProgress(1);
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === 'AbortError') {
        setNotice('Export cancelled. No export record was created.');
      } else {
        setError(
          caught instanceof ApiError
            ? caught.message
            : caught instanceof Error
              ? caught.message
              : 'The export failed.',
        );
      }
      setStage(null);
    } finally {
      if (resources) disposeTimelineResources(resources);
      abortRef.current = null;
      setBusy(false);
    }
  }

  const audioClips = project.timeline.tracks
    .filter((track) => track.kind === 'audio')
    .flatMap((track) => track.clips)
    .filter((clip) => clip.type === 'audio' && !clip.muted).length;

  return (
    <section className="ae-video-export" aria-label="Video export">
      <div className="ae-section__head">
        <div>
          <p className="ae-eyebrow">Delivery</p>
          <h3 className="ae-section__title">Export</h3>
          <p className="ae-muted">
            Recording runs in this browser at the saved version {project.currentVersion}. There is
            no server-side renderer.
          </p>
        </div>
        <span className={`ae-pill ae-pill--${selected ? 'positive' : 'warning'}`}>
          {capabilities === null
            ? 'detecting'
            : selected
              ? `${format.toUpperCase()} available`
              : 'export unavailable'}
        </span>
      </div>

      {capabilities ? <p className="ae-muted ae-text-xs">{capabilities.detail}</p> : null}

      <div className="ae-video-export__grid">
        <label className="ae-field">
          <span>Preset</span>
          <select
            value={presetId}
            onChange={(event) => setPresetId(event.target.value as VideoExportPresetId)}
            disabled={busy}
          >
            {VIDEO_EXPORT_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.name}
              </option>
            ))}
          </select>
        </label>
        <label className="ae-field">
          <span>Format</span>
          <select
            value={format}
            onChange={(event) => setFormat(event.target.value as VideoExportFormat)}
            disabled={busy || !capabilities}
          >
            {(capabilities?.formats ?? []).map((entry) => (
              <option key={entry.format} value={entry.format}>
                {entry.label}
              </option>
            ))}
            {capabilities && capabilities.formats.length === 0 ? (
              <option value="webm">No encoder reported</option>
            ) : null}
          </select>
        </label>
        <label className="ae-field">
          <span>Resolution</span>
          <select
            value={scale}
            onChange={(event) => setScale(Number(event.target.value))}
            disabled={busy || presetId !== 'custom'}
          >
            <option value={1}>
              {project.width}×{project.height} · full
            </option>
            <option value={0.75}>
              {even(project.width * 0.75)}×{even(project.height * 0.75)} · 75%
            </option>
            <option value={0.5}>
              {even(project.width * 0.5)}×{even(project.height * 0.5)} · 50%
            </option>
          </select>
        </label>
        <label className="ae-field">
          <span>Frame rate</span>
          <select
            value={outputFps}
            onChange={(event) => setFps(Number(event.target.value))}
            disabled={busy || presetId !== 'custom'}
          >
            {[24, 25, 30, 60].map((value) => (
              <option key={value} value={value}>
                {value} fps
              </option>
            ))}
          </select>
        </label>
        <div className="ae-video-export__summary">
          <span className="ae-muted ae-text-xs">
            {VIDEO_EXPORT_PRESETS.find((preset) => preset.id === presetId)?.name ?? 'Custom export'}
          </span>
          <strong className="ae-numeric">
            {outputWidth}×{outputHeight} · {outputFps} fps · {duration.toFixed(1)}s
          </strong>
          <span className="ae-muted ae-text-xs">
            Estimated container size {formatEstimatedSize(estimatedBytes)}
          </span>
          <span className="ae-muted ae-text-xs">
            {audioClips > 0
              ? `${audioClips} audio clip${audioClips === 1 ? '' : 's'} will be mixed`
              : 'No timeline audio'}
          </span>
        </div>
      </div>

      {dirty ? (
        <p className="ae-video-alert ae-video-alert--warning">
          The timeline has unsaved changes. Save a version before exporting.
        </p>
      ) : null}
      {capabilities?.audioContext === false && audioClips > 0 ? (
        <p className="ae-video-alert ae-video-alert--warning">
          This browser did not expose Web Audio, so timeline audio cannot be mixed here.
        </p>
      ) : null}
      {resolution.reason ? (
        <p className="ae-video-alert ae-video-alert--warning">{resolution.reason}</p>
      ) : null}
      {outputFps !== project.fps ? (
        <p className="ae-video-alert">
          The export frame rate differs from the project frame rate. Animation timing stays based on
          seconds; only frame sampling changes.
        </p>
      ) : null}
      {project.narrationRequired && acceptedNarration === 0 ? (
        <p className="ae-video-alert ae-video-alert--warning">
          Narration is required for this project, but no narration script is accepted. The export
          endpoint rejects saved versions that are not production-ready.
        </p>
      ) : null}

      <div className="ae-inline">
        <button
          type="button"
          className="ae-button ae-button--primary"
          onClick={() => void startExport()}
          disabled={busy || dirty || !selected || duration <= 0}
        >
          {busy ? `Recording ${Math.round(progress * 100)}%` : 'Export video'}
        </button>
        {busy ? (
          <button
            type="button"
            className="ae-button ae-button--quiet"
            onClick={() => abortRef.current?.abort()}
          >
            Cancel recording
          </button>
        ) : null}
      </div>

      {busy ? (
        <div className="ae-video-export__progress" aria-live="polite">
          <progress max={1} value={progress} />
          <span>{stage ?? 'Recording…'}</span>
        </div>
      ) : null}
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
      {exported ? (
        <div className="ae-video-export__result">
          <strong>Verified export record</strong>
          <span className="ae-muted ae-text-xs">
            {exported.format.toUpperCase()} · {exported.width}×{exported.height} ·{' '}
            {formatBytes(exported.fileSizeBytes)} · dimensions {exported.verification.dimensions} ·
            duration {exported.verification.duration} · audio{' '}
            {exported.verification.audio ?? 'not inspected'}
          </span>
          <a href={exported.url} download className="ae-button ae-button--sm ae-button--quiet">
            Download export
          </a>
        </div>
      ) : null}

      <div className="ae-video-export__limits">
        <h4 className="ae-section__title">Verification limits</h4>
        <ul>
          {status.export.limitations.map((limit) => (
            <li key={limit}>{limit}</li>
          ))}
          <li>
            Audio tracks are mixed through Web Audio. Audio embedded inside a video clip is not
            re-mixed.
          </li>
          <li>Closing or reloading the page cancels an in-progress recording.</li>
        </ul>
      </div>

      <div className="ae-section__head">
        <div>
          <h4 className="ae-section__title">Export history</h4>
          <p className="ae-muted">
            These records point to uploaded files and the timeline version they were rendered from.
          </p>
        </div>
      </div>
      {project.exports.length === 0 ? (
        <p className="ae-muted">No exports recorded yet.</p>
      ) : (
        <ul className="ae-video-export__history">
          {project.exports.map((entry) => (
            <li key={entry.id}>
              <div className="ae-video-export__history-head">
                <strong>
                  Version {entry.projectVersion} · {entry.format.toUpperCase()}
                  {entry.settings?.presetId ? ` · ${entry.settings.presetId}` : ''}
                </strong>
                <span className="ae-pill ae-pill--positive">
                  {entry.verification.dimensions === 'verified'
                    ? 'dimensions verified'
                    : 'signature verified'}
                </span>
              </div>
              <span className="ae-muted ae-text-xs">
                {entry.width}×{entry.height} · {entry.durationSeconds.toFixed(1)}s ·{' '}
                {formatBytes(entry.fileSizeBytes)} · {formatTime(entry.createdAt)}
              </span>
              <video src={entry.url} controls preload="metadata" playsInline>
                <track kind="captions" />
              </video>
              <a href={entry.url} download className="ae-button ae-button--sm ae-button--quiet">
                Download
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
