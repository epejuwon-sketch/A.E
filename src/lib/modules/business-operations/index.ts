import { OWNER_ID } from '@/lib/modules/account';
import { AuthorizationError } from '@/lib/platform/errors';

export {
  DEPARTMENT_KIND_LABELS,
  DEPARTMENT_PURPOSES,
  DEPARTMENT_TEMPLATE_PERMISSIONS,
  KPI_METADATA,
  OWNER_ROLE_PERMISSIONS,
  PROJECT_STATUS_LABELS,
  SALES_STAGE_LABELS,
  SUPPORT_STATUS_LABELS,
  boundedText,
  defaultKpiName,
  hasPermission,
  money,
  percent,
  periodRange,
  projectProgress,
  projectStatusFor,
} from './catalog';
export {
  createBusinessOperationsRepository,
  getBusinessOperationsRepository,
  resetBusinessOperationsRepositoryForTests,
  type BusinessOperationsRepositoryOptions,
} from './repository';
export type { BusinessOperationsRepository } from './repository';
export {
  createBusinessOperationsService,
  getBusinessOperationsService,
  resetBusinessOperationsServiceForTests,
  type ApprovalDecisionResult,
  type BusinessOperationsService,
  type RequestApprovalResult,
} from './service';
export * from './types';

export function requireBusinessOperationsOwner(sessionSubject: string): void {
  if (sessionSubject !== OWNER_ID) {
    throw new AuthorizationError('Only the owner account can use business operations.');
  }
}
