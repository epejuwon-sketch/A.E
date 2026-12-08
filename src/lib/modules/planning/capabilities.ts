import {
  listCapabilities,
  type CapabilityContext,
  type CapabilityRecord,
} from '@/lib/modules/capabilities';

import type { ApprovalPolicy, ExecutionSupport, RiskLevel } from './types';

export interface CapabilityDescriptor {
  id: string;
  name: string;
  description: string;
  module: string;
  status: CapabilityRecord['status'];
  runnable: boolean;
  permission: CapabilityRecord['permission'];
  risk: RiskLevel;
  executionSupport: ExecutionSupport;
  approvalPolicy: ApprovalPolicy;
  inputSchema: string;
  outputSchema: string;
  requirements: string[];
}

const KNOWN_METADATA: Record<
  string,
  Partial<
    Pick<
      CapabilityDescriptor,
      'module' | 'risk' | 'executionSupport' | 'approvalPolicy' | 'inputSchema' | 'outputSchema'
    >
  >
> = {
  'memory.retrieve': {
    module: 'memory',
    risk: 'low',
    executionSupport: 'none',
    inputSchema: 'Owner id, query and retrieval limits',
    outputSchema: 'Approved memory records and conflicts',
  },
  'documents.local_index': {
    module: 'documents',
    risk: 'low',
    executionSupport: 'none',
    inputSchema: 'Owner id and search query',
    outputSchema: 'Indexed document chunks with provenance',
  },
  'drive.file_metadata': {
    module: 'google-drive',
    risk: 'medium',
    executionSupport: 'none',
    inputSchema: 'Verified owner connection and page size',
    outputSchema: 'Drive file metadata only',
  },
  conversation_persistence: {
    module: 'conversation',
    risk: 'low',
    executionSupport: 'none',
    inputSchema: 'Owner-scoped conversation mutation',
    outputSchema: 'Persisted conversation state',
  },
};

function defaultRisk(id: string): RiskLevel {
  if (id.startsWith('drive.')) return 'medium';
  if (id.startsWith('planning.approve') || id.startsWith('planning.cancel')) return 'high';
  return 'low';
}

function defaultModule(id: string): string {
  return id.split('.')[0] ?? 'internal';
}

export function capabilityCatalogue(context: CapabilityContext): CapabilityDescriptor[] {
  return listCapabilities(context).map((record) => {
    const metadata = KNOWN_METADATA[record.id] ?? {};
    return {
      id: record.id,
      name: record.name,
      description: record.description,
      module: record.module ?? metadata.module ?? defaultModule(record.id),
      status: record.status,
      runnable: record.runnable,
      permission: record.permission,
      risk: record.risk ?? metadata.risk ?? defaultRisk(record.id),
      executionSupport: record.executionSupport ?? metadata.executionSupport ?? 'none',
      approvalPolicy: record.approvalPolicy ?? metadata.approvalPolicy ?? 'none',
      inputSchema: record.inputSchema ?? metadata.inputSchema ?? 'Owner-scoped capability input',
      outputSchema:
        record.outputSchema ?? metadata.outputSchema ?? 'Capability result with explicit state',
      requirements: record.requirements,
    };
  });
}

export function capabilityById(
  descriptors: readonly CapabilityDescriptor[],
  id: string,
): CapabilityDescriptor | null {
  return descriptors.find((descriptor) => descriptor.id === id) ?? null;
}

export function capabilityBlockReason(descriptor: CapabilityDescriptor): string {
  if (descriptor.runnable) return '';
  if (descriptor.status === 'unavailable') {
    return `Capability ${descriptor.id} is unavailable.`;
  }
  return `Capability ${descriptor.id} is ${descriptor.status.replaceAll('_', ' ')} and is not runnable.`;
}
