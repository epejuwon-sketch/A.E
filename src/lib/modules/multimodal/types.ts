import type { AttachmentSummary } from '@/lib/modules/attachments';
import type { ProviderModalityStatus, ProviderStatus } from '@/lib/modules/intelligence';

export type MediaOrigin = 'upload' | 'generated' | 'edited' | 'audio_output';

export type MediaAssetStatus = 'ready' | 'deleted';

export interface MediaTechnicalMetadata {
  format: string | null;
  durationSeconds: number | null;
  durationAccuracy: 'container' | 'estimated' | 'reported' | 'unavailable' | null;
  width: number | null;
  height: number | null;
  sampleRate: number | null;
  channels: number | null;
  bitrateKbps: number | null;
  codec: string | null;
}

export interface MediaAssetSummary {
  id: string;
  attachmentId: string;
  conversationId: string;
  conversationTitle: string | null;
  kind: AttachmentSummary['kind'];
  name: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  origin: MediaOrigin;
  status: MediaAssetStatus;
  provider: string | null;
  model: string | null;
  prompt: string | null;
  aspectRatio: string | null;
  parentId: string | null;
  rootId: string;
  version: number;
  generationJobId: string | null;
  media: MediaTechnicalMetadata | null;
  createdAt: string;
  updatedAt: string;
}

export interface MediaListOptions {
  limit?: number;
  offset?: number;
  kind?: AttachmentSummary['kind'];
  origin?: MediaOrigin;
  query?: string;
}

export interface MediaListResult {
  items: MediaAssetSummary[];
  total: number;
  limit: number;
  offset: number;
}

export interface ImageAssetRequest {
  ownerId: string;
  conversationId: string;
  prompt: string;
  aspectRatio: string;
  numberOfImages: number;
  generationJobId: string;
  signal?: AbortSignal;
}

export interface ImageEditAssetRequest extends ImageAssetRequest {
  sourceAttachmentId: string;
}

export interface GeneratedImageAsset {
  asset: MediaAssetSummary;
  messageId: string;
}

export interface MultimodalImageStatus {
  configured: boolean;
  available: boolean;
  state: ProviderModalityStatus['state'] | 'unsupported';
  model: string;
  editModel: string | null;
  maxOutputs: number;
  aspectRatios: string[];
  detail: string;
  limitations: string[];
}

export interface MultimodalStatus {
  provider: Pick<
    ProviderStatus,
    'id' | 'displayName' | 'state' | 'verified' | 'usable' | 'detail' | 'model'
  >;
  imageGeneration: MultimodalImageStatus;
  voice: {
    browserSynthesis: 'client_side';
    serverSynthesis: 'unavailable';
    detail: string;
  };
  media: {
    total: number;
    images: number;
    audio: number;
    videos: number;
    documents: number;
    models: number;
    maxImageBytes: number;
    maxAudioBytes: number;
    maxVideoBytes: number;
    maxModelBytes: number;
    maxPerMessage: number;
    retentionDays: number;
  };
}

export interface MediaMetadata {
  attachmentId: string;
  ownerId: string;
  origin: MediaOrigin;
  provider: string | null;
  model: string | null;
  prompt: string | null;
  aspectRatio: string | null;
  parentAttachmentId: string | null;
  rootAttachmentId: string;
  version: number;
  generationJobId: string | null;
  generationOutputIndex: number;
  status: MediaAssetStatus;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}
