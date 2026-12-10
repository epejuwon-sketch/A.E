'use client';

import { useRef, useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import {
  addClip,
  makeAudioClip,
  makeImageClip,
  makeVideoClip,
  sceneDuration,
  sceneTrack,
} from '@/lib/modules/video/editor';
import type { MediaAssetSummary, MediaListResult } from '@/lib/modules/multimodal';
import { ProductionPanel } from './ProductionPanel';
import type {
  VideoProjectAsset,
  VideoProjectDetail,
  VideoStudioStatus,
  VideoTimelineDocument,
} from '@/lib/modules/video/types';

function formatBytes(value: number): string {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(0)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function AssetVisual({ asset }: { asset: MediaAssetSummary }) {
  if (asset.kind === 'image') {
    return <img src={asset.url} alt={asset.name} loading="lazy" />;
  }
  if (asset.kind === 'video') {
    return (
      <video src={`${asset.url}#t=0.1`} controls preload="metadata" playsInline>
        <track kind="captions" />
      </video>
    );
  }
  if (asset.kind === 'audio') {
    return (
      <audio src={asset.url} controls preload="metadata">
        <track kind="captions" />
        Your browser does not support audio playback.
      </audio>
    );
  }
  return <span className="ae-video-media-placeholder">{asset.kind}</span>;
}

export function MediaPanel({
  project,
  assets,
  availableMedia,
  timeline,
  time,
  status,
  onProjectChange,
  onChangeTimeline,
}: {
  project: VideoProjectDetail;
  assets: VideoProjectAsset[];
  availableMedia: MediaListResult;
  timeline: VideoTimelineDocument;
  time: number;
  status: VideoStudioStatus;
  onProjectChange: (project: VideoProjectDetail) => void;
  onChangeTimeline: (timeline: VideoTimelineDocument) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const used = new Set(assets.map((entry) => entry.asset.id));

  async function refreshProject() {
    const response = await api.get<{ project: VideoProjectDetail }>(
      `/api/video-studio/projects/${project.id}`,
    );
    onProjectChange(response.project);
  }

  async function link(asset: MediaAssetSummary) {
    setBusyId(asset.id);
    setError(null);
    try {
      const response = await api.post<{ project: VideoProjectDetail }>(
        `/api/video-studio/projects/${project.id}/assets`,
        { attachmentId: asset.id },
      );
      onProjectChange(response.project);
      setNotice(`${asset.name} linked into the project.`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The media could not be linked.');
    } finally {
      setBusyId(null);
    }
  }

  async function unlink(asset: VideoProjectAsset) {
    setBusyId(asset.asset.id);
    setError(null);
    try {
      await api.delete(`/api/video-studio/projects/${project.id}/assets/${asset.asset.id}`);
      await refreshProject();
      setNotice(`${asset.asset.name} unlinked. Existing timeline references still need removal.`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The media could not be unlinked.');
    } finally {
      setBusyId(null);
    }
  }

  async function upload(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setError(null);
    setNotice(null);
    try {
      const form = new FormData();
      form.set('conversationId', project.conversationId);
      form.set('file', file);
      const response = await fetch('/api/attachments', { method: 'POST', body: form });
      const body = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        throw new Error(body.error?.message ?? 'The media upload failed.');
      }
      await refreshProject();
      setNotice(`${file.name} uploaded into this project.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The media upload failed.');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  function addToTimeline(asset: MediaAssetSummary) {
    setError(null);
    if (asset.kind === 'image') {
      const track = sceneTrack(timeline);
      if (!track) {
        setError('This timeline has no visual track.');
        return;
      }
      onChangeTimeline(
        addClip(
          timeline,
          track.id,
          makeImageClip({
            assetId: asset.id,
            start: sceneDuration(timeline),
            duration: 4,
            title: asset.name.replace(/\.[^.]+$/, ''),
          }),
        ),
      );
      setNotice('Image added as a scene on the unsaved timeline.');
      return;
    }
    if (asset.kind === 'video') {
      const track = sceneTrack(timeline);
      if (!track) {
        setError('This timeline has no visual track.');
        return;
      }
      onChangeTimeline(
        addClip(
          timeline,
          track.id,
          makeVideoClip({
            assetId: asset.id,
            start: sceneDuration(timeline),
            duration: 5,
            title: asset.name.replace(/\.[^.]+$/, ''),
          }),
        ),
      );
      setNotice('Video added as a scene. Adjust trim and duration in the inspector.');
      return;
    }
    if (asset.kind === 'audio') {
      const track = timeline.tracks.find((entry) => entry.kind === 'audio');
      if (!track) {
        setError('This timeline has no audio track.');
        return;
      }
      onChangeTimeline(
        addClip(
          timeline,
          track.id,
          makeAudioClip({
            assetId: asset.id,
            start: Math.max(0, Math.floor(time * 10) / 10),
            duration: 8,
          }),
        ),
      );
      setNotice('Audio added at the playhead. Adjust fades and volume in the inspector.');
      return;
    }
    setError('Documents cannot be placed on a video timeline.');
  }

  return (
    <section className="ae-video-media" aria-label="Project media">
      <div className="ae-section__head">
        <div>
          <h3 className="ae-section__title">Media</h3>
          <p className="ae-muted">
            Images, video and audio from this project conversation, its linked Studio project or
            explicit links. Documents stay out of the timeline.
          </p>
        </div>
        <div className="ae-inline">
          <input
            ref={inputRef}
            type="file"
            className="ae-sr-only"
            accept="image/png,image/jpeg,image/webp,audio/wav,audio/mpeg,audio/ogg,audio/webm,video/mp4,video/webm"
            onChange={(event) => void upload(event.target.files?.[0])}
            aria-label="Upload project media"
          />
          <button
            type="button"
            className="ae-button ae-button--sm ae-button--primary"
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
          >
            {uploading ? 'Uploading…' : 'Upload media'}
          </button>
        </div>
      </div>

      <p className="ae-muted ae-text-xs">
        Video limit {formatBytes(status.upload.videoBytes)} · images{' '}
        {formatBytes(status.upload.imageBytes)} · audio {formatBytes(status.upload.audioBytes)}. MP4
        and WebM signatures are checked by the server.
      </p>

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

      {assets.length === 0 ? (
        <div className="ae-empty">
          <p className="ae-empty__title">No media in this project yet.</p>
          <p className="ae-muted">Upload a file, or link media from the library below.</p>
        </div>
      ) : (
        <ul className="ae-video-media__grid" aria-label="Project media">
          {assets.map((entry) => (
            <li key={entry.asset.id} className="ae-video-media__card">
              <AssetVisual asset={entry.asset} />
              <div className="ae-video-media__meta">
                <strong>{entry.asset.name}</strong>
                <span className="ae-muted ae-text-xs">
                  {entry.asset.kind} · {formatBytes(entry.asset.sizeBytes)} ·{' '}
                  {entry.source.replaceAll('_', ' ')}
                </span>
              </div>
              <div className="ae-inline">
                <button
                  type="button"
                  className="ae-button ae-button--sm ae-button--quiet"
                  onClick={() => addToTimeline(entry.asset)}
                >
                  {entry.asset.kind === 'audio' ? 'Add audio' : 'Add scene'}
                </button>
                {entry.linked ? (
                  <button
                    type="button"
                    className="ae-button ae-button--sm ae-button--quiet"
                    onClick={() => void unlink(entry)}
                    disabled={busyId === entry.asset.id}
                  >
                    Unlink
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="ae-section__head">
        <div>
          <h4 className="ae-section__title">Media library</h4>
          <p className="ae-muted">Latest images, video and audio across your private library.</p>
        </div>
      </div>
      {availableMedia.items.length === 0 ? (
        <p className="ae-muted">No other media is available.</p>
      ) : (
        <ul className="ae-video-media__library" aria-label="Media library">
          {availableMedia.items
            .filter((asset) => !used.has(asset.id))
            .slice(0, 24)
            .map((asset) => (
              <li key={asset.id} className="ae-video-media__library-item">
                <AssetVisual asset={asset} />
                <span>{asset.name}</span>
                <button
                  type="button"
                  className="ae-button ae-button--sm ae-button--quiet"
                  onClick={() => void link(asset)}
                  disabled={busyId === asset.id}
                >
                  {busyId === asset.id ? 'Linking…' : 'Link'}
                </button>
              </li>
            ))}
        </ul>
      )}

      <ProductionPanel
        project={project}
        assets={assets}
        status={status}
        onProjectChange={onProjectChange}
      />
    </section>
  );
}
