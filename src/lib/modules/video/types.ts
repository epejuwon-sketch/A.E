import type { ProviderStatus } from '@/lib/modules/intelligence';
import type { MediaAssetSummary } from '@/lib/modules/multimodal';
import type { StudioFont } from '@/lib/modules/studio/fonts';

export type VideoProjectStatus = 'active' | 'archived';
export type VideoTrackKind = 'visual' | 'text' | 'audio';
export type VideoClipType = 'image' | 'video' | 'text' | 'audio';
export type VideoAnimationPreset =
  'none' | 'fade' | 'slide_left' | 'slide_up' | 'scale_in' | 'ken_burns';
export type VideoTransitionKind = 'cut' | 'fade';
export type VideoTextPosition = 'center' | 'lower' | 'upper';
export type VideoExportFormat = 'webm' | 'mp4';

export interface VideoCanvas {
  width: number;
  height: number;
  fps: number;
  background: string;
}

export interface VideoMotion {
  preset: VideoAnimationPreset;
  inDuration: number;
  outDuration: number;
}

export interface VideoTransition {
  kind: VideoTransitionKind;
  duration: number;
}

export interface VideoSceneMeta {
  title: string;
  description: string;
  notes: string;
}

export interface VideoClipBase {
  id: string;
  start: number;
  duration: number;
  transition: VideoTransition;
}

export interface VideoImageClip extends VideoClipBase {
  type: 'image';
  assetId: string | null;
  fit: 'cover' | 'contain';
  radius: number;
  opacity: number;
  motion: VideoMotion;
  scene: VideoSceneMeta;
}

export interface VideoMediaClip extends VideoClipBase {
  type: 'video';
  assetId: string;
  trimStart: number;
  fit: 'cover' | 'contain';
  radius: number;
  opacity: number;
  motion: VideoMotion;
  scene: VideoSceneMeta;
}

export interface VideoTextClip extends VideoClipBase {
  type: 'text';
  text: string;
  fontFamily: StudioFont;
  fontSize: number;
  fontWeight: 400 | 500 | 600 | 700;
  color: string;
  backgroundColor: string | null;
  align: 'left' | 'center' | 'right';
  position: VideoTextPosition;
  lineHeight: number;
  motion: VideoMotion;
}

export interface VideoAudioClip extends VideoClipBase {
  type: 'audio';
  assetId: string;
  trimStart: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  muted: boolean;
}

export type VideoClip = VideoImageClip | VideoMediaClip | VideoTextClip | VideoAudioClip;

export interface VideoTrack {
  id: string;
  name: string;
  kind: VideoTrackKind;
  hidden: boolean;
  muted: boolean;
  volume: number;
  clips: VideoClip[];
}

export interface VideoTimelineDocument {
  version: 1;
  canvas: VideoCanvas;
  tracks: VideoTrack[];
}

export interface VideoProjectSummary {
  id: string;
  studioProjectId: string | null;
  studioProjectName: string | null;
  conversationId: string;
  name: string;
  description: string;
  brief: string;
  templateId: string;
  width: number;
  height: number;
  fps: number;
  status: VideoProjectStatus;
  currentVersion: number;
  durationSeconds: number;
  sceneCount: number;
  clipCount: number;
  trackCount: number;
  exportCount: number;
  versionCount: number;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface VideoProjectAsset {
  asset: MediaAssetSummary;
  source: 'video_conversation' | 'studio_project' | 'linked';
  linked: boolean;
}

export interface VideoProjectVersion {
  id: string;
  projectId: string;
  version: number;
  timeline: VideoTimelineDocument;
  sourceAssetIds: string[];
  durationSeconds: number;
  sceneCount: number;
  clipCount: number;
  createdAt: string;
}

export interface VideoExportVerification {
  container: 'mp4' | 'webm';
  mimeType: 'verified';
  dimensions: 'verified' | 'unavailable';
  duration: 'verified' | 'reported';
}

export interface VideoProjectExport {
  id: string;
  projectId: string;
  projectVersion: number;
  attachmentId: string;
  format: VideoExportFormat;
  mimeType: string;
  width: number;
  height: number;
  fps: number;
  durationSeconds: number;
  fileSizeBytes: number;
  url: string;
  verification: VideoExportVerification;
  createdAt: string;
}

export interface VideoProjectDetail extends VideoProjectSummary {
  timeline: VideoTimelineDocument;
  assets: VideoProjectAsset[];
  versions: VideoProjectVersion[];
  exports: VideoProjectExport[];
  sourceAssetIds: string[];
}

export interface VideoProjectListOptions {
  query?: string;
  status?: VideoProjectStatus | 'all';
  sort?: 'updated' | 'created' | 'name';
  limit?: number;
  offset?: number;
}

export interface VideoProjectListResult {
  items: VideoProjectSummary[];
  total: number;
  limit: number;
  offset: number;
  counts: { active: number; archived: number };
}

export interface VideoProjectCreateInput {
  name: string;
  description?: string;
  brief?: string;
  templateId?: string;
  width?: number;
  height?: number;
  fps?: number;
  studioProjectId?: string | null;
}

export interface VideoProjectUpdateInput {
  name?: string;
  description?: string;
  brief?: string;
  studioProjectId?: string | null;
  status?: VideoProjectStatus;
  timeline?: VideoTimelineDocument;
  expectedVersion?: number;
}

export interface VideoExportRecordInput {
  attachmentId: string;
  projectVersion: number;
  format: VideoExportFormat;
  width: number;
  height: number;
  fps: number;
  durationSeconds: number;
}

export interface VideoOutlineScene {
  title: string;
  description: string;
  durationSeconds: number;
  visualDirection: string;
}

export type VideoAssistMode = 'outline' | 'titles' | 'narration';

export interface VideoAssistResult {
  mode: VideoAssistMode;
  outline: VideoOutlineScene[] | null;
  text: string | null;
  provider: string;
  model: string;
}

export interface VideoStudioStatus {
  storage: { ready: boolean; detail: string };
  counts: {
    projects: number;
    archivedProjects: number;
    versions: number;
    exports: number;
    timelineSeconds: number;
  };
  upload: {
    imageBytes: number;
    audioBytes: number;
    videoBytes: number;
    maxProjectSeconds: number;
    videoMimeTypes: ['video/mp4', 'video/webm'];
    detail: string;
  };
  preview: {
    state: 'browser_required';
    detail: string;
  };
  export: {
    state: 'browser_required';
    formats: VideoExportFormat[];
    serverEncoding: 'unavailable';
    detail: string;
    limitations: string[];
  };
  assistant: {
    state: 'provider_dependent';
    provider: Pick<
      ProviderStatus,
      'id' | 'displayName' | 'state' | 'verified' | 'usable' | 'detail' | 'model'
    >;
    detail: string;
  };
}
