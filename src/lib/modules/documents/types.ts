export type DocumentSourceType = 'drive' | 'upload' | 'generated';
export type DocumentIndexingStatus = 'pending' | 'indexed' | 'unsupported' | 'failed' | 'deleted';

export interface DocumentRecord {
  id: string;
  ownerId: string;
  sourceType: DocumentSourceType;
  sourceId: string;
  name: string;
  mimeType: string;
  sizeBytes: number | null;
  modifiedAt: string | null;
  contentHash: string | null;
  contentVersion: string | null;
  indexingStatus: DocumentIndexingStatus;
  errorCode: string | null;
  provenance: string;
  metadata: Record<string, unknown>;
  indexedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentChunk {
  id: string;
  ownerId: string;
  documentId: string;
  sequence: number;
  content: string;
  contentHash: string;
  heading?: string | null;
  sectionPath?: string | null;
  charStart?: number | null;
  charEnd?: number | null;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface DocumentChunkIndexEntry {
  document: DocumentRecord;
  chunk: DocumentChunk;
}

export interface IngestDocumentInput {
  ownerId: string;
  sourceType: DocumentSourceType;
  sourceId: string;
  name: string;
  mimeType: string;
  bytes: Uint8Array;
  modifiedAt?: string | null;
  metadata?: Record<string, unknown>;
  provenance?: string;
}

export interface IngestDocumentResult {
  document: DocumentRecord;
  status: 'indexed' | 'duplicate' | 'unsupported' | 'failed';
  chunks: number;
  detail: string;
}

export interface DocumentListResult {
  items: DocumentRecord[];
  total: number;
}

export interface DocumentSearchResult {
  document: DocumentRecord;
  chunk: DocumentChunk;
  score: number;
}

export interface RegisterDocumentMetadataInput {
  ownerId: string;
  sourceType: DocumentSourceType;
  sourceId: string;
  name: string;
  mimeType: string;
  sizeBytes?: number | null;
  modifiedAt?: string | null;
  metadata?: Record<string, unknown>;
  provenance?: string;
}

export interface DocumentRepository {
  ingest(input: IngestDocumentInput): Promise<IngestDocumentResult>;
  registerMetadata(input: RegisterDocumentMetadataInput): Promise<DocumentRecord>;
  get(ownerId: string, documentId: string): Promise<DocumentRecord | null>;
  list(ownerId: string, limit?: number): Promise<DocumentListResult>;
  search(ownerId: string, query: string, limit?: number): Promise<DocumentSearchResult[]>;
  listChunks(
    ownerId: string,
    options?: { documentId?: string; limit?: number },
  ): Promise<DocumentChunkIndexEntry[]>;
  removeLocalIndex(ownerId: string, documentId: string): Promise<boolean>;
  removeBySourceType(ownerId: string, sourceType: DocumentSourceType): Promise<number>;
  describe(): Promise<{ state: 'ready' | 'error'; detail: string; documents: number }>;
}
