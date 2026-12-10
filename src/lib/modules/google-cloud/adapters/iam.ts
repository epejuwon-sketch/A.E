import {
  googleJsonBody,
  requestGoogleJson,
  type WorkspaceTransport,
} from '@/lib/modules/google-workspace/transport';

import type { CloudIamBinding, CloudIamFinding, CloudIamInspection } from '../types';

const RESOURCE_MANAGER = 'https://cloudresourcemanager.googleapis.com/v1';
const IAM = 'https://iam.googleapis.com/v1';

const PRIVILEGED_ROLES = new Set([
  'roles/owner',
  'roles/editor',
  'roles/iam.securityAdmin',
  'roles/iam.serviceAccountTokenCreator',
  'roles/iam.serviceAccountKeyAdmin',
  'roles/resourcemanager.projectIamAdmin',
]);

function analyse(bindings: CloudIamBinding[]): CloudIamFinding[] {
  const findings: CloudIamFinding[] = [];
  for (const binding of bindings) {
    const publicMembers = binding.members.filter(
      (member) => member === 'allUsers' || member === 'allAuthenticatedUsers',
    );
    if (publicMembers.length > 0) {
      findings.push({
        severity: 'high',
        code: 'public_principal',
        title: 'Public principal can use a project role',
        detail: `${binding.role} includes ${publicMembers.join(', ')}.`,
        evidence: `IAM binding role=${binding.role} members=${publicMembers.join(',')}`,
      });
    }
    if (binding.role === 'roles/owner') {
      findings.push({
        severity: 'high',
        code: 'primitive_owner',
        title: 'Primitive owner role is assigned',
        detail: `roles/owner is assigned to ${binding.members.length} principal(s).`,
        evidence: `IAM binding role=roles/owner members=${binding.members.join(',')}`,
      });
    } else if (binding.role === 'roles/editor') {
      findings.push({
        severity: 'warning',
        code: 'primitive_editor',
        title: 'Primitive editor role is assigned',
        detail: `roles/editor is assigned to ${binding.members.length} principal(s).`,
        evidence: `IAM binding role=roles/editor members=${binding.members.join(',')}`,
      });
    } else if (PRIVILEGED_ROLES.has(binding.role)) {
      findings.push({
        severity: 'warning',
        code: 'privileged_role',
        title: 'Privileged IAM role is assigned',
        detail: `${binding.role} is assigned to ${binding.members.length} principal(s).`,
        evidence: `IAM binding role=${binding.role} members=${binding.members.join(',')}`,
      });
    }
    const external = binding.members.filter(
      (member) => member.startsWith('user:') && !member.endsWith('.gserviceaccount.com'),
    );
    if (external.length > 0 && PRIVILEGED_ROLES.has(binding.role)) {
      findings.push({
        severity: 'info',
        code: 'human_privileged_access',
        title: 'Human principal has a privileged role',
        detail: `${external.length} user principal(s) hold ${binding.role}.`,
        evidence: `IAM binding role=${binding.role} users=${external.length}`,
      });
    }
  }
  return findings;
}

interface ApiPolicy {
  version?: number;
  etag?: string;
  bindings?: { role?: string; members?: string[]; condition?: unknown }[];
}

export interface IamAdapter {
  inspect(token: string, projectId: string): Promise<CloudIamInspection>;
}

export function createIamAdapter(transport: WorkspaceTransport, now: () => string): IamAdapter {
  return {
    async inspect(token, projectId) {
      const unavailable: string[] = [];
      const sources: string[] = [];
      const policy = await requestGoogleJson<ApiPolicy>(
        transport,
        {
          method: 'POST',
          url: `${RESOURCE_MANAGER}/projects/${encodeURIComponent(projectId)}:getIamPolicy`,
          accessToken: token,
          ...googleJsonBody({ options: { requestedPolicyVersion: 3 } }),
        },
        'google-cloud',
      );
      sources.push('Cloud Resource Manager IAM policy v1');
      const bindings: CloudIamBinding[] = (policy.bindings ?? []).slice(0, 200).map((binding) => ({
        role: binding.role ?? 'unknown',
        members: (binding.members ?? []).slice(0, 500),
      }));

      let serviceAccounts: CloudIamInspection['serviceAccounts'] = [];
      try {
        const accounts = await requestGoogleJson<{
          accounts?: {
            email?: string;
            displayName?: string;
            disabled?: boolean;
            uniqueId?: string;
          }[];
        }>(
          transport,
          {
            method: 'GET',
            url: `${IAM}/projects/${encodeURIComponent(projectId)}/serviceAccounts?pageSize=100`,
            accessToken: token,
          },
          'google-cloud',
        );
        serviceAccounts = (accounts.accounts ?? []).map((account) => ({
          email: account.email ?? 'unknown',
          displayName: account.displayName ?? null,
          disabled: account.disabled === true,
          uniqueId: account.uniqueId ?? null,
        }));
        sources.push('IAM Service Accounts API v1');
      } catch {
        unavailable.push('Service-account metadata');
      }

      return {
        projectId,
        policyVersion: policy.version ?? null,
        etag: policy.etag ?? null,
        bindings,
        serviceAccounts,
        findings: analyse(bindings),
        sources,
        unavailable,
        observedAt: now(),
      };
    },
  };
}
