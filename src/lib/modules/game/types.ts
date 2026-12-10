import type { ThreeSceneDocument } from '@/lib/modules/three/types';

export const GAME_DIMENSIONS = ['2d', '3d'] as const;
export type GameDimension = (typeof GAME_DIMENSIONS)[number];

export const GAME_GENRES = [
  'platformer',
  'puzzle',
  'arcade',
  'exploration',
  'racing',
  'adventure',
  'obstacle',
  'educational',
  'sandbox',
  'strategy',
  'sports',
] as const;
export type GameGenre = (typeof GAME_GENRES)[number];

export const GAME_RUNTIMES = ['platformer', 'topdown', 'racing', 'quiz', 'exploration'] as const;
export type GameRuntimeKind = (typeof GAME_RUNTIMES)[number];

export const GAME_ENTITY_KINDS = [
  'player',
  'platform',
  'wall',
  'collectible',
  'hazard',
  'checkpoint',
  'goal',
  'npc',
  'trigger',
  'door',
  'switch',
  'moving_platform',
  'vehicle',
  'scenery',
] as const;
export type GameEntityKind = (typeof GAME_ENTITY_KINDS)[number];

export const GAME_BEHAVIOR_TYPES = [
  'none',
  'patrol',
  'spin',
  'bob',
  'move_platform',
  'chase',
  'dialogue',
  'switch',
  'door',
  'checkpoint',
  'goal',
  'hazard',
  'collectible',
  'vehicle',
  'trigger',
] as const;
export type GameBehaviorType = (typeof GAME_BEHAVIOR_TYPES)[number];

export const GAME_OBJECTIVES = [
  'collect',
  'reach',
  'score',
  'checkpoints',
  'quiz',
  'flags',
] as const;
export type GameObjectiveType = (typeof GAME_OBJECTIVES)[number];

export type Vec3 = [number, number, number];

export interface GameDialogueLine {
  speaker: string;
  text: string;
}

export interface GameDialogueChoice {
  label: string;
  response: string;
  setFlag: string | null;
}

export interface GameBehavior {
  type: GameBehaviorType;
  speed: number;
  axis: 'x' | 'y' | 'z';
  distance: number;
  phase: number;
  targetId: string | null;
  message: string;
  dialogue: GameDialogueLine[];
  choices: GameDialogueChoice[];
  points: number;
  damage: number;
  flag: string | null;
  requireFlag: string | null;
  nextLevelId: string | null;
  item: string | null;
}

export interface GameEntity {
  id: string;
  name: string;
  kind: GameEntityKind;
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
  size: Vec3;
  color: string;
  collision: 'none' | 'box' | 'sphere';
  physics: 'static' | 'dynamic' | 'kinematic';
  assetId: string | null;
  modelFormat: 'glb' | 'gltf' | 'obj' | null;
  visible: boolean;
  label: string;
  tags: string[];
  behavior: GameBehavior;
}

export interface GameCameraSettings {
  mode: 'follow' | 'fixed' | 'orbit' | 'first_person';
  distance: number;
  height: number;
  fov: number;
  sensitivity: number;
}

export interface GameLightingSettings {
  ambient: string;
  sun: string;
  fogColor: string;
  fogNear: number;
  fogFar: number;
  shadows: boolean;
}

export interface GameThreeSceneReference {
  projectId: string;
  projectVersion: number;
  scene: ThreeSceneDocument;
}

export interface GameQuizQuestion {
  id: string;
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface GameObjective {
  type: GameObjectiveType;
  target: number;
  label: string;
}

export interface GameLevel {
  id: string;
  name: string;
  runtime: GameRuntimeKind;
  background: string;
  groundColor: string;
  accent: string;
  world: { width: number; height: number; depth: number };
  spawn: Vec3;
  spawnYaw: number;
  gravity: number;
  entities: GameEntity[];
  objective: GameObjective;
  timeLimitSeconds: number;
  nextLevelId: string | null;
  camera: GameCameraSettings;
  lighting: GameLightingSettings;
  threeScene: GameThreeSceneReference | null;
  questions: GameQuizQuestion[];
  musicAttachmentId: string | null;
  ambientAttachmentId: string | null;
}

export interface GamePlayerSettings {
  entityId: string;
  speed: number;
  runMultiplier: number;
  jumpVelocity: number;
  gravity: number;
  health: number;
  respawnDelay: number;
}

export interface GameKeyboardMap {
  forward: string;
  back: string;
  left: string;
  right: string;
  jump: string;
  run: string;
  interact: string;
  pause: string;
  restart: string;
}

export interface GameTouchSettings {
  show: boolean;
  layout: 'dpad' | 'joystick';
  buttonSize: number;
  opacity: number;
  deadZone: number;
}

export interface GameAccessibilitySettings {
  reducedMotion: boolean;
  highContrast: boolean;
  largeControls: boolean;
  screenShake: boolean;
}

export interface GameControlsSettings {
  keyboard: GameKeyboardMap;
  touch: GameTouchSettings;
  accessibility: GameAccessibilitySettings;
}

export interface GameUiSettings {
  accent: string;
  panel: string;
  text: string;
  radius: number;
  title: string;
  subtitle: string;
  startLabel: string;
  pauseTitle: string;
  restartLabel: string;
  completeTitle: string;
  gameOverTitle: string;
  controlsHint: string;
  showScore: boolean;
  showHealth: boolean;
  showTimer: boolean;
  showObjective: boolean;
  showInventory: boolean;
  showFps: boolean;
}

export interface GameAudioCues {
  jump: string | null;
  collect: string | null;
  hit: string | null;
  checkpoint: string | null;
  goal: string | null;
  click: string | null;
  complete: string | null;
}

export interface GameAudioSettings {
  master: number;
  music: number;
  sfx: number;
  muted: boolean;
  musicAttachmentId: string | null;
  cues: GameAudioCues;
}

export interface GameProjectDocument {
  schemaVersion: 1;
  title: string;
  description: string;
  genre: GameGenre;
  dimension: GameDimension;
  templateId: string;
  player: GamePlayerSettings;
  controls: GameControlsSettings;
  ui: GameUiSettings;
  audio: GameAudioSettings;
  levels: GameLevel[];
  startLevelId: string;
}

export interface GameProjectMetrics {
  levelCount: number;
  entityCount: number;
  collectibleCount: number;
  modelCount: number;
  audioCount: number;
  estimatedTriangles: number;
  warnings: string[];
}

export type GameProjectStatus = 'active' | 'archived';
export type GameAssetRole = 'model' | 'texture' | 'audio' | 'image' | 'reference';
export type GameBuildStatus = 'queued' | 'building' | 'completed' | 'failed' | 'cancelled';

export interface GameProjectSummary {
  id: string;
  conversationId: string;
  name: string;
  description: string;
  brief: string;
  templateId: string;
  genre: GameGenre;
  dimension: GameDimension;
  status: GameProjectStatus;
  currentVersion: number;
  levelCount: number;
  entityCount: number;
  buildCount: number;
  versionCount: number;
  assetCount: number;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface GameProjectVersion {
  id: string;
  projectId: string;
  version: number;
  project: GameProjectDocument;
  sourceAssetIds: string[];
  metrics: GameProjectMetrics;
  createdAt: string;
}

export interface GameProjectAsset {
  id: string;
  name: string;
  kind: 'image' | 'audio' | 'video' | 'document' | 'model';
  mimeType: string;
  sizeBytes: number;
  url: string;
  role: GameAssetRole;
  linked: boolean;
}

export interface GameProjectDetail extends GameProjectSummary {
  project: GameProjectDocument;
  metrics: GameProjectMetrics;
  assets: GameProjectAsset[];
  versions: GameProjectVersion[];
  builds: GameBuildRecord[];
}

export interface GameBuildRecord {
  id: string;
  projectId: string;
  projectVersion: number;
  jobId: string | null;
  status: GameBuildStatus;
  format: 'html';
  runtimeVersion: string;
  sizeBytes: number;
  sha256: string | null;
  warnings: string[];
  errorCode: string | null;
  errorDetail: string | null;
  metadata: Record<string, unknown>;
  downloadUrl: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface GameProjectListOptions {
  query?: string;
  status?: GameProjectStatus | 'all';
  genre?: GameGenre;
  sort?: 'updated' | 'created' | 'name';
  limit?: number;
  offset?: number;
}

export interface GameProjectListResult {
  items: GameProjectSummary[];
  total: number;
  limit: number;
  offset: number;
}

export interface GameProjectCreateInput {
  name: string;
  description?: string;
  brief?: string;
  templateId?: string;
}

export interface GameProjectUpdateInput {
  name?: string;
  description?: string;
  brief?: string;
  status?: GameProjectStatus;
}

export interface GameVersionSaveInput {
  project: GameProjectDocument;
  expectedVersion: number;
}

export interface GameRuntimeAsset {
  id: string;
  kind: GameProjectAsset['kind'];
  mimeType: string;
  dataUrl: string;
}

export interface GameRuntimeProject {
  runtimeVersion: string;
  project: GameProjectDocument;
  assets: GameRuntimeAsset[];
  builtAt: string;
}

export interface GameStudioStatus {
  storage: { ready: boolean; detail: string };
  runtime: { version: string; bundleReady: boolean; detail: string };
  provider: { usable: boolean; state: string; detail: string };
  projects: number;
  builds: number;
}

export interface GameAssistInput {
  mode: 'generate' | 'patch';
  brief?: string;
  instruction?: string;
  expectedVersion?: number;
}

export interface GameAssistResult {
  mode: 'generate' | 'patch';
  summary: string;
  project: GameProjectDocument;
  detail: GameProjectDetail | null;
  limitations: string[];
  provider: string;
  model: string;
}

export interface GameValidationResult {
  project: GameProjectDocument;
  metrics: GameProjectMetrics;
  warnings: string[];
}
