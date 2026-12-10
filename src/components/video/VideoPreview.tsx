'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import { audioGain, timelineDuration } from '@/lib/modules/video/motion';
import {
  disposeTimelineResources,
  loadTimelineResources,
  renderTimelineFrame,
  syncVideoPlayback,
  type TimelineResources,
} from '@/lib/modules/video/render';
import type { VideoTimelineDocument } from '@/lib/modules/video/types';

function formatTime(value: number): string {
  const total = Math.max(0, value);
  const minutes = Math.floor(total / 60);
  const seconds = Math.floor(total % 60);
  const tenths = Math.floor((total % 1) * 10);
  return `${minutes}:${String(seconds).padStart(2, '0')}.${tenths}`;
}

function seekAudio(element: HTMLAudioElement, target: number): void {
  element.currentTime = target;
}

function setAudioVolume(element: HTMLAudioElement, value: number): void {
  element.volume = value;
}

function resourceKey(timeline: VideoTimelineDocument): string {
  const imageIds = new Set<string>();
  const videoIds: string[] = [];
  const audioIds = new Set<string>();
  for (const track of timeline.tracks) {
    for (const clip of track.clips) {
      if (clip.type === 'image' && clip.assetId) imageIds.add(clip.assetId);
      if (clip.type === 'video') videoIds.push(`${clip.id}:${clip.assetId}`);
      if (clip.type === 'audio') audioIds.add(clip.assetId);
    }
  }
  return JSON.stringify({
    images: [...imageIds].sort(),
    videos: videoIds.sort(),
    audio: [...audioIds].sort(),
  });
}

export function VideoPreview({
  timeline,
  time,
  playing,
  onTimeChange,
  onPlayingChange,
}: {
  timeline: VideoTimelineDocument;
  time: number;
  playing: boolean;
  onTimeChange: (time: number) => void;
  onPlayingChange: (playing: boolean) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const resourcesRef = useRef<TimelineResources>({ images: new Map(), videos: new Map() });
  const audioRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const timeRef = useRef(time);
  const timelineRef = useRef(timeline);
  const [ready, setReady] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const duration = timelineDuration(timeline);
  const key = useMemo(() => resourceKey(timeline), [timeline]);

  useEffect(() => {
    timeRef.current = time;
  }, [time]);

  useEffect(() => {
    timelineRef.current = timeline;
  }, [timeline]);

  useEffect(() => {
    let disposed = false;
    // A new asset set needs the loading state immediately.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReady(false);
    setMediaError(null);
    const previous = resourcesRef.current;
    void loadTimelineResources(timeline).then((resources) => {
      if (disposed) {
        disposeTimelineResources(resources);
        return;
      }
      disposeTimelineResources(previous);
      resourcesRef.current = resources;
      setReady(true);
      const expectedImages = new Set(
        timeline.tracks.flatMap((track) =>
          track.clips
            .filter((clip) => clip.type === 'image' && clip.assetId)
            .map((clip) => (clip.type === 'image' ? clip.assetId : null))
            .filter((id): id is string => Boolean(id)),
        ),
      );
      const expectedVideos = timeline.tracks.flatMap((track) =>
        track.clips.filter((clip) => clip.type === 'video'),
      );
      if (
        resources.images.size < expectedImages.size ||
        resources.videos.size < expectedVideos.length
      ) {
        setMediaError(
          'One or more media sources could not be decoded for preview. The timeline is unchanged.',
        );
      }
    });
    return () => {
      disposed = true;
    };
    // Resource loading depends on asset identities, not clip start times.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    const ids = new Set<string>();
    for (const track of timeline.tracks) {
      if (track.kind !== 'audio') continue;
      for (const clip of track.clips) if (clip.type === 'audio') ids.add(clip.assetId);
    }
    const current = audioRef.current;
    for (const [assetId, element] of current) {
      if (!ids.has(assetId)) {
        element.pause();
        element.remove();
        current.delete(assetId);
      }
    }
    for (const assetId of ids) {
      if (current.has(assetId)) continue;
      const element = new Audio(`/api/attachments/${assetId}`);
      element.preload = 'auto';
      element.crossOrigin = 'anonymous';
      current.set(assetId, element);
    }
    return () => {
      for (const element of current.values()) {
        element.pause();
        element.remove();
      }
      current.clear();
    };
  }, [timeline]);

  function draw(seconds: number, isPlaying: boolean): void {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const current = timelineRef.current;
    if (canvas.width !== current.canvas.width) canvas.width = current.canvas.width;
    if (canvas.height !== current.canvas.height) canvas.height = current.canvas.height;
    syncVideoPlayback(current, seconds, resourcesRef.current, isPlaying);
    renderTimelineFrame(context, current, seconds, resourcesRef.current);
    syncAudio(current, seconds, isPlaying);
  }

  function syncAudio(current: VideoTimelineDocument, seconds: number, isPlaying: boolean): void {
    const active = new Map<
      string,
      {
        clipId: string;
        trimStart: number;
        volume: number;
        fadeIn: number;
        fadeOut: number;
        duration: number;
        start: number;
        muted: boolean;
        trackVolume: number;
      }
    >();
    for (const track of current.tracks) {
      if (track.kind !== 'audio' || track.muted) continue;
      for (const clip of track.clips) {
        if (clip.type !== 'audio' || clip.muted) continue;
        if (seconds + 0.001 >= clip.start && seconds < clip.start + clip.duration) {
          active.set(clip.assetId, {
            clipId: clip.id,
            trimStart: clip.trimStart,
            volume: clip.volume,
            fadeIn: clip.fadeIn,
            fadeOut: clip.fadeOut,
            duration: clip.duration,
            start: clip.start,
            muted: clip.muted,
            trackVolume: track.volume,
          });
        }
      }
    }
    for (const [assetId, element] of audioRef.current) {
      const config = active.get(assetId);
      if (!config) {
        element.pause();
        continue;
      }
      const target = config.trimStart + Math.max(0, seconds - config.start);
      if (element.getAttribute('data-clip-id') !== config.clipId) {
        element.setAttribute('data-clip-id', config.clipId);
        element.setAttribute('src', `/api/attachments/${assetId}`);
        seekAudio(element, target);
      } else if (Math.abs(element.currentTime - target) > 0.35) {
        seekAudio(element, target);
      }
      setAudioVolume(element, audioGain(config, config.trackVolume, seconds, config.start));
      if (isPlaying && element.paused) {
        void element.play().catch(() => undefined);
      } else if (!isPlaying && !element.paused) {
        element.pause();
      }
    }
  }

  useEffect(() => {
    if (!ready) return;
    draw(time, false);
    // The drawing call reads refs and the latest timeline; rerun on explicit changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, time, timeline]);

  useEffect(() => {
    if (!playing || !ready) {
      draw(time, false);
      return;
    }
    const startedAt = performance.now() - timeRef.current * 1000;
    let lastEmit = 0;
    let frame = 0;
    const tick = () => {
      const elapsed = (performance.now() - startedAt) / 1000;
      const seconds = Math.min(duration, Math.max(0, elapsed));
      draw(seconds, true);
      if (performance.now() - lastEmit > 80) {
        lastEmit = performance.now();
        onTimeChange(seconds);
      }
      if (seconds >= duration) {
        onTimeChange(duration);
        onPlayingChange(false);
        draw(duration, false);
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, ready, duration]);

  useEffect(() => {
    if (!playing) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'Space' && event.target === document.body) {
        event.preventDefault();
        onPlayingChange(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [playing, onPlayingChange]);

  useEffect(
    () => () => {
      disposeTimelineResources(resourcesRef.current);
    },
    [],
  );

  return (
    <div className="ae-video-preview">
      <div className="ae-video-preview__frame">
        <canvas
          ref={canvasRef}
          width={timeline.canvas.width}
          height={timeline.canvas.height}
          aria-label="Video timeline preview"
        />
        {!ready ? <span className="ae-video-preview__loading">Preparing preview…</span> : null}
      </div>
      <div className="ae-video-preview__controls">
        <button
          type="button"
          className="ae-button ae-button--sm ae-button--primary"
          onClick={() => onPlayingChange(!playing)}
          disabled={duration <= 0}
        >
          {playing ? 'Pause' : 'Play'}
        </button>
        <button
          type="button"
          className="ae-button ae-button--sm ae-button--quiet"
          onClick={() => {
            onPlayingChange(false);
            onTimeChange(0);
          }}
          disabled={time <= 0 && !playing}
        >
          Restart
        </button>
        <label className="ae-video-preview__scrub">
          <span className="ae-sr-only">Preview position</span>
          <input
            type="range"
            min={0}
            max={Math.max(duration, 0.1)}
            step={0.05}
            value={Math.min(time, duration)}
            onChange={(event) => {
              onPlayingChange(false);
              onTimeChange(Number(event.target.value));
            }}
          />
        </label>
        <span className="ae-video-preview__time ae-numeric">
          {formatTime(time)} / {formatTime(duration)}
        </span>
      </div>
      {mediaError ? (
        <p className="ae-video-alert ae-video-alert--warning" role="status">
          {mediaError}
        </p>
      ) : null}
      <p className="ae-video-preview__note">
        Preview runs locally in this browser. No server video decoder is in use.
      </p>
    </div>
  );
}
