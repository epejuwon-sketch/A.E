'use client';

import { useState } from 'react';

import type {
  ThreeCamera,
  ThreeLight,
  ThreeLightType,
  ThreeProjectDetail,
  ThreeSceneDocument,
  ThreeSceneSettings,
} from '@/lib/modules/three/types';

let lightCounter = 0;

export function SettingsPanel({
  project,
  scene,
  saving,
  onSaveProject,
  onScene,
}: {
  project: ThreeProjectDetail;
  scene: ThreeSceneDocument;
  saving: boolean;
  onSaveProject: (input: {
    name: string;
    description: string;
    brief: string;
    status: 'active' | 'archived';
  }) => void;
  onScene: (scene: ThreeSceneDocument) => void;
}) {
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  const [brief, setBrief] = useState(project.brief);
  const [status, setStatus] = useState<'active' | 'archived'>(project.status);

  function updateSettings(patch: Partial<ThreeSceneSettings>): void {
    onScene({ ...scene, settings: { ...scene.settings, ...patch } });
  }

  function updateCamera(patch: Partial<ThreeCamera>): void {
    onScene({ ...scene, camera: { ...scene.camera, ...patch } });
  }

  function updateLight(id: string, patch: Partial<ThreeLight>): void {
    onScene({
      ...scene,
      lights: scene.lights.map((light) => (light.id === id ? { ...light, ...patch } : light)),
    });
  }

  function updateLightVector(
    id: string,
    field: 'position' | 'target',
    axis: 0 | 1 | 2,
    value: number,
  ): void {
    const light = scene.lights.find((entry) => entry.id === id);
    if (!light) return;
    const vector: [number, number, number] = [...light[field]];
    vector[axis] = value;
    updateLight(id, { [field]: vector });
  }

  function addLight(): void {
    if (scene.lights.length >= 16) return;
    const light: ThreeLight = {
      id: `light_${Date.now().toString(36)}_${++lightCounter}`,
      name: `Key light ${scene.lights.length + 1}`,
      type: 'directional',
      color: '#ffffff',
      intensity: 2,
      position: [4, 6, 4],
      target: [0, 0, 0],
      castShadow: true,
    };
    onScene({ ...scene, lights: [...scene.lights, light] });
  }

  function removeLight(id: string): void {
    onScene({ ...scene, lights: scene.lights.filter((light) => light.id !== id) });
  }

  return (
    <div className="ae-three-panel">
      <div className="ae-three-panel__head">
        <div>
          <p className="ae-three-panel__eyebrow">Settings</p>
          <h2>Project & scene</h2>
        </div>
      </div>
      <section className="ae-three-subsection">
        <h3>Project</h3>
        <label className="ae-three-field">
          <span>Name</span>
          <input value={name} maxLength={120} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="ae-three-field">
          <span>Description</span>
          <textarea
            rows={3}
            value={description}
            maxLength={2_000}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
        <label className="ae-three-field">
          <span>Brief</span>
          <textarea
            rows={3}
            value={brief}
            maxLength={4_000}
            onChange={(event) => setBrief(event.target.value)}
          />
        </label>
        <label className="ae-three-field">
          <span>Status</span>
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value as 'active' | 'archived')}
          >
            <option value="active">Active</option>
            <option value="archived">Archived</option>
          </select>
        </label>
        <button
          type="button"
          className="ae-button ae-button--sm"
          disabled={saving || !name.trim()}
          onClick={() => onSaveProject({ name: name.trim(), description, brief, status })}
        >
          {saving ? 'Saving…' : 'Save project settings'}
        </button>
      </section>

      <section className="ae-three-subsection">
        <h3>Scene</h3>
        <label className="ae-three-field">
          <span>Scene name</span>
          <input
            value={scene.name}
            maxLength={120}
            onChange={(event) => onScene({ ...scene, name: event.target.value })}
          />
        </label>
        <div className="ae-three-grid2">
          <label className="ae-three-field">
            <span>Background</span>
            <input
              type="color"
              value={scene.settings.background}
              onChange={(event) => updateSettings({ background: event.target.value })}
            />
          </label>
          <label className="ae-three-field">
            <span>Fog colour</span>
            <input
              type="color"
              value={scene.settings.fogColor}
              onChange={(event) => updateSettings({ fogColor: event.target.value })}
            />
          </label>
          <label className="ae-three-field">
            <span>Ambient intensity</span>
            <input
              type="number"
              min={0}
              max={20}
              step={0.1}
              value={scene.settings.ambientIntensity}
              onChange={(event) => updateSettings({ ambientIntensity: Number(event.target.value) })}
            />
          </label>
          <label className="ae-three-field">
            <span>Fog far (0 disables)</span>
            <input
              type="number"
              min={0}
              max={100_000}
              step={1}
              value={scene.settings.fogFar}
              onChange={(event) => updateSettings({ fogFar: Number(event.target.value) })}
            />
          </label>
          <label className="ae-three-field">
            <span>Navigation</span>
            <select
              value={scene.settings.navigation}
              onChange={(event) =>
                updateSettings({ navigation: event.target.value as 'orbit' | 'first_person' })
              }
            >
              <option value="orbit">Orbit</option>
              <option value="first_person">First person</option>
            </select>
          </label>
          <label className="ae-three-field">
            <span>Render profile</span>
            <select
              value={scene.settings.renderProfile}
              onChange={(event) =>
                updateSettings({
                  renderProfile: event.target.value as ThreeSceneSettings['renderProfile'],
                })
              }
            >
              <option value="mobile">Mobile</option>
              <option value="balanced">Balanced</option>
              <option value="desktop">Desktop</option>
              <option value="high">High</option>
            </select>
          </label>
        </div>
        <div className="ae-three-toggles">
          <label>
            <input
              type="checkbox"
              checked={scene.settings.grid}
              onChange={(event) => updateSettings({ grid: event.target.checked })}
            />
            Grid
          </label>
          <label>
            <input
              type="checkbox"
              checked={scene.settings.shadows}
              onChange={(event) => updateSettings({ shadows: event.target.checked })}
            />
            Shadows
          </label>
        </div>
      </section>

      <section className="ae-three-subsection">
        <div className="ae-three-panel__head">
          <h3>Lighting</h3>
          <button
            type="button"
            className="ae-button ae-button--sm ae-button--quiet"
            disabled={scene.lights.length >= 16}
            onClick={addLight}
          >
            Add light
          </button>
        </div>
        {scene.lights.length === 0 ? (
          <p className="ae-three-empty">No scene lights. Ambient lighting still applies.</p>
        ) : null}
        {scene.lights.map((light, index) => (
          <div className="ae-three-light" key={light.id}>
            <div className="ae-three-light__head">
              <strong>
                {index + 1}. {light.name}
              </strong>
              <button
                type="button"
                className="ae-button ae-button--sm ae-button--quiet"
                onClick={() => removeLight(light.id)}
              >
                Remove
              </button>
            </div>
            <div className="ae-three-grid2">
              <label className="ae-three-field">
                <span>Name</span>
                <input
                  value={light.name}
                  maxLength={120}
                  onChange={(event) => updateLight(light.id, { name: event.target.value })}
                />
              </label>
              <label className="ae-three-field">
                <span>Type</span>
                <select
                  value={light.type}
                  onChange={(event) =>
                    updateLight(light.id, { type: event.target.value as ThreeLightType })
                  }
                >
                  <option value="ambient">Ambient</option>
                  <option value="directional">Directional</option>
                  <option value="hemisphere">Hemisphere</option>
                  <option value="point">Point</option>
                  <option value="spot">Spot</option>
                </select>
              </label>
              <label className="ae-three-field">
                <span>Colour</span>
                <input
                  type="color"
                  value={light.color}
                  onChange={(event) => updateLight(light.id, { color: event.target.value })}
                />
              </label>
              <label className="ae-three-field">
                <span>Intensity</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.1}
                  value={light.intensity}
                  onChange={(event) =>
                    updateLight(light.id, { intensity: Number(event.target.value) })
                  }
                />
              </label>
            </div>
            <div className="ae-three-vector">
              <span>Position</span>
              <div className="ae-three-vector__row">
                {light.position.map((value, axis) => (
                  <input
                    key={`p${axis}`}
                    aria-label={`${light.name} position ${axis + 1}`}
                    type="number"
                    step={0.1}
                    value={value}
                    onChange={(event) =>
                      updateLightVector(
                        light.id,
                        'position',
                        axis as 0 | 1 | 2,
                        Number(event.target.value),
                      )
                    }
                  />
                ))}
              </div>
            </div>
            {light.type === 'directional' || light.type === 'spot' ? (
              <div className="ae-three-vector">
                <span>Target</span>
                <div className="ae-three-vector__row">
                  {light.target.map((value, axis) => (
                    <input
                      key={`t${axis}`}
                      aria-label={`${light.name} target ${axis + 1}`}
                      type="number"
                      step={0.1}
                      value={value}
                      onChange={(event) =>
                        updateLightVector(
                          light.id,
                          'target',
                          axis as 0 | 1 | 2,
                          Number(event.target.value),
                        )
                      }
                    />
                  ))}
                </div>
              </div>
            ) : null}
            <label className="ae-three-inline">
              <input
                type="checkbox"
                checked={light.castShadow}
                onChange={(event) => updateLight(light.id, { castShadow: event.target.checked })}
              />
              Cast shadows
            </label>
          </div>
        ))}
      </section>

      <section className="ae-three-subsection">
        <h3>Camera</h3>
        <div className="ae-three-grid2">
          <label className="ae-three-field">
            <span>Type</span>
            <select
              value={scene.camera.type}
              onChange={(event) =>
                updateCamera({ type: event.target.value as ThreeCamera['type'] })
              }
            >
              <option value="perspective">Perspective</option>
              <option value="orthographic">Orthographic</option>
            </select>
          </label>
          <label className="ae-three-field">
            <span>Field of view</span>
            <input
              type="number"
              min={10}
              max={120}
              step={1}
              value={scene.camera.fov}
              onChange={(event) => updateCamera({ fov: Number(event.target.value) })}
            />
          </label>
        </div>
        <p className="ae-three-note">
          Camera position and target can be changed in the scene JSON or script.
        </p>
      </section>
    </div>
  );
}
