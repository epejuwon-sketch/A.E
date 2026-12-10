import type { ProviderContentPart } from '@/lib/modules/intelligence';

export type AttachmentKind = 'image' | 'audio' | 'video' | 'document' | 'model';

export type AttachmentStatus = 'uploaded' | 'processing' | 'processed' | 'failed' | 'removed';

export type AttachmentExtractionState =
  'not_applicable' | 'extracted' | 'provider_native' | 'unsupported' | 'failed';

export interface AttachmentSummary {
  id: string;
  kind: AttachmentKind;
  name: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  status: AttachmentStatus;
  extractionState: AttachmentExtractionState;
  url: string;
  createdAt: string;
}

export interface AttachmentRecord extends AttachmentSummary {
  ownerId: string;
  conversationId: string;
  messageId: string | null;
  storageName: string;
  extractedText: string | null;
  metadata: Record<string, unknown>;
  errorCode: string | null;
  updatedAt: string;
  deletedAt: string | null;
}

export interface CreateAttachmentInput {
  ownerId: string;
  conversationId: string;
  name: string;
  mimeType: string;
  bytes: Uint8Array;
}

export interface AttachmentCleanupReport {
  queued: number;
  completed: number;
  failed: number;
  missing: number;
  expiredAudio: number;
  orphanedFiles: number;
  pending: number;
  detail: string;
}

export interface AttachmentConversationRemoval {
  attachments: number;
  queued: number;
  cleanup: AttachmentCleanupReport;
}

export interface AttachmentContent {
  record: AttachmentRecord;
  bytes: Uint8Array;
  contentType: string;
}

export interface AttachmentProviderPart {
  part: ProviderContentPart;
  truncated: boolean;
}
