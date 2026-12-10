import { OWNER_ID } from '@/lib/modules/account';
import { AuthorizationError } from '@/lib/platform/errors';

export {
  BUSINESS_MODEL_LABELS,
  BUSINESS_STAGE_LABELS,
  CONFIDENCE_LABELS,
  DIFFICULTY_LABELS,
  EVIDENCE_LEVEL_LABELS,
  EXPERIMENT_CHANNELS,
  MARKET_RESEARCH_LABELS,
  MONITOR_TYPE_LABELS,
  OPPORTUNITY_LABELS,
  REPORT_TYPE_LABELS,
  RESEARCH_EVIDENCE_NOTE,
  fingerprintForObservation,
  milestoneProgress,
  opportunityPriority,
  researchObjectiveForCompetitor,
  researchObjectiveForCustomer,
  researchObjectiveForMarket,
  researchObjectiveForMonitor,
  workspaceGeography,
} from './catalog';
export {
  createBusinessRepository,
  getBusinessRepository,
  resetBusinessRepositoryForTests,
  type BusinessRepositoryOptions,
} from './repository';
export {
  createBusinessIntelligenceService,
  getBusinessIntelligenceService,
  resetBusinessIntelligenceServiceForTests,
  type BusinessIntelligenceService,
} from './service';
export * from './types';

export function requireBusinessOwner(sessionSubject: string): void {
  if (sessionSubject !== OWNER_ID) {
    throw new AuthorizationError('Only the owner account can use business intelligence.');
  }
}
