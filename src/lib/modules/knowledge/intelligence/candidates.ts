import type { KnowledgeSourceKind, KnowledgeVerification } from '../types';

export interface KnowledgeCandidate {
  key: string;
  source: KnowledgeSourceKind;
  id: string;
  chunkId: string | null;
  title: string;
  content: string;
  excerpt: string;
  project: string | null;
  category: string | null;
  verification: KnowledgeVerification;
  provenance: string;
  sourceRef: {
    kind: KnowledgeSourceKind;
    id: string;
    conversationId?: string;
    messageId?: string;
    documentId?: string;
    url?: string;
  };
  createdAt: string | null;
  updatedAt: string | null;
  publishedAt: string | null;
  indexedAt: string | null;
  verifiedAt: string | null;
  expiresAt: string | null;
  supersededBy: string | null;
  archived: boolean;
  statusHint: string | null;
  importance: number;
  reliability: number;
  approved: boolean;
  attributes: Record<string, unknown>;
  heading: string | null;
  sectionPath: string | null;
  charStart: number | null;
  charEnd: number | null;
}

export function candidateKey(
  source: KnowledgeSourceKind,
  id: string,
  chunkId?: string | null,
): string {
  return chunkId ? `${source}:${id}:${chunkId}` : `${source}:${id}`;
}

export function excerpt(value: string, limit = 700): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  return clean.length > limit ? `${clean.slice(0, limit - 1)}…` : clean;
}

export function stripMarkdown(value: string): string {
  return value
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
