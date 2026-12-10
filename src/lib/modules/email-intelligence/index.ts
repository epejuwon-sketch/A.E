import { OWNER_ID } from '@/lib/modules/account';
import { AuthorizationError } from '@/lib/platform/errors';

export {
  classifyEmailMessage,
  classifyEvidenceCategory,
  confidenceFor,
  confidenceRank,
  promotedConfidence,
  strongerConfidence,
} from './classification';
export {
  EMAIL_SERVICE_CATALOG,
  EMAIL_SERVICE_CATEGORY_LABELS,
  emailServiceByKey,
  normalizeSenderDomain,
} from './catalog';
export { createGmailProviderClient, type GmailProviderOptions } from './gmail';
export { assertEmailRateLimit, resetEmailLimitsForTests } from './limits';
export {
  createEmailRepository,
  getEmailRepository,
  resetEmailRepositoryForTests,
  type EmailRepositoryOptions,
} from './repository';
export {
  createEmailIntelligenceService,
  EMAIL_DELETE_JOB_TYPE,
  EMAIL_OAUTH_SERVICE_ID,
  EMAIL_SCAN_JOB_TYPE,
  GMAIL_READONLY_SCOPE,
  getEmailIntelligenceService,
  resetEmailIntelligenceServiceForTests,
} from './service';
export * from './types';

export function requireEmailOwner(sessionSubject: string): void {
  if (sessionSubject !== OWNER_ID) {
    throw new AuthorizationError('Only the owner account can manage email intelligence.');
  }
}
