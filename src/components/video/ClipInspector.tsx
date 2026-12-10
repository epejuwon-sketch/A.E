'use client';

import { removeClip, updateClip } from '@/lib/modules/video/editor';
import type {
  VideoAnimationPreset,
  VideoClip,
  VideoTextClip,
  VideoTimelineDocument,
} from '@/lib/modules/video/types';

const PRESETS: Array<{ value: VideoAnimationPreset; label: string }> = [
  { value: 'none', label: 'Still' },
  { value: 'fade', label: 'Fade' },
  { value: 'slide_left', label: 'Slide left' },
  { value: 'slide_up', label: 'Slide up' },
  { value: 'scale_in', label: 'Scale in' },
  { value: 'ken_burns', label: 'Slow push' },
];

function num(value: string, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function ClipInspector({
  timeline,
  clip,
  onChange,
  onSelect,
}: {
  timeline: VideoTimelineDocument;
  clip: VideoClip | null;
  onChange: (timeline: VideoTimelineDocument) => void;
  onSelect: (clipId: string | null) => void;
}) {
  if (!clip) {
    return (
      <section className="ae-card ae-video-inspector" aria-label="Clip inspector">
        <h3 className="ae-section__title">Inspector</h3>
        <p className="ae-muted">
          Select a clip to edit timing, transitions, motion, titles and audio.
        </p>
      </section>
    );
  }

  const patch = (update: (entry: VideoClip) => VideoClip) =>
    onChange(updateClip(timeline, clip.id, update));

  const currentMotion = 'motion' in clip ? clip.motion : null;
  const setMotion = (update: {
    preset?: VideoAnimationPreset;
    inDuration?: number;
    outDuration?: number;
  }) => {
    patch((entry) =>
      'motion' in entry ? { ...entry, motion: { ...entry.motion, ...update } } : entry,
    );
  };
  const motion = currentMotion ? (
    <div className="ae-video-inspector__grid">
      <label className="ae-field">
        <span>Motion</span>
        <select
          value={currentMotion.preset}
          onChange={(event) => setMotion({ preset: event.target.value as VideoAnimationPreset })}
        >
          {PRESETS.map((preset) => (
            <option key={preset.value} value={preset.value}>
              {preset.label}
            </option>
          ))}
        </select>
      </label>
      <label className="ae-field">
        <span>In (s)</span>
        <input
          type="number"
          min={0}
          max={10}
          step={0.1}
          value={currentMotion.inDuration}
          onChange={(event) => setMotion({ inDuration: Math.max(0, num(event.target.value, 0)) })}
        />
      </label>
      <label className="ae-field">
        <span>Out (s)</span>
        <input
          type="number"
          min={0}
          max={10}
          step={0.1}
          value={currentMotion.outDuration}
          onChange={(event) => setMotion({ outDuration: Math.max(0, num(event.target.value, 0)) })}
        />
      </label>
    </div>
  ) : null;

  return (
    <section className="ae-card ae-video-inspector" aria-label="Clip inspector">
      <div className="ae-section__head">
        <div>
          <p className="ae-eyebrow">{clip.type} clip</p>
          <h3 className="ae-section__title">Inspector</h3>
        </div>
        <button
          type="button"
          className="ae-button ae-button--sm ae-button--quiet"
          onClick={() => {
            onChange(removeClip(timeline, clip.id));
            onSelect(null);
          }}
        >
          Remove clip
        </button>
      </div>

      <div className="ae-video-inspector__grid">
        <label className="ae-field">
          <span>Start (s)</span>
          <input
            type="number"
            min={0}
            step={0.1}
            value={clip.start}
            onChange={(event) =>
              patch((entry) => ({
                ...entry,
                start: Math.max(0, num(event.target.value, entry.start)),
              }))
            }
          />
        </label>
        <label className="ae-field">
          <span>Duration (s)</span>
          <input
            type="number"
            min={0.2}
            step={0.1}
            value={clip.duration}
            onChange={(event) =>
              patch((entry) => ({
                ...entry,
                duration: Math.max(0.2, num(event.target.value, entry.duration)),
              }))
            }
          />
        </label>
        {clip.type !== 'audio' ? (
          <>
            <label className="ae-field">
              <span>Transition</span>
              <select
                value={clip.transition.kind}
                onChange={(event) =>
                  patch((entry) => ({
                    ...entry,
                    transition: {
                      ...entry.transition,
                      kind: event.target.value === 'fade' ? 'fade' : 'cut',
                    },
                  }))
                }
              >
                <option value="cut">Cut</option>
                <option value="fade">Fade from black</option>
              </select>
            </label>
            <label className="ae-field">
              <span>Transition (s)</span>
              <input
                type="number"
                min={0}
                max={5}
                step={0.1}
                value={clip.transition.duration}
                onChange={(event) =>
                  patch((entry) => ({
                    ...entry,
                    transition: {
                      ...entry.transition,
                      duration: Math.max(0, num(event.target.value, 0)),
                    },
                  }))
                }
              />
            </label>
          </>
        ) : null}
      </div>

      {clip.type === 'image' || clip.type === 'video' ? (
        <fieldset className="ae-video-inspector__group">
          <legend>Scene and frame</legend>
          <label className="ae-field">
            <span>Scene title</span>
            <input
              value={clip.scene.title}
              maxLength={200}
              placeholder="Untitled scene"
              onChange={(event) =>
                patch((entry) =>
                  entry.type === 'image' || entry.type === 'video'
                    ? { ...entry, scene: { ...entry.scene, title: event.target.value } }
                    : entry,
                )
              }
            />
          </label>
          <label className="ae-field">
            <span>Scene description</span>
            <textarea
              rows={2}
              value={clip.scene.description}
              maxLength={2000}
              onChange={(event) =>
                patch((entry) =>
                  entry.type === 'image' || entry.type === 'video'
                    ? { ...entry, scene: { ...entry.scene, description: event.target.value } }
                    : entry,
                )
              }
            />
          </label>
          <label className="ae-field">
            <span>Notes</span>
            <textarea
              rows={2}
              value={clip.scene.notes}
              maxLength={2000}
              onChange={(event) =>
                patch((entry) =>
                  entry.type === 'image' || entry.type === 'video'
                    ? { ...entry, scene: { ...entry.scene, notes: event.target.value } }
                    : entry,
                )
              }
            />
          </label>
          <div className="ae-video-inspector__grid">
            <label className="ae-field">
              <span>Fit</span>
              <select
                value={clip.fit}
                onChange={(event) =>
                  patch((entry) =>
                    entry.type === 'image' || entry.type === 'video'
                      ? { ...entry, fit: event.target.value === 'contain' ? 'contain' : 'cover' }
                      : entry,
                  )
                }
              >
                <option value="cover">Cover</option>
                <option value="contain">Contain</option>
              </select>
            </label>
            <label className="ae-field">
              <span>Radius</span>
              <input
                type="number"
                min={0}
                max={512}
                value={clip.radius}
                onChange={(event) =>
                  patch((entry) =>
                    entry.type === 'image' || entry.type === 'video'
                      ? { ...entry, radius: Math.max(0, num(event.target.value, 0)) }
                      : entry,
                  )
                }
              />
            </label>
            <label className="ae-field">
              <span>Opacity</span>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={clip.opacity}
                onChange={(event) =>
                  patch((entry) =>
                    entry.type === 'image' || entry.type === 'video'
                      ? { ...entry, opacity: Number(event.target.value) }
                      : entry,
                  )
                }
              />
            </label>
          </div>
          {motion}
          {clip.type === 'video' ? (
            <label className="ae-field">
              <span>Source trim (s)</span>
              <input
                type="number"
                min={0}
                step={0.1}
                value={clip.trimStart}
                onChange={(event) =>
                  patch((entry) =>
                    entry.type === 'video'
                      ? { ...entry, trimStart: Math.max(0, num(event.target.value, 0)) }
                      : entry,
                  )
                }
              />
            </label>
          ) : null}
          {clip.type === 'image' && clip.assetId ? (
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--quiet"
              onClick={() =>
                patch((entry) => (entry.type === 'image' ? { ...entry, assetId: null } : entry))
              }
            >
              Make this a blank scene
            </button>
          ) : null}
        </fieldset>
      ) : null}

      {clip.type === 'text' ? (
        <fieldset className="ae-video-inspector__group">
          <legend>Title</legend>
          <label className="ae-field">
            <span>Text</span>
            <textarea
              rows={3}
              maxLength={500}
              value={clip.text}
              onChange={(event) =>
                patch((entry) =>
                  entry.type === 'text' ? { ...entry, text: event.target.value } : entry,
                )
              }
            />
          </label>
          <div className="ae-video-inspector__grid">
            <label className="ae-field">
              <span>Font</span>
              <select
                value={clip.fontFamily}
                onChange={(event) =>
                  patch((entry) =>
                    entry.type === 'text'
                      ? {
                          ...entry,
                          fontFamily: event.target.value as VideoTextClip['fontFamily'],
                        }
                      : entry,
                  )
                }
              >
                <option value="orbitron">Orbitron</option>
                <option value="oxanium">Oxanium</option>
                <option value="inter">Inter</option>
                <option value="georgia">Georgia</option>
                <option value="mono">Monospace</option>
              </select>
            </label>
            <label className="ae-field">
              <span>Size (px)</span>
              <input
                type="number"
                min={8}
                max={512}
                value={clip.fontSize}
                onChange={(event) =>
                  patch((entry) =>
                    entry.type === 'text'
                      ? { ...entry, fontSize: Math.max(8, num(event.target.value, 64)) }
                      : entry,
                  )
                }
              />
            </label>
            <label className="ae-field">
              <span>Weight</span>
              <select
                value={clip.fontWeight}
                onChange={(event) =>
                  patch((entry) =>
                    entry.type === 'text'
                      ? {
                          ...entry,
                          fontWeight: Number(event.target.value) as VideoTextClip['fontWeight'],
                        }
                      : entry,
                  )
                }
              >
                <option value={400}>Regular</option>
                <option value={500}>Medium</option>
                <option value={600}>Semibold</option>
                <option value={700}>Bold</option>
              </select>
            </label>
            <label className="ae-field">
              <span>Position</span>
              <select
                value={clip.position}
                onChange={(event) =>
                  patch((entry) =>
                    entry.type === 'text'
                      ? { ...entry, position: event.target.value as VideoTextClip['position'] }
                      : entry,
                  )
                }
              >
                <option value="upper">Upper</option>
                <option value="center">Centre</option>
                <option value="lower">Lower</option>
              </select>
            </label>
            <label className="ae-field">
              <span>Align</span>
              <select
                value={clip.align}
                onChange={(event) =>
                  patch((entry) =>
                    entry.type === 'text'
                      ? { ...entry, align: event.target.value as VideoTextClip['align'] }
                      : entry,
                  )
                }
              >
                <option value="left">Left</option>
                <option value="center">Centre</option>
                <option value="right">Right</option>
              </select>
            </label>
            <label className="ae-field">
              <span>Colour</span>
              <input
                type="color"
                value={clip.color}
                onChange={(event) =>
                  patch((entry) =>
                    entry.type === 'text' ? { ...entry, color: event.target.value } : entry,
                  )
                }
              />
            </label>
            <label className="ae-field">
              <span>Background</span>
              <select
                value={clip.backgroundColor ? 'solid' : 'none'}
                onChange={(event) =>
                  patch((entry) =>
                    entry.type === 'text'
                      ? {
                          ...entry,
                          backgroundColor:
                            event.target.value === 'none'
                              ? null
                              : (entry.backgroundColor ?? '#070708'),
                        }
                      : entry,
                  )
                }
              >
                <option value="none">None</option>
                <option value="solid">Solid</option>
              </select>
            </label>
            {clip.backgroundColor ? (
              <label className="ae-field">
                <span>Background colour</span>
                <input
                  type="color"
                  value={clip.backgroundColor}
                  onChange={(event) =>
                    patch((entry) =>
                      entry.type === 'text'
                        ? { ...entry, backgroundColor: event.target.value }
                        : entry,
                    )
                  }
                />
              </label>
            ) : null}
          </div>
          {motion}
        </fieldset>
      ) : null}

      {clip.type === 'audio' ? (
        <fieldset className="ae-video-inspector__group">
          <legend>Audio</legend>
          <div className="ae-video-inspector__grid">
            <label className="ae-field">
              <span>Source trim (s)</span>
              <input
                type="number"
                min={0}
                step={0.1}
                value={clip.trimStart}
                onChange={(event) =>
                  patch((entry) =>
                    entry.type === 'audio'
                      ? { ...entry, trimStart: Math.max(0, num(event.target.value, 0)) }
                      : entry,
                  )
                }
              />
            </label>
            <label className="ae-field">
              <span>Volume</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={clip.volume}
                onChange={(event) =>
                  patch((entry) =>
                    entry.type === 'audio'
                      ? { ...entry, volume: Number(event.target.value) }
                      : entry,
                  )
                }
              />
            </label>
            <label className="ae-field">
              <span>Fade in (s)</span>
              <input
                type="number"
                min={0}
                max={30}
                step={0.1}
                value={clip.fadeIn}
                onChange={(event) =>
                  patch((entry) =>
                    entry.type === 'audio'
                      ? { ...entry, fadeIn: Math.max(0, num(event.target.value, 0)) }
                      : entry,
                  )
                }
              />
            </label>
            <label className="ae-field">
              <span>Fade out (s)</span>
              <input
                type="number"
                min={0}
                max={30}
                step={0.1}
                value={clip.fadeOut}
                onChange={(event) =>
                  patch((entry) =>
                    entry.type === 'audio'
                      ? { ...entry, fadeOut: Math.max(0, num(event.target.value, 0)) }
                      : entry,
                  )
                }
              />
            </label>
          </div>
          <button
            type="button"
            className="ae-button ae-button--sm ae-button--quiet"
            aria-pressed={clip.muted}
            onClick={() =>
              patch((entry) => (entry.type === 'audio' ? { ...entry, muted: !entry.muted } : entry))
            }
          >
            {clip.muted ? 'Unmute clip' : 'Mute clip'}
          </button>
        </fieldset>
      ) : null}
    </section>
  );
}
