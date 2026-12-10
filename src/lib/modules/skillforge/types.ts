import type {
  SkillCategory,
  SkillHealthState,
  SkillLifecycleStatus,
  SkillPermission,
  SkillType,
} from './catalog';

export type SkillFieldType = 'string' | 'number' | 'boolean' | 'object' | 'array';

export interface SkillInputField {
  type: SkillFieldType;
  description?: string;
  required?: boolean;
  enum?: Array<string | number>;
  minimum?: number;
  maximum?: number;
  maxLength?: number;
  items?: SkillInputField;
  properties?: Record<string, SkillInputField>;
  additionalProperties?: boolean;
}

export interface SkillIoSchema {
  type: 'object';
  properties: Record<string, SkillInputField>;
  required?: string[];
  additionalProperties?: boolean;
}

export interface SkillDependency {
  skillId: string;
  minVersion?: number;
}

export type SkillWorkflowStep =
  | { type: 'template'; template: string }
  | { type: 'select'; fields: string[] }
  | { type: 'concat'; fields: string[]; separator: string }
  | { type: 'static'; text: string };

export interface SkillExecutionContract {
  instructions?: string;
  steps?: SkillWorkflowStep[];
  timeoutMs: number;
  maxRetries: number;
  idempotent: boolean;
  maxInputChars: number;
  maxOutputChars: number;
  maxRunsPerHour: number;
}

export interface SkillTestCoverage {
  manifest: boolean;
  schema: boolean;
  dependencies: boolean;
  permissions: boolean;
  static: boolean;
  contract: boolean;
  mockedProvider: boolean;
  regression: boolean;
}

export interface SkillProvenance {
  origin: 'owner' | 'generated' | 'researched';
  author: string;
  researchId: string | null;
  sourceUrls: string[];
  assumptions: string[];
  generatedAt: string | null;
}

export interface SkillSource {
  kind: 'none' | 'inline';
  content: string;
}

export interface SkillManifest {
  schemaVersion: 1;
  id: string;
  name: string;
  description: string;
  purpose: string;
  version: number;
  category: SkillCategory;
  type: SkillType;
  requiredCapabilities: string[];
  requiredIntegrations: string[];
  inputSchema: SkillIoSchema;
  outputSchema: SkillIoSchema;
  permissions: SkillPermission[];
  dependencies: SkillDependency[];
  execution: SkillExecutionContract;
  validationRequirements: string[];
  testCoverage: SkillTestCoverage;
  provenance: SkillProvenance;
  source: SkillSource;
  lifecycleStatus: SkillLifecycleStatus;
  createdAt: string;
  updatedAt: string;
}

export interface SkillRecord {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  category: SkillCategory;
  lifecycleStatus: SkillLifecycleStatus;
  activeVersionId: string | null;
  latestVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface SkillValidationCheck {
  id: string;
  label: string;
  status: 'passed' | 'warning' | 'failed';
  detail: string;
}

export interface SkillValidationResult {
  status: 'passed' | 'failed' | 'draft_only';
  validatedAt: string;
  expiresAt: string | null;
  validationHash: string;
  manifestHash: string;
  checks: SkillValidationCheck[];
  errors: string[];
  warnings: string[];
  activatable: boolean;
}

export interface SkillTestResult {
  name: string;
  kind: 'manifest' | 'schema' | 'dependency' | 'permission' | 'static' | 'contract';
  status: 'passed' | 'failed';
  detail: string;
  checkedAt: string;
}

export interface SkillVersionRecord {
  id: string;
  skillId: string;
  ownerId: string;
  version: number;
  status: SkillLifecycleStatus;
  manifest: SkillManifest;
  contentHash: string;
  source: SkillSource;
  provenance: SkillProvenance;
  permissions: SkillPermission[];
  validation: SkillValidationResult | null;
  testResults: SkillTestResult[];
  validationExpiresAt: string | null;
  approvalReference: string | null;
  createdAt: string;
  updatedAt: string;
  activatedAt: string | null;
  suspendedAt: string | null;
  deprecatedAt: string | null;
}

export interface SkillRunRecord {
  id: string;
  ownerId: string;
  skillId: string;
  versionId: string;
  skillVersion: number;
  jobId: string | null;
  planId: string | null;
  taskId: string | null;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  input: Record<string, unknown>;
  output: unknown;
  errorCode: string | null;
  errorDetail: string | null;
  evidence: Record<string, unknown>;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SkillResearchRecord {
  id: string;
  ownerId: string;
  skillId: string;
  versionId: string;
  researchId: string;
  objective: string;
  status: 'started' | 'completed' | 'failed';
  sources: SkillResearchSource[];
  specification: { markdown: string; limitations: string[] };
  assumptions: string[];
  createdAt: string;
  updatedAt: string;
}

export interface SkillResearchSource {
  id: string;
  url: string | null;
  title: string;
  publisher: string | null;
  category: string;
  reliability: string;
  retrievedAt: string;
  excerpt: string;
}

export interface SkillEvent {
  id: string;
  ownerId: string;
  skillId: string;
  version: number | null;
  eventType: string;
  actor: string;
  detail: Record<string, unknown>;
  createdAt: string;
}

export interface SkillSummary {
  id: string;
  name: string;
  description: string;
  category: SkillCategory;
  type: SkillType;
  lifecycleStatus: SkillLifecycleStatus;
  health: SkillHealthState;
  activeVersion: number | null;
  latestVersion: number;
  validationStatus: 'none' | SkillValidationResult['status'];
  runnable: boolean;
  permissions: SkillPermission[];
  requiredCapabilities: string[];
  lastRunAt: string | null;
  runCount: number;
  failureCount: number;
  updatedAt: string;
}

export interface SkillDetail extends SkillSummary {
  ownerId: string;
  versions: SkillVersionRecord[];
  runs: SkillRunRecord[];
  events: SkillEvent[];
  research: SkillResearchRecord[];
  dependencies: Array<{
    skillId: string;
    name: string | null;
    activeVersion: number | null;
    compatible: boolean;
    detail: string;
  }>;
}

export interface SkillListResult {
  items: SkillSummary[];
  total: number;
}

export interface SkillListFilters {
  query?: string;
  category?: SkillCategory | null;
  status?: SkillLifecycleStatus | null;
  limit?: number;
}

export interface SkillGapRequirement {
  domain: string;
  label: string;
  status: 'runnable' | 'unconfigured' | 'blocked' | 'partial' | 'missing';
  matchedCapabilities: Array<{
    id: string;
    name: string;
    status: string;
    runnable: boolean;
  }>;
  missingCapabilities: string[];
  bridgeable: boolean;
  recommendedSkillType: SkillType | null;
  explanation: string;
}

export interface SkillGapReport {
  id: string | null;
  ownerId: string;
  request: string;
  requirements: SkillGapRequirement[];
  canBridgeWithSkill: boolean;
  recommendedSkillTypes: SkillType[];
  blockingFactors: string[];
  recommendations: Array<{ skillId: string; name: string; reason: string }>;
  developmentPlan: string[];
  limitations: string[];
  createdAt: string;
}

export interface SkillforgeStorageStatus {
  state: 'ready' | 'error';
  detail: string;
  skills: number;
  versions: number;
  runs: number;
}

export interface SkillforgeStatus {
  storage: SkillforgeStorageStatus;
  provider: {
    state: string;
    usable: boolean;
    detail: string;
  };
  counts: {
    total: number;
    active: number;
    draft: number;
    awaitingApproval: number;
    suspended: number;
    failed: number;
    deprecated: number;
  };
  activeSkills: SkillSummary[];
  recentRuns: SkillRunRecord[];
  limitations: string[];
}

export interface CreateSkillDraftInput {
  id: string;
  name: string;
  description: string;
  purpose: string;
  category: SkillCategory;
  type: SkillType;
  permissions: SkillPermission[];
  requiredCapabilities?: string[];
  requiredIntegrations?: string[];
  inputSchema: SkillIoSchema;
  outputSchema: SkillIoSchema;
  instructions?: string;
  steps?: SkillWorkflowStep[];
  dependencies?: SkillDependency[];
  source?: SkillSource;
  provenance?: Partial<SkillProvenance>;
  execution?: Partial<
    Pick<
      SkillExecutionContract,
      | 'timeoutMs'
      | 'maxRetries'
      | 'idempotent'
      | 'maxInputChars'
      | 'maxOutputChars'
      | 'maxRunsPerHour'
    >
  >;
}

export interface UpdateSkillDraftInput {
  name?: string;
  description?: string;
  purpose?: string;
  category?: SkillCategory;
  type?: SkillType;
  permissions?: SkillPermission[];
  requiredCapabilities?: string[];
  requiredIntegrations?: string[];
  inputSchema?: SkillIoSchema;
  outputSchema?: SkillIoSchema;
  instructions?: string;
  steps?: SkillWorkflowStep[];
  dependencies?: SkillDependency[];
  source?: SkillSource;
  execution?: CreateSkillDraftInput['execution'];
}

export interface GenerateSkillDraftInput {
  objective: string;
  category?: SkillCategory;
  type?: SkillType;
  researchId?: string | null;
}

export interface GeneratedSkillDraft {
  manifest: SkillManifest;
  sourceUrls: string[];
  assumptions: string[];
  limitations: string[];
  researchId: string | null;
}

export interface SkillRunOptions {
  jobId?: string | null;
  planId?: string | null;
  taskId?: string | null;
  approvalId?: string | null;
}

export interface SkillRunResult {
  run: SkillRunRecord;
  output: unknown;
}
