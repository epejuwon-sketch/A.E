import {
  cloudOperation,
  cloudServiceById,
  CLOUD_OAUTH_SCOPES,
  CLOUD_OPERATIONS,
  CLOUD_SERVICES,
} from './catalog';
import { createGoogleCloudService, type GoogleCloudService } from './service';

export { cloudOperation, cloudServiceById, CLOUD_OAUTH_SCOPES, CLOUD_OPERATIONS, CLOUD_SERVICES };
export {
  createServiceAccountTokenProvider,
  parseServiceAccountJson,
  serviceAccountFromEnv,
  type ServiceAccountTokenProvider,
} from './credentials';
export { createGoogleCloudService, type GoogleCloudService };
export {
  bucketName,
  firestoreDocumentPath,
  objectName,
  projectId,
  region,
  resourceName,
} from './validation';
export type {
  CloudAlertPolicy,
  CloudApiState,
  CloudBillingAccount,
  CloudBillingAssociation,
  CloudBillingSummary,
  CloudBuild,
  CloudBuildStep,
  CloudConnectionState,
  CloudCredentialStrategy,
  CloudDownload,
  CloudFirebaseApp,
  CloudFirebaseInspection,
  CloudFirebaseProject,
  CloudFirestoreDatabase,
  CloudFirestoreDocument,
  CloudFirestoreIndex,
  CloudFirestoreInspection,
  CloudHostingInspection,
  CloudHostingReachability,
  CloudHostingRelease,
  CloudHostingSite,
  CloudIamBinding,
  CloudIamFinding,
  CloudIamInspection,
  CloudInvestigation,
  CloudLogEntry,
  CloudLogGroup,
  CloudLogSearchResult,
  CloudMetricDescriptor,
  CloudMetricPoint,
  CloudMetricSeries,
  CloudMonitoringResult,
  CloudOperationResult,
  CloudOperationSummary,
  CloudPage,
  CloudProject,
  CloudProjectInspection,
  CloudProjectList,
  CloudResourceInspection,
  CloudResourceRecord,
  CloudRunCondition,
  CloudRunRevision,
  CloudRunService,
  CloudRunTraffic,
  CloudServiceAccountConfig,
  CloudServiceDefinition,
  CloudServiceId,
  CloudServiceStatus,
  CloudStatus,
  CloudStorageBucket,
  CloudStorageObject,
  CloudUptimeCheck,
  CloudVerification,
} from './types';

let defaultService: GoogleCloudService | null = null;

export function getGoogleCloudService(): GoogleCloudService {
  defaultService ??= createGoogleCloudService();
  return defaultService;
}

export function resetGoogleCloudServiceForTests(): void {
  defaultService = null;
}

export function googleCloudCapabilityContext(status: {
  services: { id: string; runtimeAvailability: string; verified: boolean }[];
  readyOperations: { operation: string }[];
  serviceAccount: { configured: boolean };
}): {
  readyServiceIds: string[];
  verifiedServiceIds: string[];
  readyOperationIds: string[];
  operationsCredentialConfigured: boolean;
} {
  return {
    readyServiceIds: status.services
      .filter((service) => service.runtimeAvailability === 'ready')
      .map((service) => service.id),
    verifiedServiceIds: status.services
      .filter((service) => service.verified)
      .map((service) => service.id),
    readyOperationIds: status.readyOperations.map((operation) => operation.operation),
    operationsCredentialConfigured: status.serviceAccount.configured,
  };
}
