import type { ProviderStatus } from '@/lib/modules/intelligence';
import type { MediaAssetSummary } from '@/lib/modules/multimodal';

export type ThreeProjectStatus = 'active' | 'archived';
export type ThreeGeometryType =
  'box' | 'sphere' | 'cylinder' | 'cone' | 'plane' | 'torus' | 'icosahedron' | 'custom';
export type ThreeRenderProfile = 'mobile' | 'balanced' | 'desktop' | 'high';
export type ThreeCameraType = 'perspective' | 'orthographic';
export type ThreeLightType = 'ambient' | 'directional' | 'hemisphere' | 'point' | 'spot';
export type ThreeObjectType = 'group' | 'primitive' | 'model';
export type ThreeAnimationProperty = 'position' | 'rotation' | 'scale';
export type ThreeEasing = 'linear' | 'ease_in' | 'ease_out' | 'ease_in_out';
export type ThreeInteractionType = 'click' | 'collect' | 'key' | 'trigger' | 'camera';
export type ThreeInteractionAction =
  | 'toggle_visibility'
  | 'rotate'
  | 'translate'
  | 'collect'
  | 'camera_focus'
  | 'message'
  | 'reset_scene';
export type ThreeExportFormat = 'glb' | 'gltf' | 'obj' | 'json';
export type ThreeAssetRole = 'texture' | 'model' | 'reference' | 'export';
export type ThreeModelFormat = 'glb' | 'gltf' | 'obj';

export type Vec3 = [number, number, number];

export interface ThreeBoxGeometry {
  type: 'box';
  width: number;
  height: number;
  depth: number;
  widthSegments: number;
  heightSegments: number;
  depthSegments: number;
}

export interface ThreeSphereGeometry {
  type: 'sphere';
  radius: number;
  widthSegments: number;
  heightSegments: number;
}

export interface ThreeCylinderGeometry {
  type: 'cylinder';
  radiusTop: number;
  radiusBottom: number;
  height: number;
  radialSegments: number;
}

export interface ThreeConeGeometry {
  type: 'cone';
  radius: number;
  height: number;
  radialSegments: number;
}

export interface ThreePlaneGeometry {
  type: 'plane';
  width: number;
  height: number;
  widthSegments: number;
  heightSegments: number;
}

export interface ThreeTorusGeometry {
  type: 'torus';
  radius: number;
  tube: number;
  radialSegments: number;
  tubularSegments: number;
}

export interface ThreeIcosahedronGeometry {
  type: 'icosahedron';
  radius: number;
  detail: number;
}

export interface ThreeCustomGeometry {
  type: 'custom';
  vertices: number[];
  indices: number[];
}

export type ThreeGeometry =
  | ThreeBoxGeometry
  | ThreeSphereGeometry
  | ThreeCylinderGeometry
  | ThreeConeGeometry
  | ThreePlaneGeometry
  | ThreeTorusGeometry
  | ThreeIcosahedronGeometry
  | ThreeCustomGeometry;

export interface ThreeCollision {
  type: 'none' | 'box' | 'sphere' | 'mesh';
  size: Vec3 | null;
  radius: number | null;
}

export interface ThreeInstanceTransform {
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
}

export interface ThreeSceneObject {
  id: string;
  name: string;
  type: ThreeObjectType;
  parentId: string | null;
  geometry: ThreeGeometry | null;
  assetId: string | null;
  modelFormat: ThreeModelFormat | null;
  materialId: string | null;
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
  visible: boolean;
  castShadow: boolean;
  receiveShadow: boolean;
  instances: ThreeInstanceTransform[];
  collision: ThreeCollision;
  pivot: Vec3;
  tags: string[];
  category: string;
}

export interface ThreeMaterial {
  id: string;
  name: string;
  baseColor: string;
  metalness: number;
  roughness: number;
  opacity: number;
  transparent: boolean;
  emissive: string;
  emissiveIntensity: number;
  wireframe: boolean;
  textureAttachmentId: string | null;
  textureRepeat: [number, number];
  textureRotation: number;
}

export interface ThreeLight {
  id: string;
  name: string;
  type: ThreeLightType;
  color: string;
  intensity: number;
  position: Vec3;
  target: Vec3;
  castShadow: boolean;
}

export interface ThreeCamera {
  type: ThreeCameraType;
  position: Vec3;
  target: Vec3;
  fov: number;
  orthoSize: number;
  near: number;
  far: number;
}

export interface ThreeAnimationKeyframe {
  time: number;
  value: Vec3;
  easing: ThreeEasing;
}

export interface ThreeAnimationTrack {
  objectId: string;
  property: ThreeAnimationProperty;
  keyframes: ThreeAnimationKeyframe[];
}

export interface ThreeAnimation {
  id: string;
  name: string;
  duration: number;
  loop: boolean;
  tracks: ThreeAnimationTrack[];
}

export interface ThreeInteraction {
  id: string;
  name: string;
  type: ThreeInteractionType;
  objectId: string | null;
  key: string | null;
  action: ThreeInteractionAction;
  axis: 'x' | 'y' | 'z';
  speed: number;
  distance: number;
  message: string;
}

export interface ThreeSceneSettings {
  background: string;
  ambientColor: string;
  ambientIntensity: number;
  fogColor: string;
  fogNear: number;
  fogFar: number;
  shadows: boolean;
  grid: boolean;
  navigation: 'orbit' | 'first_person';
  renderProfile: ThreeRenderProfile;
}

export interface ThreeSceneDocument {
  version: 1;
  name: string;
  settings: ThreeSceneSettings;
  camera: ThreeCamera;
  lights: ThreeLight[];
  materials: ThreeMaterial[];
  objects: ThreeSceneObject[];
  animations: ThreeAnimation[];
  interactions: ThreeInteraction[];
}

export interface ThreeSceneMetrics {
  objectCount: number;
  meshCount: number;
  materialCount: number;
  lightCount: number;
  animationCount: number;
  interactionCount: number;
  triangleCount: number;
  vertexCount: number;
  instanceCount: number;
  textureCount: number;
  estimatedTextureBytes: number;
  warnings: string[];
}

export interface ThreeProjectSummary {
  id: string;
  conversationId: string;
  name: string;
  description: string;
  brief: string;
  templateId: string;
  status: ThreeProjectStatus;
  currentVersion: number;
  objectCount: number;
  materialCount: number;
  animationCount: number;
  interactionCount: number;
  exportCount: number;
  versionCount: number;
  assetCount: number;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface ThreeProjectVersion {
  id: string;
  projectId: string;
  version: number;
  scene: ThreeSceneDocument;
  scriptSource: string;
  sourceAssetIds: string[];
  metrics: ThreeSceneMetrics;
  createdAt: string;
}

export interface ThreeProjectAsset {
  asset: MediaAssetSummary;
  role: ThreeAssetRole;
  linked: boolean;
}

export interface ThreeExportRecord {
  id: string;
  projectId: string;
  projectVersion: number;
  attachmentId: string;
  format: ThreeExportFormat;
  mimeType: string;
  sizeBytes: number;
  metadata: Record<string, unknown>;
  url: string;
  createdAt: string;
}

export interface ThreeProjectDetail extends ThreeProjectSummary {
  scene: ThreeSceneDocument;
  scriptSource: string;
  metrics: ThreeSceneMetrics;
  assets: ThreeProjectAsset[];
  versions: ThreeProjectVersion[];
  exports: ThreeExportRecord[];
}

export interface ThreeProjectListOptions {
  query?: string;
  status?: ThreeProjectStatus | 'all';
  sort?: 'updated' | 'created' | 'name';
  limit?: number;
  offset?: number;
}

export interface ThreeProjectListResult {
  items: ThreeProjectSummary[];
  total: number;
  limit: number;
  offset: number;
}

export interface ThreeStudioStatus {
  storage: { ready: boolean; detail: string };
  projects: number;
  archivedProjects: number;
  exports: number;
  engine: {
    state: 'browser_webgl';
    library: 'three.js';
    version: string;
    webgpuRequired: false;
    detail: string;
  };
  provider: ProviderStatus;
  limits: {
    maxObjects: number;
    maxTriangles: number;
    maxScriptCharacters: number;
    maxUploadBytes: number;
    profiles: ThreeRenderProfile[];
  };
}

export interface ThreeProjectCreateInput {
  name: string;
  description?: string;
  brief?: string;
  templateId?: string;
}

export interface ThreeProjectUpdateInput {
  name?: string;
  description?: string;
  brief?: string;
  status?: ThreeProjectStatus;
}

export interface ThreeScriptCompileInput {
  source: string;
  expectedVersion?: number;
  name?: string;
}

export interface ThreeScriptCompileResult {
  scene: ThreeSceneDocument;
  metrics: ThreeSceneMetrics;
  warnings: string[];
  logs: string[];
}

export interface ThreeAssistResult {
  mode: 'generate' | 'patch';
  summary: string;
  scene: ThreeSceneDocument | null;
  scriptSource: string | null;
  metrics: ThreeSceneMetrics | null;
  project: ThreeProjectDetail | null;
  limitations: string[];
  provider: string;
  model: string;
}

export interface ThreeExportInput {
  attachmentId: string;
  format: ThreeExportFormat;
  projectVersion: number;
  metadata?: Record<string, unknown>;
}

export interface ThreeScenePatchOperation {
  op: 'update_object' | 'add_object' | 'remove_object' | 'update_material' | 'set_camera';
  objectId?: string;
  materialId?: string;
  changes?: Record<string, unknown>;
  object?: Record<string, unknown>;
  material?: Record<string, unknown>;
  camera?: Record<string, unknown>;
}
