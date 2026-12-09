import type { DriveStatus } from '@/lib/modules/google-drive';

export type KnowledgeSourceKind =
  'memory' | 'project' | 'document' | 'drive' | 'conversation' | 'research' | 'research_evidence';

export type KnowledgeVerification =
  | 'owner_stated'
  | 'owner_approved'
  | 'verified'
  | 'document'
  | 'assistant_unverified'
  | 'metadata_only'
  | 'research_report'
  | 'research_evidence';

export interface KnowledgeSourceRef {
  kind: KnowledgeSourceKind;
  id: string;
  conversationId?: string;
  messageId?: string;
  documentId?: string;
  url?: string;
}

export interface KnowledgeHit {
  id: string;
  source: KnowledgeSourceKind;
  title: string;
  excerpt: string;
  score: number;
  verification: KnowledgeVerification;
  provenance: string;
  updatedAt: string;
  project?: string;
  category?: string;
  sourceRef: KnowledgeSourceRef;
  signals?: Array<{ name: string; weight: number; detail: string }>;
  reasons?: string[];
  temporal?: string;
  freshness?: unknown;
  semanticScore?: number | null;
  entities?: string[];
}

export interface KnowledgeConflict {
  reason: string;
  left: {
    id: string;
    source: KnowledgeSourceKind;
    title: string;
    content: string;
    updatedAt: string;
  };
  right: {
    id: string;
    source: KnowledgeSourceKind;
    title: string;
    content: string;
    updatedAt: string;
  };
}

export interface KnowledgeSourceSummary {
  kind: KnowledgeSourceKind;
  label: string;
  count: number;
  state: 'ready' | 'unconfigured' | 'connected' | 'blocked' | 'error';
  detail: string;
  lastUpdatedAt?: string | null;
}

export interface KnowledgeSearchOptions {
  sources?: readonly KnowledgeSourceKind[];
  project?: string;
  category?: string;
  limit?: number;
  excludeConversationId?: string;
}

export interface KnowledgeSearchResult {
  query: string;
  hits: KnowledgeHit[];
  conflicts: KnowledgeConflict[];
  sources: KnowledgeSourceSummary[];
  embeddings: {
    operational: boolean;
    detail: string;
  };
  total: number;
}

export interface KnowledgeStatus {
  sources: KnowledgeSourceSummary[];
  drive: DriveStatus;
  embeddings: {
    operational: boolean;
    detail: string;
  };
}
