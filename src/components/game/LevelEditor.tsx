'use client';

import { useState } from 'react';

import { GAME_BEHAVIOR_TYPES, GAME_ENTITY_KINDS, GAME_RUNTIMES } from '@/lib/modules/game/types';
import type {
  GameBehaviorType,
  GameEntity,
  GameEntityKind,
  GameLevel,
  GameProjectDocument,
  GameRuntimeKind,
} from '@/lib/modules/game/types';

function clone(project: GameProjectDocument): GameProjectDocument {
  return structuredClone(project);
}

function number(value: string, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function vector(
  value: [number, number, number],
  index: number,
  next: string,
): [number, number, number] {
  const copy: [number, number, number] = [...value];
  copy[index] = number(next, copy[index]);
  return copy;
}

function defaultEntity(level: GameLevel, kind: GameEntityKind): GameEntity {
  const [x, y, z] = level.spawn;
  const entity: GameEntity = {
    id: crypto.randomUUID(),
    name: kind.replaceAll('_', ' '),
    kind,
    position: [x + 3, Math.max(0.5, y), z],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    size: kind === 'platform' ? [4, 0.5, 2] : [1, 1, 1],
    color: kind === 'hazard' ? '#ff6b6b' : kind === 'collectible' ? '#ffd166' : '#8ea7c7',
    collision: kind === 'collectible' || kind === 'trigger' ? 'none' : 'box',
    physics: kind === 'moving_platform' ? 'kinematic' : 'static',
    assetId: null,
    modelFormat: null,
    visible: true,
    label: '',
    tags: [],
    behavior: {
      type:
        kind === 'collectible'
          ? 'collectible'
          : kind === 'hazard'
            ? 'hazard'
            : kind === 'goal'
              ? 'goal'
              : kind === 'checkpoint'
                ? 'checkpoint'
                : kind === 'npc'
                  ? 'dialogue'
                  : kind === 'moving_platform'
                    ? 'move_platform'
                    : 'none',
      speed: kind === 'moving_platform' ? 1.2 : 0,
      axis: 'x',
      distance: kind === 'moving_platform' ? 3 : 0,
      phase: 0,
      targetId: null,
      message: kind === 'npc' ? 'Welcome, traveller.' : '',
      dialogue: [],
      choices: [],
      points: kind === 'collectible' ? 10 : 0,
      damage: kind === 'hazard' ? 1 : 0,
      flag: '',
      requireFlag: '',
      nextLevelId: kind === 'goal' ? (level.nextLevelId ?? null) : null,
      item: '',
    },
  };
  return entity;
}

export function LevelEditor({
  project,
  levelId,
  onChange,
  onSelectLevel,
  onAddLevel,
  onRemoveLevel,
  onSetStart,
}: {
  project: GameProjectDocument;
  levelId: string;
  onChange: (next: GameProjectDocument) => void;
  onSelectLevel: (id: string) => void;
  onAddLevel: () => void;
  onRemoveLevel: () => void;
  onSetStart: () => void;
}) {
  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null);
  const level = (project.levels.find((entry) => entry.id === levelId) ?? project.levels[0])!;
  const entity =
    level.entities.find((entry) => entry.id === selectedEntityId) ?? level.entities[0] ?? null;

  function updateLevel(updater: (target: GameLevel) => void) {
    const next = clone(project);
    const target = next.levels.find((entry) => entry.id === level.id);
    if (!target) return;
    updater(target);
    onChange(next);
  }

  function updateEntity(updater: (target: GameEntity) => void) {
    if (!entity) return;
    updateLevel((target) => {
      const found = target.entities.find((entry) => entry.id === entity.id);
      if (found) updater(found);
    });
  }

  function addEntity(kind: GameEntityKind) {
    const next = defaultEntity(level, kind);
    updateLevel((target) => {
      target.entities.push(next);
    });
    setSelectedEntityId(next.id);
  }

  function removeEntity() {
    if (!entity || entity.id === project.player.entityId) return;
    updateLevel((target) => {
      target.entities = target.entities.filter((entry) => entry.id !== entity.id);
    });
    setSelectedEntityId(null);
  }

  return (
    <div className="ae-game-level-editor">
      <section className="ae-game-panel">
        <header className="ae-game-panel__head">
          <div>
            <span className="ae-game-eyebrow">Levels</span>
            <h2>{level.name}</h2>
          </div>
          <div className="ae-game-inline">
            <button className="ae-button ae-button--sm" type="button" onClick={onAddLevel}>
              Add level
            </button>
            <button
              className="ae-button ae-button--sm ae-button--quiet"
              type="button"
              onClick={onRemoveLevel}
              disabled={project.levels.length <= 1}
            >
              Remove
            </button>
          </div>
        </header>
        <div className="ae-game-level-tabs" role="tablist" aria-label="Game levels">
          {project.levels.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={entry.id === level.id}
              className={`ae-game-level-tab ${entry.id === level.id ? 'is-active' : ''}`}
              onClick={() => onSelectLevel(entry.id)}
            >
              <span>{entry.name}</span>
              {entry.id === project.startLevelId ? <em>start</em> : null}
            </button>
          ))}
        </div>
        {level.id !== project.startLevelId ? (
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="button"
            onClick={onSetStart}
          >
            Make this the start level
          </button>
        ) : null}
        <div className="ae-game-form-grid">
          <label className="ae-game-field">
            <span>Name</span>
            <input
              className="ae-input"
              value={level.name}
              onChange={(event) => updateLevel((target) => void (target.name = event.target.value))}
            />
          </label>
          <label className="ae-game-field">
            <span>Runtime</span>
            <select
              className="ae-select"
              value={level.runtime}
              onChange={(event) =>
                updateLevel(
                  (target) => void (target.runtime = event.target.value as GameRuntimeKind),
                )
              }
            >
              {GAME_RUNTIMES.map((runtime) => (
                <option key={runtime} value={runtime}>
                  {runtime}
                </option>
              ))}
            </select>
          </label>
          <label className="ae-game-field">
            <span>Background</span>
            <input
              className="ae-input ae-game-color"
              type="color"
              value={level.background}
              onChange={(event) =>
                updateLevel((target) => void (target.background = event.target.value))
              }
            />
          </label>
          <label className="ae-game-field">
            <span>Ground</span>
            <input
              className="ae-input ae-game-color"
              type="color"
              value={level.groundColor}
              onChange={(event) =>
                updateLevel((target) => void (target.groundColor = event.target.value))
              }
            />
          </label>
          <label className="ae-game-field">
            <span>World width</span>
            <input
              className="ae-input"
              type="number"
              value={level.world.width}
              onChange={(event) =>
                updateLevel(
                  (target) =>
                    void (target.world.width = number(event.target.value, target.world.width)),
                )
              }
            />
          </label>
          <label className="ae-game-field">
            <span>World height</span>
            <input
              className="ae-input"
              type="number"
              value={level.world.height}
              onChange={(event) =>
                updateLevel(
                  (target) =>
                    void (target.world.height = number(event.target.value, target.world.height)),
                )
              }
            />
          </label>
          <label className="ae-game-field">
            <span>Time limit (s, 0 = none)</span>
            <input
              className="ae-input"
              type="number"
              min={0}
              value={level.timeLimitSeconds}
              onChange={(event) =>
                updateLevel(
                  (target) =>
                    void (target.timeLimitSeconds = Math.max(0, number(event.target.value, 0))),
                )
              }
            />
          </label>
          <label className="ae-game-field">
            <span>Objective</span>
            <select
              className="ae-select"
              value={level.objective.type}
              onChange={(event) =>
                updateLevel(
                  (target) =>
                    void (target.objective.type = event.target
                      .value as GameLevel['objective']['type']),
                )
              }
            >
              {['collect', 'reach', 'score', 'checkpoints', 'quiz', 'flags'].map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </label>
          <label className="ae-game-field">
            <span>Objective target</span>
            <input
              className="ae-input"
              type="number"
              min={0}
              value={level.objective.target}
              onChange={(event) =>
                updateLevel(
                  (target) =>
                    void (target.objective.target = Math.max(0, number(event.target.value, 0))),
                )
              }
            />
          </label>
          <label className="ae-game-field ae-game-field--wide">
            <span>Objective label</span>
            <input
              className="ae-input"
              value={level.objective.label}
              onChange={(event) =>
                updateLevel((target) => void (target.objective.label = event.target.value))
              }
            />
          </label>
        </div>
      </section>

      <section className="ae-game-panel">
        <header className="ae-game-panel__head">
          <div>
            <span className="ae-game-eyebrow">Entities</span>
            <h2>{level.entities.length} in this level</h2>
          </div>
          <div className="ae-game-inline">
            {(['platform', 'collectible', 'hazard', 'npc', 'goal'] as GameEntityKind[]).map(
              (kind) => (
                <button
                  key={kind}
                  className="ae-button ae-button--sm ae-button--quiet"
                  type="button"
                  onClick={() => addEntity(kind)}
                >
                  + {kind.replaceAll('_', ' ')}
                </button>
              ),
            )}
          </div>
        </header>
        <div className="ae-game-entity-list">
          {level.entities.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className={`ae-game-entity ${entry.id === entity?.id ? 'is-active' : ''}`}
              onClick={() => setSelectedEntityId(entry.id)}
            >
              <span className="ae-game-entity__swatch" style={{ background: entry.color }} />
              <span className="ae-game-entity__name">{entry.name}</span>
              <span className="ae-game-entity__kind">{entry.kind.replaceAll('_', ' ')}</span>
            </button>
          ))}
        </div>
        {entity ? (
          <div className="ae-game-entity-editor">
            <div className="ae-game-form-grid">
              <label className="ae-game-field">
                <span>Name</span>
                <input
                  className="ae-input"
                  value={entity.name}
                  onChange={(event) =>
                    updateEntity((target) => void (target.name = event.target.value))
                  }
                />
              </label>
              <label className="ae-game-field">
                <span>Kind</span>
                <select
                  className="ae-select"
                  value={entity.kind}
                  onChange={(event) =>
                    updateEntity(
                      (target) => void (target.kind = event.target.value as GameEntityKind),
                    )
                  }
                >
                  {GAME_ENTITY_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {kind.replaceAll('_', ' ')}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ae-game-field">
                <span>Colour</span>
                <input
                  className="ae-input ae-game-color"
                  type="color"
                  value={entity.color}
                  onChange={(event) =>
                    updateEntity((target) => void (target.color = event.target.value))
                  }
                />
              </label>
              <label className="ae-game-field">
                <span>Behaviour</span>
                <select
                  className="ae-select"
                  value={entity.behavior.type}
                  onChange={(event) =>
                    updateEntity(
                      (target) =>
                        void (target.behavior.type = event.target.value as GameBehaviorType),
                    )
                  }
                >
                  {GAME_BEHAVIOR_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type.replaceAll('_', ' ')}
                    </option>
                  ))}
                </select>
              </label>
              {(['x', 'y', 'z'] as const).map((axis, index) => (
                <label className="ae-game-field" key={`position-${axis}`}>
                  <span>Position {axis.toUpperCase()}</span>
                  <input
                    className="ae-input"
                    type="number"
                    step="0.1"
                    value={entity.position[index]}
                    onChange={(event) =>
                      updateEntity(
                        (target) =>
                          void (target.position = vector(
                            target.position,
                            index,
                            event.target.value,
                          )),
                      )
                    }
                  />
                </label>
              ))}
              {(['w', 'h', 'd'] as const).map((axis, index) => (
                <label className="ae-game-field" key={`size-${axis}`}>
                  <span>Size {axis.toUpperCase()}</span>
                  <input
                    className="ae-input"
                    type="number"
                    min="0.1"
                    step="0.1"
                    value={entity.size[index]}
                    onChange={(event) =>
                      updateEntity(
                        (target) =>
                          void (target.size = vector(target.size, index, event.target.value)),
                      )
                    }
                  />
                </label>
              ))}
              {entity.behavior.type === 'move_platform' ? (
                <>
                  <label className="ae-game-field">
                    <span>Move speed</span>
                    <input
                      className="ae-input"
                      type="number"
                      step="0.1"
                      value={entity.behavior.speed}
                      onChange={(event) =>
                        updateEntity(
                          (target) => void (target.behavior.speed = number(event.target.value)),
                        )
                      }
                    />
                  </label>
                  <label className="ae-game-field">
                    <span>Distance</span>
                    <input
                      className="ae-input"
                      type="number"
                      step="0.1"
                      value={entity.behavior.distance}
                      onChange={(event) =>
                        updateEntity(
                          (target) => void (target.behavior.distance = number(event.target.value)),
                        )
                      }
                    />
                  </label>
                  <label className="ae-game-field">
                    <span>Axis</span>
                    <select
                      className="ae-select"
                      value={entity.behavior.axis}
                      onChange={(event) =>
                        updateEntity(
                          (target) =>
                            void (target.behavior.axis = event.target.value as 'x' | 'y' | 'z'),
                        )
                      }
                    >
                      <option value="x">X</option>
                      <option value="y">Y</option>
                      <option value="z">Z</option>
                    </select>
                  </label>
                </>
              ) : null}
              {entity.behavior.type === 'collectible' ? (
                <label className="ae-game-field">
                  <span>Points</span>
                  <input
                    className="ae-input"
                    type="number"
                    min={0}
                    value={entity.behavior.points}
                    onChange={(event) =>
                      updateEntity(
                        (target) =>
                          void (target.behavior.points = Math.max(0, number(event.target.value))),
                      )
                    }
                  />
                </label>
              ) : null}
              {entity.behavior.type === 'hazard' ? (
                <label className="ae-game-field">
                  <span>Damage</span>
                  <input
                    className="ae-input"
                    type="number"
                    min={0}
                    max={100}
                    value={entity.behavior.damage}
                    onChange={(event) =>
                      updateEntity(
                        (target) =>
                          void (target.behavior.damage = Math.max(0, number(event.target.value))),
                      )
                    }
                  />
                </label>
              ) : null}
              {entity.behavior.type === 'dialogue' ? (
                <label className="ae-game-field ae-game-field--wide">
                  <span>Dialogue</span>
                  <textarea
                    className="ae-textarea"
                    rows={3}
                    value={entity.behavior.message}
                    onChange={(event) =>
                      updateEntity((target) => void (target.behavior.message = event.target.value))
                    }
                  />
                </label>
              ) : null}
              {entity.behavior.type === 'goal' ? (
                <label className="ae-game-field">
                  <span>Next level</span>
                  <select
                    className="ae-select"
                    value={entity.behavior.nextLevelId ?? ''}
                    onChange={(event) =>
                      updateEntity(
                        (target) => void (target.behavior.nextLevelId = event.target.value || null),
                      )
                    }
                  >
                    <option value="">End game</option>
                    {project.levels
                      .filter((entry) => entry.id !== level.id)
                      .map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {entry.name}
                        </option>
                      ))}
                  </select>
                </label>
              ) : null}
              <label className="ae-game-field">
                <span>Flag</span>
                <input
                  className="ae-input"
                  value={entity.behavior.flag ?? ''}
                  placeholder="optional"
                  onChange={(event) =>
                    updateEntity(
                      (target) => void (target.behavior.flag = event.target.value || null),
                    )
                  }
                />
              </label>
              <label className="ae-game-field">
                <span>Require flag</span>
                <input
                  className="ae-input"
                  value={entity.behavior.requireFlag ?? ''}
                  placeholder="optional"
                  onChange={(event) =>
                    updateEntity(
                      (target) => void (target.behavior.requireFlag = event.target.value || null),
                    )
                  }
                />
              </label>
            </div>
            <button
              className="ae-button ae-button--sm ae-button--quiet"
              type="button"
              onClick={removeEntity}
              disabled={entity.id === project.player.entityId}
            >
              {entity.id === project.player.entityId
                ? 'Player entity is protected'
                : 'Remove entity'}
            </button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
