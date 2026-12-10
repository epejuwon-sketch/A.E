'use client';

import { useEffect, useRef, useState } from 'react';

import { updateClip } from '@/lib/modules/video/editor';
import { timelineDuration } from '@/lib/modules/video/motion';
import type { VideoClip, VideoTimelineDocument, VideoTrack } from '@/lib/modules/video/types';

interface DragState {
  clipId: string;
  mode: 'move' | 'resize';
  pointerX: number;
  start: number;
  duration: number;
}

function clipLabel(clip: VideoClip): string {
  if (clip.type === 'image' || clip.type === 'video') {
    return clip.scene.title.trim() || (clip.type === 'video' ? 'Video scene' : 'Blank scene');
  }
  if (clip.type === 'text') return clip.text.trim() || 'Title';
  return 'Audio';
}

function clipKindLabel(clip: VideoClip): string {
  if (clip.type === 'video') return 'video';
  if (clip.type === 'image') return clip.assetId ? 'image' : 'blank';
  return clip.type;
}

export function TimelineEditor({
  timeline,
  time,
  selectedClipId,
  onSelect,
  onChange,
  onSeek,
}: {
  timeline: VideoTimelineDocument;
  time: number;
  selectedClipId: string | null;
  onSelect: (clipId: string | null) => void;
  onChange: (timeline: VideoTimelineDocument) => void;
  onSeek: (time: number) => void;
}) {
  const [scale, setScale] = useState(64);
  const dragRef = useRef<DragState | null>(null);
  const duration = Math.max(timelineDuration(timeline), 8);
  const laneWidth = Math.max(480, Math.ceil(duration * scale) + 32);
  const step = scale >= 90 ? 1 : scale >= 48 ? 2 : 5;
  const marks: number[] = [];
  for (let second = 0; second <= Math.ceil(duration); second += step) marks.push(second);

  useEffect(() => {
    function move(event: PointerEvent) {
      const drag = dragRef.current;
      if (!drag) return;
      event.preventDefault();
      const delta = (event.clientX - drag.pointerX) / scale;
      if (drag.mode === 'move') {
        const next = Math.max(0, Math.round((drag.start + delta) * 10) / 10);
        onChange(updateClip(timeline, drag.clipId, (clip) => ({ ...clip, start: next })));
      } else {
        const next = Math.max(0.2, Math.round((drag.duration + delta) * 10) / 10);
        onChange(updateClip(timeline, drag.clipId, (clip) => ({ ...clip, duration: next })));
      }
    }
    function up() {
      dragRef.current = null;
    }
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [scale, timeline, onChange]);

  function toggleTrack(track: VideoTrack, field: 'hidden' | 'muted') {
    onChange({
      ...timeline,
      tracks: timeline.tracks.map((entry) =>
        entry.id === track.id ? { ...entry, [field]: !entry[field] } : entry,
      ),
    });
  }

  function changeVolume(track: VideoTrack, volume: number) {
    onChange({
      ...timeline,
      tracks: timeline.tracks.map((entry) =>
        entry.id === track.id ? { ...entry, volume } : entry,
      ),
    });
  }

  return (
    <section className="ae-timeline" aria-label="Timeline editor">
      <div className="ae-timeline__toolbar">
        <div>
          <h3 className="ae-timeline__title">Timeline</h3>
          <p className="ae-muted ae-text-xs">
            Drag clips to arrange. Drag the right edge to trim. Exact values are in the inspector.
          </p>
        </div>
        <label className="ae-timeline__zoom">
          <span>Zoom</span>
          <input
            type="range"
            min={32}
            max={180}
            step={4}
            value={scale}
            onChange={(event) => setScale(Number(event.target.value))}
            aria-label="Timeline zoom"
          />
        </label>
      </div>
      <div className="ae-timeline__scroll">
        <div className="ae-timeline__body" style={{ minWidth: laneWidth }}>
          <div className="ae-timeline__ruler-row">
            <span className="ae-timeline__gutter" />
            <div
              className="ae-timeline__ruler"
              style={{ width: laneWidth }}
              onPointerDown={(event) => {
                const bounds = event.currentTarget.getBoundingClientRect();
                onSeek(Math.max(0, (event.clientX - bounds.left) / scale));
              }}
            >
              {marks.map((second) => (
                <span key={second} className="ae-timeline__mark" style={{ left: second * scale }}>
                  {second % 60 === 0 && second > 0 ? `${Math.floor(second / 60)}m` : `${second}s`}
                </span>
              ))}
              <span className="ae-timeline__playhead" style={{ left: time * scale }} />
            </div>
          </div>

          {timeline.tracks.map((track) => (
            <div className="ae-timeline__track" key={track.id}>
              <div className="ae-timeline__gutter ae-timeline__track-head">
                <div>
                  <span className="ae-timeline__track-name">{track.name}</span>
                  <span className="ae-timeline__track-kind">{track.kind}</span>
                </div>
                <div className="ae-timeline__track-actions">
                  {track.kind === 'audio' ? (
                    <button
                      type="button"
                      className="ae-button ae-button--sm ae-button--quiet"
                      onClick={() => toggleTrack(track, 'muted')}
                      aria-pressed={track.muted}
                    >
                      {track.muted ? 'Muted' : 'Mute'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="ae-button ae-button--sm ae-button--quiet"
                      onClick={() => toggleTrack(track, 'hidden')}
                      aria-pressed={track.hidden}
                    >
                      {track.hidden ? 'Hidden' : 'Hide'}
                    </button>
                  )}
                </div>
                {track.kind === 'audio' ? (
                  <label className="ae-timeline__volume">
                    <span className="ae-sr-only">Track volume</span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={track.volume}
                      onChange={(event) => changeVolume(track, Number(event.target.value))}
                      aria-label={`${track.name} volume`}
                    />
                  </label>
                ) : null}
              </div>
              <div
                className="ae-timeline__lane"
                style={{ width: laneWidth }}
                onPointerDown={(event) => {
                  if (event.target !== event.currentTarget) return;
                  const bounds = event.currentTarget.getBoundingClientRect();
                  onSelect(null);
                  onSeek(Math.max(0, (event.clientX - bounds.left) / scale));
                }}
              >
                <span
                  className="ae-timeline__grid"
                  style={{ backgroundSize: `${scale * (step === 1 ? 1 : step)}px 100%` }}
                />
                {track.clips.length === 0 ? (
                  <span className="ae-timeline__empty">Drop or add a {track.kind} clip</span>
                ) : null}
                {[...track.clips]
                  .sort((left, right) => left.start - right.start)
                  .map((clip) => (
                    <div
                      key={clip.id}
                      className={`ae-timeline-clip ae-timeline-clip--${clip.type}${
                        selectedClipId === clip.id ? ' is-selected' : ''
                      }`}
                      style={{
                        left: clip.start * scale,
                        width: Math.max(26, clip.duration * scale - 2),
                      }}
                      role="button"
                      tabIndex={0}
                      aria-label={`${clipKindLabel(clip)} clip, ${clipLabel(clip)}, starts ${clip.start.toFixed(1)} seconds`}
                      onPointerDown={(event) => {
                        event.stopPropagation();
                        onSelect(clip.id);
                        dragRef.current = {
                          clipId: clip.id,
                          mode: 'move',
                          pointerX: event.clientX,
                          start: clip.start,
                          duration: clip.duration,
                        };
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          onSelect(clip.id);
                        }
                        if (event.key === 'Delete' || event.key === 'Backspace') {
                          event.preventDefault();
                          onChange({
                            ...timeline,
                            tracks: timeline.tracks.map((entry) => ({
                              ...entry,
                              clips: entry.clips.filter((entryClip) => entryClip.id !== clip.id),
                            })),
                          });
                          onSelect(null);
                        }
                      }}
                    >
                      <span className="ae-timeline-clip__kind">{clipKindLabel(clip)}</span>
                      <span className="ae-timeline-clip__label">{clipLabel(clip)}</span>
                      <span
                        className="ae-timeline-clip__resize"
                        role="separator"
                        aria-label="Resize clip"
                        onPointerDown={(event) => {
                          event.stopPropagation();
                          onSelect(clip.id);
                          dragRef.current = {
                            clipId: clip.id,
                            mode: 'resize',
                            pointerX: event.clientX,
                            start: clip.start,
                            duration: clip.duration,
                          };
                        }}
                      />
                    </div>
                  ))}
                <span className="ae-timeline__playhead" style={{ left: time * scale }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
