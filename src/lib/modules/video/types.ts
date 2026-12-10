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
export type VideoNarrationStatus = 'draft' | 'accepted' | 'archived';
export type VideoNarrationSource = 'owner' | 'gemini';
export type VideoNarrationAudioKind = 'imported' | 'generated';
export type VideoDerivedAssetKind = 'thumbnail' | 'filmstrip_frame';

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
  narrationRequired: boolean;
  narrationCount: number;
  derivedCount: number;
  thumbnailUrl: string | null;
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
  audio?: 'verified' | 'absent' | 'unavailable';
  audioTracks?: number;
  videoTracks?: number;
}

export interface VideoExportSettings {
  presetId: string | null;
  videoBitsPerSecond: number;
  audioBitsPerSecond: number;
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
  settings: VideoExportSettings | null;
  createdAt: string;
}

export interface VideoNarrationVersion {
  id: string;
  scriptId: string;
  version: number;
  body: string;
  estimatedSeconds: number;
  source: VideoNarrationSource;
  provider: string | null;
  model: string | null;
  createdAt: string;
}

export interface VideoNarrationAudio {
  id: string;
  projectId: string;
  scriptId: string | null;
  sceneClipId: string | null;
  attachmentId: string;
  kind: VideoNarrationAudioKind;
  provider: string | null;
  model: string | null;
  voice: string | null;
  language: string | null;
  format: string;
  durationSeconds: number | null;
  jobId: string | null;
  url: string;
  createdAt: string;
}

export interface VideoNarrationScript {
  id: string;
  projectId: string;
  sceneClipId: string | null;
  sceneTitle: string | null;
  title: string;
  status: VideoNarrationStatus;
  currentVersion: number;
  estimatedSeconds: number;
  versions: VideoNarrationVersion[];
  audio: VideoNarrationAudio[];
  createdAt: string;
  updatedAt: string;
}

export interface VideoDerivedAsset {
  id: string;
  projectId: string;
  sourceAttachmentId: string;
  attachmentId: string;
  kind: VideoDerivedAssetKind;
  timeSeconds: number;
  frameIndex: number | null;
  width: number;
  height: number;
  method: 'browser_canvas';
  selected: boolean;
  url: string;
  createdAt: string;
}

export interface VideoProjectDetail extends VideoProjectSummary {
  timeline: VideoTimelineDocument;
  assets: VideoProjectAsset[];
  versions: VideoProjectVersion[];
  exports: VideoProjectExport[];
  narration: VideoNarrationScript[];
  narrationAudio: VideoNarrationAudio[];
  derivedAssets: VideoDerivedAsset[];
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
  narrationRequired?: boolean;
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
  presetId?: string | null;
  videoBitsPerSecond?: number;
  audioBitsPerSecond?: number;
}

export interface VideoOutlineScene {
  title: string;
  description: string;
  durationSeconds: number;
  visualDirection: string;
}

export type VideoAssistMode = 'outline' | 'titles' | 'narration' | 'narration_plan' | 'production';

export interface VideoNarrationPlanScene {
  sceneTitle: string;
  text: string;
  durationSeconds: number;
}

export interface VideoProductionReview {
  summary: string;
  checklist: string[];
  thumbnailMoments: Array<{ sceneTitle: string; timeSeconds: number }>;
  recommendedPresetId: string | null;
  limitations: string[];
}

export interface VideoAssistResult {
  mode: VideoAssistMode;
  outline: VideoOutlineScene[] | null;
  narrationPlan: VideoNarrationPlanScene[] | null;
  production: VideoProductionReview | null;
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
    narrationScripts: number;
    narrationAudio: number;
    derivedAssets: number;
    thumbnails: number;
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
  narration: {
    browserSpeech: 'client_side';
    serverSpeech: 'unavailable' | 'configured_unverified' | 'verified';
    model: string | null;
    voices: string[];
    languages: string[];
    detail: string;
    limitations: string[];
  };
  mediaProduction: {
    thumbnails: 'browser_canvas';
    filmstrips: 'browser_canvas';
    maxFilmstripFrames: number;
    thumbnailMaxWidth: number;
    derivedLimitPerProject: number;
    derivedLimitPerSource: number;
    detail: string;
  };
}
