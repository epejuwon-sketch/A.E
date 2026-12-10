import type { MediaAssetSummary } from '@/lib/modules/multimodal';

import type { StudioFont } from './fonts';

export type StudioProjectStatus = 'active' | 'archived';
export type StudioAssetRole = 'generated' | 'uploaded' | 'composed' | 'linked';
export type StudioExportFormat = 'png' | 'jpeg';

export interface StudioCanvasDocument {
  version: 1;
  canvas: {
    width: number;
    height: number;
    background: string;
  };
  elements: StudioElement[];
}

interface StudioElementBase {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
}

export interface StudioImageElement extends StudioElementBase {
  type: 'image';
  assetId: string;
  fit: 'cover' | 'contain';
  radius: number;
}

export interface StudioTextElement extends StudioElementBase {
  type: 'text';
  text: string;
  fontFamily: StudioFont;
  fontSize: number;
  fontWeight: 400 | 500 | 600 | 700;
  color: string;
  backgroundColor: string | null;
  align: 'left' | 'center' | 'right';
  lineHeight: number;
  letterSpacing: number;
}

export interface StudioShapeElement extends StudioElementBase {
  type: 'shape';
  shape: 'rectangle' | 'ellipse' | 'line';
  fill: string;
  radius: number;
}

export type StudioElement = StudioImageElement | StudioTextElement | StudioShapeElement;

export interface StudioProjectSummary {
  id: string;
  name: string;
  description: string;
  brief: string;
  conversationId: string;
  brandKitId: string | null;
  status: StudioProjectStatus;
  compositionCount: number;
  assetCount: number;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface StudioBrandKit {
  id: string;
  name: string;
  logoAttachmentId: string | null;
  logo: MediaAssetSummary | null;
  primaryColor: string;
  secondaryColor: string;
  headingFont: StudioFont;
  bodyFont: StudioFont;
  guidance: string;
  layoutPreferences: {
    padding: number;
    align: 'left' | 'center' | 'right';
  };
  createdAt: string;
  updatedAt: string;
}

export interface StudioCompositionSummary {
  id: string;
  projectId: string;
  name: string;
  currentVersion: number;
  width: number;
  height: number;
  background: string;
  elementCount: number;
  sourceAssetIds: string[];
  exportCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface StudioComposition extends StudioCompositionSummary {
  document: StudioCanvasDocument;
}

export interface StudioCompositionVersion {
  id: string;
  compositionId: string;
  version: number;
  width: number;
  height: number;
  background: string;
  document: StudioCanvasDocument;
  sourceAssetIds: string[];
  createdAt: string;
}

export interface StudioProjectAsset {
  asset: MediaAssetSummary;
  role: StudioAssetRole;
  linked: boolean;
  exportId: string | null;
}

export interface StudioExport {
  id: string;
  projectId: string;
  compositionId: string;
  compositionVersion: number;
  attachmentId: string;
  format: StudioExportFormat;
  width: number;
  height: number;
  quality: number | null;
  fileSizeBytes: number;
  url: string;
  createdAt: string;
}

export interface StudioProjectDetail extends StudioProjectSummary {
  brandKit: StudioBrandKit | null;
  assets: StudioProjectAsset[];
  compositions: StudioComposition[];
  exports: StudioExport[];
}

export interface StudioProjectListOptions {
  query?: string;
  status?: StudioProjectStatus | 'all';
  sort?: 'updated' | 'created' | 'name';
  limit?: number;
  offset?: number;
}

export interface StudioProjectListResult {
  items: StudioProjectSummary[];
  total: number;
  limit: number;
  offset: number;
}

export interface StudioStatus {
  storage: {
    ready: boolean;
    detail: string;
  };
  projects: number;
  archivedProjects: number;
  compositions: number;
  exports: number;
  editor: {
    state: 'client_side';
    detail: string;
  };
  export: {
    state: 'client_side';
    formats: StudioExportFormat[];
    maxDimension: number;
    detail: string;
  };
}

export interface StudioCreateProjectInput {
  name: string;
  description?: string;
  brief?: string;
  brandKitId?: string | null;
}

export interface StudioUpdateProjectInput {
  name?: string;
  description?: string;
  brief?: string;
  brandKitId?: string | null;
  status?: StudioProjectStatus;
}

export interface StudioBrandKitInput {
  name: string;
  logoAttachmentId?: string | null;
  primaryColor: string;
  secondaryColor: string;
  headingFont: StudioFont;
  bodyFont: StudioFont;
  guidance?: string;
  layoutPreferences?: {
    padding?: number;
    align?: 'left' | 'center' | 'right';
  };
}

export interface StudioExportInput {
  attachmentId: string;
  format: StudioExportFormat;
  compositionVersion: number;
  quality?: number | null;
}
