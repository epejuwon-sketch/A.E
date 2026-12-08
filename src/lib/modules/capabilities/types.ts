export type CapabilityStatus = 'operational' | 'configured_unverified' | 'unavailable';

export interface CapabilityRecord {
  id: string;
  name: string;
  description: string;
  status: CapabilityStatus;
  /** True only when the capability is genuinely usable right now. */
  runnable: boolean;
  provider: 'gemini' | 'internal';
  requirements: string[];
  evidence: string[];
  permission: 'member' | 'admin';
}
