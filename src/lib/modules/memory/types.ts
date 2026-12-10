export const MEMORY_CATEGORIES = [
  'preference',
  'goal',
  'project',
  'decision',
  'constraint',
  'workflow',
  'reference',
  'instruction',
] as const;

export const MEMORY_DETAIL_CATEGORIES = [
  'personal_preference',
  'communication_preference',
  'long_term_goal',
  'active_project',
  'project_decision',
  'technical_architecture',
  'important_constraint',
  'recurring_workflow',
  'business_context',
  'learning_preference',
  'reminder',
  'important_date',
  'reference_information',
] as const;

export type MemoryCategory = (typeof MEMORY_CATEGORIES)[number];
export type MemoryDetailCategory = (typeof MEMORY_DETAIL_CATEGORIES)[number];
export type MemorySourceType = 'conversation' | 'document' | 'manual' | 'system';
export type MemoryVerificationState = 'explicit' | 'inferred' | 'unverified' | 'corrected';
export type MemoryApprovalState = 'approved' | 'pending' | 'rejected';
export type MemoryRetention = 'durable' | 'until' | 'ephemeral';

export interface MemoryAttributes {
  project?: string;
  key?: string;
  value?: string;
  tags?: string[];
  [key: string]: unknown;
}

export interface MemoryRecord {
  id: string;
  ownerId: string;
  category: MemoryCategory;
  categoryDetail: MemoryDetailCategory | null;
  title: string;
  content: string;
  attributes: MemoryAttributes;
  sourceType: MemorySourceType;
  sourceId: string | null;
  sourceConversationId: string | null;
  sourceMessageId: string | null;
  provenance: string;
  confidence: number;
  importance: number;
  sourceReliability: number;
  revisionNumber: number;
  verificationState: MemoryVerificationState;
  approvalState: MemoryApprovalState;
  retention: MemoryRetention;
  expiresAt: string | null;
  lastRetrievedAt: string | null;
  archivedAt: string | null;
  supersededBy: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryRevision {
  id: string;
  memoryId: string;
  ownerId: string;
  revision: number;
  content: string;
  attributes: MemoryAttributes;
  reason: string;
  createdAt: string;
}

export interface MemoryAuditRecord {
  id: string;
  ownerId: string;
  action: string;
  memoryId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface CreateMemoryInput {
  category: MemoryCategory;
  categoryDetail?: MemoryDetailCategory | null;
  title?: string;
  content: string;
  attributes?: MemoryAttributes;
  sourceType?: MemorySourceType;
  sourceId?: string | null;
  sourceConversationId?: string | null;
  sourceMessageId?: string | null;
  provenance: string;
  confidence?: number;
  importance?: number;
  sourceReliability?: number;
  verificationState?: MemoryVerificationState;
  approvalState?: MemoryApprovalState;
  retention?: MemoryRetention;
  expiresAt?: string | null;
}

export interface UpdateMemoryInput {
  category?: MemoryCategory;
  categoryDetail?: MemoryDetailCategory | null;
  title?: string;
  content?: string;
  attributes?: MemoryAttributes;
  confidence?: number;
  importance?: number;
  sourceReliability?: number;
  verificationState?: MemoryVerificationState;
  approvalState?: MemoryApprovalState;
  retention?: MemoryRetention;
  expiresAt?: string | null;
  archived?: boolean;
  reason?: string;
}

export interface SupersedeMemoryInput extends Omit<CreateMemoryInput, 'sourceType'> {
  sourceType?: MemorySourceType;
  reason: string;
}

export interface MemoryQuery {
  query?: string;
  categories?: readonly MemoryCategory[];
  categoryDetail?: MemoryDetailCategory;
  project?: string;
  status?: MemoryApprovalState;
  limit?: number;
  offset?: number;
  includePending?: boolean;
  includeDeleted?: boolean;
  includeArchived?: boolean;
}

export interface MemoryListResult {
  items: MemoryRecord[];
  total: number;
  query: string;
  categories: readonly MemoryCategory[];
}

export interface MemoryConflict {
  left: MemoryRecord;
  right: MemoryRecord;
  reason: 'duplicate_content' | 'competing_value';
}

export interface MemoryRetrievalOptions {
  categories?: readonly MemoryCategory[];
  project?: string;
  limit?: number;
  maxChars?: number;
}

export interface MemoryRetrievalResult {
  records: MemoryRecord[];
  conflicts: MemoryConflict[];
  query: string;
  totalMatched: number;
}

export interface MemoryStorageStatus {
  state: 'ready' | 'unconfigured' | 'error';
  detail: string;
  driver: 'sqlite' | 'none';
  recordCount?: number;
}

export interface MemoryRepository {
  describe(): Promise<MemoryStorageStatus>;
  create(
    ownerId: string,
    input: CreateMemoryInput,
  ): Promise<{ memory: MemoryRecord; deduplicated: boolean }>;
  get(ownerId: string, memoryId: string): Promise<MemoryRecord | null>;
  list(ownerId: string, query?: MemoryQuery): Promise<MemoryListResult>;
  search(ownerId: string, query: string, options?: MemoryQuery): Promise<MemoryListResult>;
  update(ownerId: string, memoryId: string, input: UpdateMemoryInput): Promise<MemoryRecord | null>;
  supersede(
    ownerId: string,
    memoryId: string,
    input: SupersedeMemoryInput,
  ): Promise<{ previous: MemoryRecord; replacement: MemoryRecord } | null>;
  remove(ownerId: string, memoryId: string): Promise<boolean>;
  retrieve(
    ownerId: string,
    query: string,
    options?: MemoryRetrievalOptions,
  ): Promise<MemoryRetrievalResult>;
  revisions(ownerId: string, memoryId: string): Promise<MemoryRevision[]>;
  audit(ownerId: string, limit?: number): Promise<MemoryAuditRecord[]>;
  findConflicts(ownerId: string, memoryId: string): Promise<MemoryConflict[]>;
  expireDue(ownerId: string, at?: string): Promise<number>;
}
