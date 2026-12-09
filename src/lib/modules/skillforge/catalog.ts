export const SKILL_CATEGORIES = [
  'research',
  'productivity',
  'documents',
  'data',
  'development',
  'integration',
  'communication',
  'security',
  'finance',
  'other',
] as const;
export type SkillCategory = (typeof SKILL_CATEGORIES)[number];

export const SKILL_TYPES = [
  'instruction',
  'workflow',
  'research',
  'data_transform',
  'document',
  'api_adapter',
  'integration',
  'development_workflow',
  'code',
] as const;
export type SkillType = (typeof SKILL_TYPES)[number];

/** These types execute only through the bounded Skillforge runtime. */
export const EXECUTABLE_SKILL_TYPES: readonly SkillType[] = [
  'instruction',
  'workflow',
  'research',
  'data_transform',
  'document',
];

/**
 * Code and direct adapter types remain draft-only. A E has no safe generated-code
 * sandbox and does not let skills call providers directly.
 */
export const DRAFT_ONLY_SKILL_TYPES: readonly SkillType[] = [
  'api_adapter',
  'integration',
  'development_workflow',
  'code',
];

/** Types that require the verified intelligence provider at execution time. */
export const PROVIDER_BACKED_SKILL_TYPES: readonly SkillType[] = [
  'instruction',
  'document',
  'research',
];

export function skillNeedsProvider(type: SkillType): boolean {
  return PROVIDER_BACKED_SKILL_TYPES.includes(type);
}

export const SKILL_LIFECYCLE_STATUSES = [
  'draft',
  'researching',
  'validating',
  'awaiting_approval',
  'active',
  'suspended',
  'failed',
  'deprecated',
] as const;
export type SkillLifecycleStatus = (typeof SKILL_LIFECYCLE_STATUSES)[number];

export const SKILL_HEALTH_STATES = [
  'draft',
  'healthy',
  'degraded',
  'revalidation_required',
  'suspended',
  'failed',
  'deprecated',
] as const;
export type SkillHealthState = (typeof SKILL_HEALTH_STATES)[number];

export const SKILL_PERMISSIONS = [
  'read_only_research',
  'file_read',
  'file_write',
  'external_api',
  'google_workspace',
  'business_system',
  'network',
  'code_execution',
  'external_communication',
  'financial_or_consequential',
] as const;
export type SkillPermission = (typeof SKILL_PERMISSIONS)[number];

export const PERMISSION_LABELS: Record<SkillPermission, string> = {
  read_only_research: 'Read-only research',
  file_read: 'File reading',
  file_write: 'File creation and editing',
  external_api: 'External API access',
  google_workspace: 'Google Workspace access',
  business_system: 'Business-system access',
  network: 'Direct network access',
  code_execution: 'Code execution',
  external_communication: 'External communication',
  financial_or_consequential: 'Financial or consequential operation',
};

/**
 * Only permissions enforced by an existing A E boundary are executable.
 * Everything else remains declarable on draft-only skills.
 */
export const EXECUTABLE_PERMISSIONS: readonly SkillPermission[] = ['read_only_research'];

export const PERMISSION_RISK: Record<SkillPermission, 'low' | 'medium' | 'high' | 'critical'> = {
  read_only_research: 'low',
  file_read: 'medium',
  file_write: 'high',
  external_api: 'high',
  google_workspace: 'high',
  business_system: 'high',
  network: 'high',
  code_execution: 'critical',
  external_communication: 'high',
  financial_or_consequential: 'critical',
};

export function isExecutableSkillType(type: SkillType): boolean {
  return EXECUTABLE_SKILL_TYPES.includes(type);
}

export function isExecutablePermission(permission: SkillPermission): boolean {
  return EXECUTABLE_PERMISSIONS.includes(permission);
}

export interface SkillCapabilitySummary {
  id: string;
  name: string;
  description: string;
  status: 'operational' | 'configured_unverified' | 'unavailable';
  runnable: boolean;
  risk: 'low' | 'medium' | 'high' | 'critical';
  approvalPolicy: 'none' | 'plan' | 'task';
  version: number;
  permissions: SkillPermission[];
}

export interface SkillforgeProviderState {
  state: string;
  usable: boolean;
  detail: string;
}
