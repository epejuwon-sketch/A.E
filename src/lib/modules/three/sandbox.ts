import ivm from 'isolated-vm';

import { ValidationError } from '@/lib/platform/errors';

import { THREE_MAX_SCRIPT_CHARS, THREE_SCRIPT_TIMEOUT_MS } from './limits';

const PRELUDE = String.raw`
const __state = {
  version: 1,
  name: 'Generated scene',
  settings: {
    background: '#08090b', ambientColor: '#ffffff', ambientIntensity: 0.7,
    fogColor: '#08090b', fogNear: 0, fogFar: 0, shadows: true, grid: true,
    navigation: 'orbit', renderProfile: 'balanced'
  },
  camera: { type: 'perspective', position: [5, 4, 8], target: [0, 0, 0], fov: 45, orthoSize: 6, near: 0.1, far: 1000 },
  lights: [], materials: [], objects: [], animations: [], interactions: []
};
const __logs = [];
let __objectCounter = 0;
let __materialCounter = 0;
let __lightCounter = 0;
let __animationCounter = 0;
let __interactionCounter = 0;
function __id(prefix, counter) { return prefix + '_' + counter; }
function __vec(value, fallback) {
  if (!Array.isArray(value) || value.length !== 3) return fallback;
  return value.map((entry) => Number(entry));
}
function __color(value, fallback) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}
function __base(kind, options) {
  const value = options || {};
  const id = __id(kind, ++__objectCounter);
  return {
    id, name: String(value.name || kind + ' ' + __objectCounter), type: kind,
    parentId: value.parent || null, geometry: null, assetId: null, modelFormat: null,
    materialId: value.material || null,
    position: __vec(value.position, [0, 0, 0]),
    rotation: __vec(value.rotation, [0, 0, 0]),
    scale: __vec(value.scale, [1, 1, 1]),
    visible: value.visible !== false,
    castShadow: value.castShadow !== false,
    receiveShadow: value.receiveShadow !== false,
    instances: Array.isArray(value.instances) ? value.instances.map((entry) => ({
      position: __vec(entry.position, [0, 0, 0]),
      rotation: __vec(entry.rotation, [0, 0, 0]),
      scale: __vec(entry.scale, [1, 1, 1])
    })) : [],
    collision: value.collision ? {
      type: value.collision.type || 'box',
      size: __vec(value.collision.size, null),
      radius: value.collision.radius == null ? null : Number(value.collision.radius)
    } : { type: 'none', size: null, radius: null },
    pivot: __vec(value.pivot, [0, 0, 0]),
    tags: Array.isArray(value.tags) ? value.tags.map(String).slice(0, 12) : [],
    category: String(value.category || '')
  };
}
function __add(object) { __state.objects.push(object); return object.id; }
function scene(options) {
  const value = options || {};
  if (value.name) __state.name = String(value.name);
  if (value.background) __state.settings.background = __color(value.background, __state.settings.background);
  if (value.grid !== undefined) __state.settings.grid = Boolean(value.grid);
  if (value.shadows !== undefined) __state.settings.shadows = Boolean(value.shadows);
  if (value.profile) __state.settings.renderProfile = String(value.profile);
  if (value.navigation) __state.settings.navigation = String(value.navigation);
  if (value.fog) {
    __state.settings.fogColor = __color(value.fog.color, __state.settings.fogColor);
    __state.settings.fogNear = Number(value.fog.near || 0);
    __state.settings.fogFar = Number(value.fog.far || 0);
  }
}
function camera(options) {
  const value = options || {};
  __state.camera = {
    type: value.type || 'perspective',
    position: __vec(value.position, __state.camera.position),
    target: __vec(value.target, __state.camera.target),
    fov: value.fov == null ? 45 : Number(value.fov),
    orthoSize: value.orthoSize == null ? 6 : Number(value.orthoSize),
    near: value.near == null ? 0.1 : Number(value.near),
    far: value.far == null ? 1000 : Number(value.far)
  };
}
function light(type, options) {
  const value = options || {};
  const id = __id('light', ++__lightCounter);
  __state.lights.push({
    id, name: String(value.name || type + ' light'), type,
    color: __color(value.color, '#ffffff'), intensity: value.intensity == null ? 1 : Number(value.intensity),
    position: __vec(value.position, [3, 6, 4]), target: __vec(value.target, [0, 0, 0]),
    castShadow: value.castShadow !== false
  });
  return id;
}
function material(options) {
  const value = options || {};
  const id = __id('mat', ++__materialCounter);
  __state.materials.push({
    id, name: String(value.name || 'Material ' + __materialCounter),
    baseColor: __color(value.color || value.baseColor, '#c8cbd0'),
    metalness: value.metalness == null ? 0.1 : Number(value.metalness),
    roughness: value.roughness == null ? 0.65 : Number(value.roughness),
    opacity: value.opacity == null ? 1 : Number(value.opacity),
    transparent: Boolean(value.transparent),
    emissive: __color(value.emissive, '#000000'),
    emissiveIntensity: value.emissiveIntensity == null ? 0 : Number(value.emissiveIntensity),
    wireframe: Boolean(value.wireframe),
    textureAttachmentId: value.texture || null,
    textureRepeat: Array.isArray(value.textureRepeat) ? value.textureRepeat.map(Number) : [1, 1],
    textureRotation: value.textureRotation == null ? 0 : Number(value.textureRotation)
  });
  return id;
}
function group(options) {
  const object = __base('group', options || {});
  return __add(object);
}
function __primitive(geometry, options) {
  const object = __base('primitive', options || {});
  object.geometry = geometry;
  return __add(object);
}
function box(options) {
  const v = options || {};
  return __primitive({ type: 'box', width: Number(v.size ? v.size[0] : v.width || 1), height: Number(v.size ? v.size[1] : v.height || 1), depth: Number(v.size ? v.size[2] : v.depth || 1), widthSegments: Number(v.segments || 1), heightSegments: Number(v.segments || 1), depthSegments: Number(v.segments || 1) }, v);
}
function sphere(options) {
  const v = options || {};
  return __primitive({ type: 'sphere', radius: Number(v.radius || 0.5), widthSegments: Number(v.segments || 24), heightSegments: Number(v.rings || 16) }, v);
}
function cylinder(options) {
  const v = options || {};
  return __primitive({ type: 'cylinder', radiusTop: Number(v.radiusTop == null ? v.radius || 0.5 : v.radiusTop), radiusBottom: Number(v.radiusBottom == null ? v.radius || 0.5 : v.radiusBottom), height: Number(v.height || 1), radialSegments: Number(v.segments || 24) }, v);
}
function cone(options) {
  const v = options || {};
  return __primitive({ type: 'cone', radius: Number(v.radius || 0.5), height: Number(v.height || 1), radialSegments: Number(v.segments || 24) }, v);
}
function plane(options) {
  const v = options || {};
  return __primitive({ type: 'plane', width: Number(v.width || 1), height: Number(v.height || 1), widthSegments: Number(v.widthSegments || 1), heightSegments: Number(v.heightSegments || 1) }, v);
}
function torus(options) {
  const v = options || {};
  return __primitive({ type: 'torus', radius: Number(v.radius || 1), tube: Number(v.tube || 0.3), radialSegments: Number(v.radialSegments || 16), tubularSegments: Number(v.tubularSegments || 48) }, v);
}
function icosahedron(options) {
  const v = options || {};
  return __primitive({ type: 'icosahedron', radius: Number(v.radius || 0.5), detail: Number(v.detail || 0) }, v);
}
function custom(options) {
  const v = options || {};
  return __primitive({ type: 'custom', vertices: Array.isArray(v.vertices) ? v.vertices.map(Number) : [], indices: Array.isArray(v.indices) ? v.indices.map(Number) : [] }, v);
}
function model(options) {
  const v = options || {};
  const object = __base('model', v);
  object.assetId = String(v.assetId || '');
  object.modelFormat = String(v.format || 'glb');
  return __add(object);
}
function transform(id, options) {
  const object = __state.objects.find((entry) => entry.id === id);
  if (!object) throw new Error('Unknown object: ' + id);
  const v = options || {};
  if (v.position) object.position = __vec(v.position, object.position);
  if (v.rotation) object.rotation = __vec(v.rotation, object.rotation);
  if (v.scale) object.scale = __vec(v.scale, object.scale);
  if (v.parent !== undefined) object.parentId = v.parent;
  if (v.material !== undefined) object.materialId = v.material;
  if (v.visible !== undefined) object.visible = Boolean(v.visible);
  return id;
}
function instances(id, list) {
  const object = __state.objects.find((entry) => entry.id === id);
  if (!object) throw new Error('Unknown object: ' + id);
  object.instances = Array.isArray(list) ? list.map((entry) => ({
    position: __vec(entry.position, [0, 0, 0]),
    rotation: __vec(entry.rotation, [0, 0, 0]),
    scale: __vec(entry.scale, [1, 1, 1])
  })) : [];
  return id;
}
function animate(options) {
  const v = options || {};
  const id = __id('anim', ++__animationCounter);
  __state.animations.push({
    id, name: String(v.name || 'Animation ' + __animationCounter),
    duration: Number(v.duration || 3), loop: v.loop !== false,
    tracks: Array.isArray(v.tracks) ? v.tracks : []
  });
  return id;
}
function interact(options) {
  const v = options || {};
  const id = __id('int', ++__interactionCounter);
  __state.interactions.push({
    id, name: String(v.name || v.action || 'Interaction'), type: String(v.type || 'click'),
    objectId: v.objectId || null, key: v.key || null, action: String(v.action || 'message'),
    axis: v.axis || 'y', speed: Number(v.speed || 0), distance: Number(v.distance || 0),
    message: String(v.message || '')
  });
  return id;
}
function log(value) { __logs.push(String(value).slice(0, 500)); }
Object.defineProperty(globalThis, '__state', { value: __state, writable: false, configurable: false });
Object.defineProperty(globalThis, '__logs', { value: __logs, writable: false, configurable: false });
`;

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message.replace(/^[^:]+:\s*/, '').slice(0, 600);
  }
  return 'The scene script failed.';
}

export interface ScriptExecutionResult {
  scene: unknown;
  logs: string[];
}

export function executeThreeScript(source: string): ScriptExecutionResult {
  if (typeof source !== 'string' || source.trim().length === 0) {
    throw new ValidationError('The scene script is empty.');
  }
  if (source.length > THREE_MAX_SCRIPT_CHARS) {
    throw new ValidationError(
      `The scene script exceeds the ${THREE_MAX_SCRIPT_CHARS.toLocaleString()} character limit.`,
    );
  }

  const isolate = new ivm.Isolate({ memoryLimit: 32 });
  try {
    const context = isolate.createContextSync();
    const script = isolate.compileScriptSync(
      `${PRELUDE}\n${source}\n;globalThis.__result = JSON.stringify({ scene: __state, logs: __logs });`,
      { filename: 'scene-script.js' },
    );
    script.runSync(context, { timeout: THREE_SCRIPT_TIMEOUT_MS });
    const serialized: unknown = context.global.getSync('__result', { copy: true });
    if (typeof serialized !== 'string') {
      throw new ValidationError('The scene script did not return a scene.');
    }
    const parsed: unknown = JSON.parse(serialized);
    if (typeof parsed !== 'object' || parsed === null || !('scene' in parsed)) {
      throw new ValidationError('The scene script did not return a scene.');
    }
    const logs = 'logs' in parsed && Array.isArray(parsed.logs) ? parsed.logs : [];
    return {
      scene: parsed.scene,
      logs: logs.filter((entry): entry is string => typeof entry === 'string').slice(0, 50),
    };
  } catch (error) {
    if (error instanceof ValidationError) throw error;
    throw new ValidationError(`Scene script failed: ${errorMessage(error)}`);
  } finally {
    isolate.dispose();
  }
}
