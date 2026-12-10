export type CapabilityStatus = 'operational' | 'configured_unverified' | 'unavailable';

export interface CapabilityRecord {
  id: string;
  name: string;
  description: string;
  status: CapabilityStatus;
  /** True only when the capability is genuinely usable right now. */
  runnable: boolean;
  provider: 'gemini' | 'internal' | 'docker' | 'google' | 'none';
  requirements: string[];
  evidence: string[];
  permission: 'member' | 'admin';
  /** Optional planning metadata. Existing capabilities remain valid without it. */
  module?: string;
  inputSchema?: string;
  outputSchema?: string;
  risk?: 'low' | 'medium' | 'high' | 'critical';
  executionSupport?: 'none' | 'internal' | 'adapter';
  approvalPolicy?: 'none' | 'plan' | 'task';
  /** Derived at read time so the UI never has to infer configuration state. */
  configuration?: 'not_required' | 'configured' | 'unverified' | 'unconfigured';
  runtimeAvailability?: 'ready' | 'blocked' | 'unavailable';
  limitations?: string[];
  verification?: 'unit' | 'integration' | 'e2e';
}
