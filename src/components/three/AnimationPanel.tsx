'use client';

import type {
  ThreeAnimation,
  ThreeAnimationProperty,
  ThreeSceneDocument,
} from '@/lib/modules/three/types';

export function AnimationPanel({
  scene,
  selectedObjectId,
  animationId,
  time,
  playing,
  onSelect,
  onTime,
  onPlaying,
  onAdd,
  onUpdate,
  onDelete,
}: {
  scene: ThreeSceneDocument;
  selectedObjectId: string | null;
  animationId: string | null;
  time: number;
  playing: boolean;
  onSelect: (id: string | null) => void;
  onTime: (time: number) => void;
  onPlaying: (playing: boolean) => void;
  onAdd: () => void;
  onUpdate: (animation: ThreeAnimation) => void;
  onDelete: () => void;
}) {
  const animation = scene.animations.find((entry) => entry.id === animationId) ?? null;
  const selectedObject = selectedObjectId
    ? scene.objects.find((entry) => entry.id === selectedObjectId)
    : null;

  function updateTrack(
    index: number,
    update: (track: ThreeAnimation['tracks'][number]) => ThreeAnimation['tracks'][number],
  ) {
    if (!animation) return;
    onUpdate({
      ...animation,
      tracks: animation.tracks.map((track, trackIndex) =>
        trackIndex === index ? update(track) : track,
      ),
    });
  }

  return (
    <div className="ae-three-panel">
      <div className="ae-three-panel__head">
        <div>
          <p className="ae-three-panel__eyebrow">Animation</p>
          <h2>Keyframes</h2>
        </div>
        <span className="ae-three-count">{scene.animations.length}</span>
      </div>
      <div className="ae-three-actions">
        <button
          type="button"
          className="ae-button ae-button--sm"
          onClick={onAdd}
          disabled={!selectedObject}
        >
          New animation
        </button>
        <button
          type="button"
          className="ae-button ae-button--sm ae-button--quiet"
          onClick={onDelete}
          disabled={!animation}
        >
          Delete
        </button>
      </div>
      {scene.animations.length === 0 ? (
        <p className="ae-three-empty">
          Select an object and create an animation. A default rotation keyframe pair is added.
        </p>
      ) : (
        <label className="ae-three-field">
          <span>Animation</span>
          <select
            value={animationId ?? ''}
            onChange={(event) => {
              onSelect(event.target.value || null);
              onTime(0);
              onPlaying(false);
            }}
          >
            <option value="">Choose an animation</option>
            {scene.animations.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {animation ? (
        <>
          <div className="ae-three-grid2">
            <label className="ae-three-field">
              <span>Name</span>
              <input
                type="text"
                value={animation.name}
                onChange={(event) => onUpdate({ ...animation, name: event.target.value })}
              />
            </label>
            <label className="ae-three-field">
              <span>Duration (s)</span>
              <input
                type="number"
                min={0.1}
                max={120}
                step={0.1}
                value={animation.duration}
                onChange={(event) =>
                  onUpdate({ ...animation, duration: Math.max(0.1, Number(event.target.value)) })
                }
              />
            </label>
          </div>
          <label className="ae-three-toggle">
            <input
              type="checkbox"
              checked={animation.loop}
              onChange={(event) => onUpdate({ ...animation, loop: event.target.checked })}
            />
            Loop
          </label>
          <div className="ae-three-playback">
            <button
              type="button"
              className="ae-button ae-button--sm"
              onClick={() => onPlaying(!playing)}
            >
              {playing ? 'Pause' : 'Play'}
            </button>
            <input
              type="range"
              min={0}
              max={animation.duration}
              step={0.01}
              value={Math.min(time, animation.duration)}
              aria-label="Animation time"
              onChange={(event) => {
                onPlaying(false);
                onTime(Number(event.target.value));
              }}
            />
            <span>{time.toFixed(2)}s</span>
          </div>
          {animation.tracks.map((track, trackIndex) => {
            const object = scene.objects.find((entry) => entry.id === track.objectId);
            return (
              <section className="ae-three-subsection" key={`${track.objectId}-${track.property}`}>
                <div className="ae-three-track-head">
                  <h3>
                    {object?.name ?? track.objectId} · {track.property}
                  </h3>
                  <button
                    type="button"
                    className="ae-button ae-button--sm ae-button--quiet"
                    onClick={() =>
                      onUpdate({
                        ...animation,
                        tracks: animation.tracks.filter((_, index) => index !== trackIndex),
                      })
                    }
                  >
                    Remove
                  </button>
                </div>
                <table className="ae-three-keyframes">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>X</th>
                      <th>Y</th>
                      <th>Z</th>
                      <th>Easing</th>
                    </tr>
                  </thead>
                  <tbody>
                    {track.keyframes.map((keyframe, keyframeIndex) => (
                      <tr key={keyframeIndex}>
                        <td>
                          <input
                            type="number"
                            min={0}
                            max={animation.duration}
                            step={0.05}
                            value={keyframe.time}
                            onChange={(event) =>
                              updateTrack(trackIndex, (current) => ({
                                ...current,
                                keyframes: current.keyframes.map((entry, index) =>
                                  index === keyframeIndex
                                    ? { ...entry, time: Number(event.target.value) }
                                    : entry,
                                ),
                              }))
                            }
                          />
                        </td>
                        {keyframe.value.map((value, axis) => (
                          <td key={axis}>
                            <input
                              type="number"
                              step={0.1}
                              value={value}
                              onChange={(event) =>
                                updateTrack(trackIndex, (current) => ({
                                  ...current,
                                  keyframes: current.keyframes.map((entry, index) => {
                                    if (index !== keyframeIndex) return entry;
                                    const next: [number, number, number] = [...entry.value];
                                    next[axis] = Number(event.target.value);
                                    return { ...entry, value: next };
                                  }),
                                }))
                              }
                            />
                          </td>
                        ))}
                        <td>
                          <select
                            value={keyframe.easing}
                            onChange={(event) =>
                              updateTrack(trackIndex, (current) => ({
                                ...current,
                                keyframes: current.keyframes.map((entry, index) =>
                                  index === keyframeIndex
                                    ? {
                                        ...entry,
                                        easing: event.target.value as typeof entry.easing,
                                      }
                                    : entry,
                                ),
                              }))
                            }
                          >
                            <option value="linear">Linear</option>
                            <option value="ease_in">Ease in</option>
                            <option value="ease_out">Ease out</option>
                            <option value="ease_in_out">Ease in/out</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <button
                  type="button"
                  className="ae-button ae-button--sm ae-button--quiet"
                  onClick={() => {
                    const objectEntry = scene.objects.find((entry) => entry.id === track.objectId);
                    if (!objectEntry) return;
                    const last = track.keyframes[track.keyframes.length - 1]!;
                    const value =
                      track.property === 'position'
                        ? objectEntry.position
                        : track.property === 'rotation'
                          ? objectEntry.rotation
                          : objectEntry.scale;
                    updateTrack(trackIndex, (current) => ({
                      ...current,
                      keyframes: [
                        ...current.keyframes,
                        {
                          time: Math.min(animation.duration, last.time + 0.5),
                          value: [...value],
                          easing: 'ease_in_out',
                        },
                      ],
                    }));
                  }}
                >
                  Add keyframe at object value
                </button>
              </section>
            );
          })}
          {selectedObject &&
          !animation.tracks.some((track) => track.objectId === selectedObject.id) ? (
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--quiet"
              onClick={() => {
                const property: ThreeAnimationProperty = 'position';
                const value = selectedObject[property];
                onUpdate({
                  ...animation,
                  tracks: [
                    ...animation.tracks,
                    {
                      objectId: selectedObject.id,
                      property,
                      keyframes: [
                        { time: 0, value: [...value], easing: 'ease_in_out' },
                        {
                          time: animation.duration,
                          value: [...value],
                          easing: 'ease_in_out',
                        },
                      ],
                    },
                  ],
                });
              }}
            >
              Add selected object track
            </button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
