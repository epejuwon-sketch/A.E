export {
  audioGain,
  fadeProgress,
  motionTransform,
  textOpacity,
  timelineDuration,
  transitionAlpha,
} from './motion';
export { VIDEO_TEMPLATES, videoTemplate } from './presets';
export {
  createVideoRepository,
  getVideoRepository,
  resetVideoRepositoryForTests,
} from './repository';
export type { VideoRepository, VideoRepositoryOptions } from './repository';
export { createVideoService, getVideoService, resetVideoServiceForTests } from './service';
export type { VideoService, VideoServiceOptions } from './service';
export type {
  VideoAssistMode,
  VideoAssistResult,
  VideoCanvas,
  VideoClip,
  VideoExportFormat,
  VideoExportRecordInput,
  VideoExportVerification,
  VideoImageClip,
  VideoMediaClip,
  VideoOutlineScene,
  VideoProjectAsset,
  VideoProjectCreateInput,
  VideoProjectDetail,
  VideoProjectExport,
  VideoProjectListOptions,
  VideoProjectListResult,
  VideoProjectStatus,
  VideoProjectSummary,
  VideoProjectUpdateInput,
  VideoProjectVersion,
  VideoStudioStatus,
  VideoTextClip,
  VideoTimelineDocument,
  VideoTrack,
  VideoTrackKind,
} from './types';
export type { VideoFileInfo } from './video-info';
export { videoFileInfo } from './video-info';
