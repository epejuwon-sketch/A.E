'use client';

import {
  addClip,
  makeImageClip,
  moveScene,
  reflowSceneTrack,
  sceneClips,
  sceneDuration,
  sceneTitle,
} from '@/lib/modules/video/editor';
import { updateClip } from '@/lib/modules/video/editor';
import { sceneTrack } from '@/lib/modules/video/editor';
import type { VideoProjectAsset, VideoTimelineDocument } from '@/lib/modules/video/types';

export function StoryboardPanel({
  timeline,
  assets,
  onChange,
  onSelect,
  onSeek,
}: {
  timeline: VideoTimelineDocument;
  assets: VideoProjectAsset[];
  onChange: (timeline: VideoTimelineDocument) => void;
  onSelect: (clipId: string | null) => void;
  onSeek: (time: number) => void;
}) {
  const scenes = sceneClips(timeline);
  const assetsById = new Map(assets.map((entry) => [entry.asset.id, entry.asset]));

  function addScene() {
    const track = sceneTrack(timeline);
    if (!track) return;
    const duration = sceneDuration(timeline);
    onChange(
      addClip(
        timeline,
        track.id,
        makeImageClip({ assetId: null, start: duration, duration: 4, title: 'New scene' }),
      ),
    );
    onSeek(duration);
  }

  return (
    <section className="ae-video-storyboard" aria-label="Storyboard">
      <div className="ae-section__head">
        <div>
          <h3 className="ae-section__title">Storyboard</h3>
          <p className="ae-muted">
            The first visual track is the scene order. Reorder scenes without touching other layers.
          </p>
        </div>
        <div className="ae-inline">
          <button
            type="button"
            className="ae-button ae-button--sm ae-button--quiet"
            onClick={addScene}
          >
            Add blank scene
          </button>
          <button
            type="button"
            className="ae-button ae-button--sm ae-button--quiet"
            onClick={() => onChange(reflowSceneTrack(timeline))}
            disabled={scenes.length < 2}
          >
            Remove gaps
          </button>
        </div>
      </div>

      {scenes.length === 0 ? (
        <div className="ae-empty">
          <p className="ae-empty__title">No scenes yet.</p>
          <p className="ae-muted">
            Add a blank scene, link media from the Media tab, or apply a storyboard draft.
          </p>
        </div>
      ) : (
        <ol className="ae-video-storyboard__list">
          {scenes.map(({ clip }, index) => {
            const asset = clip.assetId ? assetsById.get(clip.assetId) : null;
            return (
              <li key={clip.id} className="ae-video-storyboard__scene">
                <div className="ae-video-storyboard__thumb" aria-hidden={!asset}>
                  {asset?.kind === 'image' ? (
                    <img src={asset.url} alt="" loading="lazy" />
                  ) : asset?.kind === 'video' ? (
                    <video src={`${asset.url}#t=0.1`} muted preload="metadata" playsInline>
                      <track kind="captions" />
                    </video>
                  ) : (
                    <span>{String(index + 1).padStart(2, '0')}</span>
                  )}
                </div>
                <div className="ae-video-storyboard__body">
                  <div className="ae-video-storyboard__head">
                    <span className="ae-video-storyboard__index">Scene {index + 1}</span>
                    <div className="ae-inline">
                      <button
                        type="button"
                        className="ae-button ae-button--sm ae-button--quiet"
                        onClick={() => {
                          onSelect(clip.id);
                          onSeek(clip.start);
                        }}
                      >
                        Inspect
                      </button>
                      <button
                        type="button"
                        className="ae-button ae-button--sm ae-button--quiet"
                        onClick={() => onChange(moveScene(timeline, clip.id, -1))}
                        disabled={index === 0}
                        aria-label={`Move scene ${index + 1} earlier`}
                      >
                        Up
                      </button>
                      <button
                        type="button"
                        className="ae-button ae-button--sm ae-button--quiet"
                        onClick={() => onChange(moveScene(timeline, clip.id, 1))}
                        disabled={index === scenes.length - 1}
                        aria-label={`Move scene ${index + 1} later`}
                      >
                        Down
                      </button>
                    </div>
                  </div>
                  <label className="ae-field">
                    <span>Title</span>
                    <input
                      value={clip.scene.title}
                      maxLength={200}
                      placeholder={sceneTitle(clip)}
                      onChange={(event) =>
                        onChange(
                          updateClip(timeline, clip.id, (entry) =>
                            entry.type === 'image' || entry.type === 'video'
                              ? {
                                  ...entry,
                                  scene: { ...entry.scene, title: event.target.value },
                                }
                              : entry,
                          ),
                        )
                      }
                    />
                  </label>
                  <label className="ae-field">
                    <span>Description</span>
                    <textarea
                      rows={2}
                      value={clip.scene.description}
                      maxLength={2000}
                      onChange={(event) =>
                        onChange(
                          updateClip(timeline, clip.id, (entry) =>
                            entry.type === 'image' || entry.type === 'video'
                              ? {
                                  ...entry,
                                  scene: { ...entry.scene, description: event.target.value },
                                }
                              : entry,
                          ),
                        )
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
                      onChange={(event) => {
                        const duration = Math.max(0.2, Number(event.target.value) || clip.duration);
                        onChange(
                          updateClip(timeline, clip.id, (entry) => ({ ...entry, duration })),
                        );
                      }}
                    />
                  </label>
                  <span className="ae-muted ae-text-xs">
                    Starts {clip.start.toFixed(1)}s ·{' '}
                    {clip.type === 'video' ? 'video' : asset ? 'image' : 'blank'}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
