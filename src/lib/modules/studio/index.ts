export {
  createStudioRepository,
  getStudioRepository,
  resetStudioRepositoryForTests,
} from './repository';
export type { StudioRepository, StudioRepositoryOptions } from './repository';
export { createStudioService, getStudioService, resetStudioServiceForTests } from './service';
export type { StudioService, StudioServiceOptions } from './service';
export {
  createBlankDocument,
  createImageElement,
  createShapeElement,
  createStarterDocument,
  createTextElement,
  applyBrandKit,
  clampDocument,
  resizeDocument,
  sourceAssetIds,
  studioElementId,
} from './document';
export { STUDIO_FONTS, STUDIO_FONT_IDS, studioFontCanvas, studioFontCss } from './fonts';
export type { StudioFont } from './fonts';
export { STUDIO_PRESETS, studioPreset } from './presets';
export type {
  StudioAssetRole,
  StudioBrandKit,
  StudioBrandKitInput,
  StudioCanvasDocument,
  StudioComposition,
  StudioCompositionSummary,
  StudioCompositionVersion,
  StudioCreateProjectInput,
  StudioElement,
  StudioExport,
  StudioExportFormat,
  StudioExportInput,
  StudioImageElement,
  StudioProjectAsset,
  StudioProjectDetail,
  StudioProjectListOptions,
  StudioProjectListResult,
  StudioProjectStatus,
  StudioProjectSummary,
  StudioShapeElement,
  StudioStatus,
  StudioTextElement,
  StudioUpdateProjectInput,
} from './types';
