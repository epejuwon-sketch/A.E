'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import type { MediaAssetSummary, MediaListResult } from '@/lib/modules/multimodal';
import { sceneMetrics } from '@/lib/modules/three/metrics';
import { sceneToScript } from '@/lib/modules/three/serializer';
import type {
  ThreeAnimation,
  ThreeGeometry,
  ThreeGeometryType,
  ThreeMaterial,
  ThreeProjectDetail,
  ThreeSceneDocument,
  ThreeSceneObject,
  ThreeStudioStatus,
} from '@/lib/modules/three/types';

import { AnimationPanel } from './AnimationPanel';
import { AssetPanel } from './AssetPanel';
import { AssistantPanel } from './AssistantPanel';
import { CodeEditor } from './CodeEditor';
import { ExportPanel } from './ExportPanel';
import { Inspector } from './Inspector';
import { SceneTree } from './SceneTree';
import { SettingsPanel } from './SettingsPanel';
import { ThreeViewport } from './ThreeViewport';
import { VersionsPanel } from './VersionsPanel';
import type { ThreeViewportHandle } from './renderer';

type Panel =
  'scene' | 'inspector' | 'animate' | 'assets' | 'assist' | 'export' | 'history' | 'settings';

const PANELS: Array<{ id: Panel; label: string }> = [
  { id: 'scene', label: 'Scene' },
  { id: 'inspector', label: 'Inspector' },
  { id: 'animate', label: 'Animate' },
  { id: 'assets', label: 'Assets' },
  { id: 'assist', label: 'AI' },
  { id: 'export', label: 'Export' },
  { id: 'history', label: 'History' },
  { id: 'settings', label: 'Settings' },
];

let manualCounter = 0;

function manualId(prefix: string): string {
  manualCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${manualCounter}`;
}

function defaultGeometry(type: ThreeGeometryType): ThreeGeometry {
  switch (type) {
    case 'box':
      return {
        type: 'box',
        width: 1,
        height: 1,
        depth: 1,
        widthSegments: 1,
        heightSegments: 1,
        depthSegments: 1,
      };
    case 'sphere':
      return { type: 'sphere', radius: 0.5, widthSegments: 24, heightSegments: 16 };
    case 'cylinder':
      return { type: 'cylinder', radiusTop: 0.5, radiusBottom: 0.5, height: 1, radialSegments: 24 };
    case 'cone':
      return { type: 'cone', radius: 0.5, height: 1, radialSegments: 24 };
    case 'plane':
      return { type: 'plane', width: 2, height: 2, widthSegments: 1, heightSegments: 1 };
    case 'torus':
      return { type: 'torus', radius: 0.7, tube: 0.2, radialSegments: 16, tubularSegments: 48 };
    case 'icosahedron':
      return { type: 'icosahedron', radius: 0.5, detail: 0 };
    case 'custom':
      return {
        type: 'custom',
        vertices: [-0.5, -0.5, 0, 0.5, -0.5, 0, 0, 0.5, 0],
        indices: [0, 1, 2],
      };
  }
}

function baseObject(
  name: string,
  type: ThreeSceneObject['type'],
  options: Partial<ThreeSceneObject> = {},
): ThreeSceneObject {
  return {
    id: manualId('obj'),
    name,
    type,
    parentId: null,
    geometry: null,
    assetId: null,
    modelFormat: null,
    materialId: null,
    position: [0, 0.5, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    visible: true,
    castShadow: true,
    receiveShadow: true,
    instances: [],
    collision: { type: 'none', size: null, radius: null },
    pivot: [0, 0, 0],
    tags: [],
    category: '',
    ...options,
  };
}

export function ThreeWorkspace({
  initial,
  status,
  media,
}: {
  initial: ThreeProjectDetail;
  status: ThreeStudioStatus;
  media: MediaListResult;
}) {
  const [project, setProject] = useState(initial);
  const [draft, setDraft] = useState<ThreeSceneDocument>(initial.scene);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>('inspector');
  const [mode, setMode] = useState<'visual' | 'code'>('visual');
  const [code, setCode] = useState(initial.scriptSource);
  const [handle, setHandle] = useState<ThreeViewportHandle | null>(null);
  const [saving, setSaving] = useState(false);
  const [savingProject, setSavingProject] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [animationId, setAnimationId] = useState<string | null>(
    initial.scene.animations[0]?.id ?? null,
  );
  const [animationTime, setAnimationTime] = useState(0);
  const [playing, setPlaying] = useState(false);

  const metrics = useMemo(() => sceneMetrics(draft), [draft]);
  const dirty =
    JSON.stringify(draft) !== JSON.stringify(project.scene) || code !== project.scriptSource;
  const selected = selectedId
    ? (draft.objects.find((entry) => entry.id === selectedId) ?? null)
    : null;
  const activeAnimation = animationId
    ? (draft.animations.find((entry) => entry.id === animationId) ?? null)
    : null;
  const textures = project.assets
    .filter((entry) => entry.role === 'texture')
    .map((entry) => ({ id: entry.asset.id, name: entry.asset.name }));

  const onHandle = useCallback((next: ThreeViewportHandle | null) => setHandle(next), []);

  useEffect(() => {
    if (!playing || !activeAnimation) return;
    const interval = window.setInterval(() => {
      setAnimationTime((current) => {
        const next = current + 1 / 30;
        if (next >= activeAnimation.duration) {
          if (activeAnimation.loop) return next % activeAnimation.duration;
          setPlaying(false);
          return activeAnimation.duration;
        }
        return next;
      });
    }, 33);
    return () => window.clearInterval(interval);
  }, [playing, activeAnimation]);

  function applyProject(next: ThreeProjectDetail, options: { draft?: boolean } = {}) {
    setProject(next);
    if (options.draft !== false) {
      setDraft(next.scene);
      setCode(next.scriptSource);
      setAnimationId(next.scene.animations[0]?.id ?? null);
      setAnimationTime(0);
      setPlaying(false);
    }
  }

  async function saveScene() {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const response = await api.post<{ project: ThreeProjectDetail }>(
        `/api/3d-studio/projects/${project.id}/versions`,
        { action: 'save', scene: draft, expectedVersion: project.currentVersion },
      );
      applyProject(response.project);
      setNotice(`Saved version ${response.project.currentVersion}.`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The scene could not be saved.');
    } finally {
      setSaving(false);
    }
  }

  async function saveCode() {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const response = await api.post<{ project: ThreeProjectDetail }>(
        `/api/3d-studio/projects/${project.id}/script`,
        { source: code, expectedVersion: project.currentVersion },
      );
      applyProject(response.project);
      setNotice(`Compiled and saved version ${response.project.currentVersion}.`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The script could not be compiled.');
    } finally {
      setSaving(false);
    }
  }

  async function saveProject(input: {
    name: string;
    description: string;
    brief: string;
    status: 'active' | 'archived';
  }) {
    setSavingProject(true);
    setError(null);
    setNotice(null);
    try {
      const response = await api.patch<{ project: ThreeProjectDetail }>(
        `/api/3d-studio/projects/${project.id}`,
        input,
      );
      setProject(response.project);
      setNotice('Project settings saved.');
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'Project settings could not be saved.',
      );
    } finally {
      setSavingProject(false);
    }
  }

  function updateObject(id: string, patch: Partial<ThreeSceneObject>) {
    setDraft((current) => ({
      ...current,
      objects: current.objects.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)),
    }));
  }

  function updateMaterial(id: string, patch: Partial<ThreeMaterial>) {
    setDraft((current) => ({
      ...current,
      materials: current.materials.map((entry) =>
        entry.id === id ? { ...entry, ...patch } : entry,
      ),
    }));
  }

  function updateAnimation(next: ThreeAnimation) {
    setDraft((current) => ({
      ...current,
      animations: current.animations.map((entry) => (entry.id === next.id ? next : entry)),
    }));
  }

  function addPrimitive(type: ThreeGeometryType) {
    const materialId = draft.materials[0]?.id ?? null;
    const parent = selected?.type === 'group' ? selected.id : null;
    const object = baseObject(
      `${type.charAt(0).toUpperCase()}${type.slice(1)} ${draft.objects.length + 1}`,
      'primitive',
      {
        geometry: defaultGeometry(type),
        materialId,
        parentId: parent,
        position: type === 'plane' ? [0, 0.01, 0] : [0, 0.5, 0],
        rotation: type === 'plane' ? [-Math.PI / 2, 0, 0] : [0, 0, 0],
      },
    );
    setDraft((current) => ({ ...current, objects: [...current.objects, object] }));
    setSelectedId(object.id);
    setPanel('inspector');
  }

  function addGroup() {
    const object = baseObject(`Group ${draft.objects.length + 1}`, 'group', {
      position: [0, 0, 0],
    });
    setDraft((current) => ({ ...current, objects: [...current.objects, object] }));
    setSelectedId(object.id);
    setPanel('inspector');
  }

  function duplicateSelected() {
    if (!selected) return;
    const map = new Map<string, string>();
    const subtree: ThreeSceneObject[] = [];
    function collect(id: string) {
      const source = draft.objects.find((entry) => entry.id === id);
      if (!source) return;
      subtree.push(source);
      for (const child of draft.objects.filter((entry) => entry.parentId === id)) collect(child.id);
    }
    collect(selected.id);
    for (const entry of subtree) map.set(entry.id, manualId('obj'));
    const copies = subtree.map((entry) => ({
      ...entry,
      id: map.get(entry.id)!,
      name: `${entry.name} copy`.slice(0, 120),
      parentId:
        entry.parentId && map.has(entry.parentId) ? map.get(entry.parentId)! : entry.parentId,
      position: [entry.position[0] + 0.5, entry.position[1], entry.position[2] + 0.5] as [
        number,
        number,
        number,
      ],
    }));
    setDraft((current) => ({ ...current, objects: [...current.objects, ...copies] }));
    setSelectedId(copies[0]?.id ?? null);
  }

  function deleteSelected() {
    if (!selected) return;
    const remove = new Set<string>();
    function collect(id: string) {
      remove.add(id);
      for (const child of draft.objects.filter((entry) => entry.parentId === id)) collect(child.id);
    }
    collect(selected.id);
    setDraft((current) => ({
      ...current,
      objects: current.objects.filter((entry) => !remove.has(entry.id)),
      animations: current.animations
        .map((animation) => ({
          ...animation,
          tracks: animation.tracks.filter((track) => !remove.has(track.objectId)),
        }))
        .filter((animation) => animation.tracks.length > 0),
      interactions: current.interactions.filter(
        (interaction) => !interaction.objectId || !remove.has(interaction.objectId),
      ),
    }));
    setSelectedId(null);
  }

  function addModel(asset: MediaAssetSummary) {
    const format =
      asset.mimeType === 'model/gltf-binary'
        ? 'glb'
        : asset.mimeType === 'model/gltf+json'
          ? 'gltf'
          : 'obj';
    const object = baseObject(
      asset.name.replace(/\.[^.]+$/, '').slice(0, 120) || 'Imported model',
      'model',
      {
        assetId: asset.id,
        modelFormat: format,
        position: [0, 0, 0],
      },
    );
    setDraft((current) => ({ ...current, objects: [...current.objects, object] }));
    setSelectedId(object.id);
    setPanel('inspector');
    setNotice(`${asset.name} added to the scene draft.`);
  }

  function applyTexture(asset: MediaAssetSummary) {
    if (!selected) {
      setError('Select an object before applying a texture.');
      return;
    }
    let materialId = selected.materialId;
    let materials = draft.materials;
    if (!materialId) {
      const material: ThreeMaterial = {
        id: manualId('mat'),
        name: `${selected.name} material`,
        baseColor: '#c8ccd2',
        metalness: 0.1,
        roughness: 0.6,
        opacity: 1,
        transparent: false,
        emissive: '#000000',
        emissiveIntensity: 0,
        wireframe: false,
        textureAttachmentId: asset.id,
        textureRepeat: [1, 1],
        textureRotation: 0,
      };
      materialId = material.id;
      materials = [...materials, material];
    }
    setDraft((current) => ({
      ...current,
      materials: materials.map((entry) =>
        entry.id === materialId ? { ...entry, textureAttachmentId: asset.id } : entry,
      ),
      objects: current.objects.map((entry) =>
        entry.id === selected.id ? { ...entry, materialId } : entry,
      ),
    }));
    setNotice(`${asset.name} applied to ${selected.name}.`);
  }

  function addAnimation() {
    if (!selected) return;
    const value = selected.rotation;
    const animation: ThreeAnimation = {
      id: manualId('anim'),
      name: `${selected.name} rotation`,
      duration: 4,
      loop: true,
      tracks: [
        {
          objectId: selected.id,
          property: 'rotation',
          keyframes: [
            { time: 0, value: [...value], easing: 'linear' },
            {
              time: 4,
              value: [value[0], value[1] + Math.PI * 2, value[2]],
              easing: 'linear',
            },
          ],
        },
      ],
    };
    setDraft((current) => ({ ...current, animations: [...current.animations, animation] }));
    setAnimationId(animation.id);
    setAnimationTime(0);
    setPanel('animate');
  }

  function deleteAnimation() {
    if (!animationId) return;
    setDraft((current) => ({
      ...current,
      animations: current.animations.filter((entry) => entry.id !== animationId),
    }));
    setAnimationId(null);
    setAnimationTime(0);
    setPlaying(false);
  }

  function applyGenerated(
    scene: ThreeSceneDocument,
    source: string,
    summary: string,
    limitations: string[],
  ) {
    setDraft(scene);
    setCode(source);
    setSelectedId(scene.objects[0]?.id ?? null);
    setPanel('inspector');
    setNotice(
      `AI draft applied. ${summary}${limitations.length > 0 ? ` Limits: ${limitations.join(' ')}` : ''}`,
    );
  }

  const sceneTree = (
    <SceneTree
      scene={draft}
      selectedId={selectedId}
      onSelect={(id) => {
        setSelectedId(id);
        if (id) setPanel('inspector');
      }}
      onAdd={addPrimitive}
      onAddGroup={addGroup}
      onDuplicate={duplicateSelected}
      onDelete={deleteSelected}
    />
  );

  return (
    <div className="ae-three-workspace">
      <header className="ae-three-workspace__head">
        <div>
          <Link href="/3d-studio" className="ae-button ae-button--sm ae-button--quiet">
            Back to 3D Studio
          </Link>
          <h1>{project.name}</h1>
          <p>
            Version {project.currentVersion} · {project.scene.settings.renderProfile} profile
            {dirty ? ' · unsaved changes' : ' · all changes saved'}
          </p>
        </div>
        <div className="ae-three-workspace__actions">
          <div className="ae-three-segmented" role="group" aria-label="Editor mode">
            <button
              type="button"
              className={mode === 'visual' ? 'is-active' : ''}
              onClick={() => setMode('visual')}
            >
              Visual
            </button>
            <button
              type="button"
              className={mode === 'code' ? 'is-active' : ''}
              onClick={() => setMode('code')}
            >
              Code
            </button>
          </div>
          {dirty ? (
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--quiet"
              onClick={() => applyProject(project)}
            >
              Discard
            </button>
          ) : null}
          <button
            type="button"
            className="ae-button ae-button--sm"
            onClick={() => void (mode === 'code' ? saveCode() : saveScene())}
            disabled={saving || !dirty}
          >
            {saving ? 'Saving…' : 'Save version'}
          </button>
        </div>
      </header>
      {error ? (
        <p className="ae-form-error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="ae-form-notice" role="status">
          {notice}
        </p>
      ) : null}

      <div className="ae-three-workspace__body">
        <aside className="ae-three-workspace__left">{sceneTree}</aside>
        <div className="ae-three-workspace__stage">
          {mode === 'visual' ? (
            <ThreeViewport
              scene={draft}
              metrics={metrics}
              selectedId={selectedId}
              onSelect={(id) => {
                setSelectedId(id);
                if (id) setPanel('inspector');
              }}
              onTransform={(id, transform) => updateObject(id, transform)}
              onHandle={onHandle}
              animationId={animationId}
              animationTime={animationTime}
              playing={playing}
            />
          ) : (
            <CodeEditor
              source={code}
              onChange={setCode}
              onSave={() => void saveCode()}
              onRegenerate={() => {
                setCode(sceneToScript(draft));
                setNotice('Code regenerated from the current scene. Compile to save a version.');
              }}
              saving={saving}
              dirty={code !== project.scriptSource}
            />
          )}
          <div className="ae-three-metrics" aria-label="Scene metrics">
            <span>{metrics.meshCount} meshes</span>
            <span>{metrics.materialCount} materials</span>
            <span>{metrics.animationCount} animations</span>
            <span>{metrics.interactionCount} interactions</span>
            <span>{metrics.textureCount} textures</span>
          </div>
          {metrics.warnings.length > 0 ? (
            <details className="ae-three-warnings">
              <summary>{metrics.warnings.length} performance note(s)</summary>
              <ul>
                {metrics.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
        <aside className="ae-three-workspace__right">
          <nav className="ae-three-tabs" aria-label="3D editor panels">
            {PANELS.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={panel === entry.id ? 'is-active' : ''}
                onClick={() => setPanel(entry.id)}
              >
                {entry.label}
              </button>
            ))}
          </nav>
          {panel === 'scene' ? (
            <div className="ae-three-panel--mobile-tree">{sceneTree}</div>
          ) : null}
          {panel === 'inspector' ? (
            <Inspector
              scene={draft}
              object={selected}
              textures={textures}
              onUpdateObject={(patch) => {
                if (selected) updateObject(selected.id, patch);
              }}
              onUpdateMaterial={updateMaterial}
            />
          ) : null}
          {panel === 'animate' ? (
            <AnimationPanel
              scene={draft}
              selectedObjectId={selectedId}
              animationId={animationId}
              time={animationTime}
              playing={playing}
              onSelect={setAnimationId}
              onTime={setAnimationTime}
              onPlaying={setPlaying}
              onAdd={addAnimation}
              onUpdate={updateAnimation}
              onDelete={deleteAnimation}
            />
          ) : null}
          {panel === 'assets' ? (
            <AssetPanel
              project={project}
              media={media}
              onProject={(next) => setProject(next)}
              onAddModel={addModel}
              onApplyTexture={applyTexture}
            />
          ) : null}
          {panel === 'assist' ? (
            <AssistantPanel
              project={project}
              status={status}
              onGenerated={applyGenerated}
              onPatched={(next) => {
                applyProject(next);
                setPanel('inspector');
                setNotice(`AI patch applied as version ${next.currentVersion}.`);
              }}
            />
          ) : null}
          {panel === 'export' ? (
            <ExportPanel
              project={project}
              handle={handle}
              dirty={dirty}
              onProject={(next) => setProject(next)}
            />
          ) : null}
          {panel === 'history' ? (
            <VersionsPanel
              project={project}
              onProject={(next) => {
                applyProject(next);
                setNotice(`Restored as version ${next.currentVersion}.`);
              }}
            />
          ) : null}
          {panel === 'settings' ? (
            <SettingsPanel
              project={project}
              scene={draft}
              saving={savingProject}
              onSaveProject={(input) => void saveProject(input)}
              onScene={setDraft}
            />
          ) : null}
        </aside>
      </div>
    </div>
  );
}
