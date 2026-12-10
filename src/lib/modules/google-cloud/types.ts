export type CloudServiceId =
  | 'google-cloud'
  | 'google-cloud-storage'
  | 'google-cloud-run'
  | 'google-cloud-build'
  | 'google-cloud-monitoring'
  | 'google-cloud-logging'
  | 'google-cloud-billing'
  | 'firebase'
  | 'firestore';

export type CloudCredentialStrategy = 'oauth' | 'service_account';
export type CloudConnectionState =
  | 'not_connected'
  | 'connected_unverified'
  | 'connected'
  | 'permission_insufficient'
  | 'expired'
  | 'revoked'
  | 'error';

export interface CloudServiceDefinition {
  id: CloudServiceId;
  name: string;
  description: string;
  documentationUrl: string;
  requiredApis: readonly string[];
  scopes: readonly string[];
  permissionExplanation: string;
  limitations: readonly string[];
}

export interface CloudServiceStatus extends CloudServiceDefinition {
  connectionState: CloudConnectionState;
  verified: boolean;
  verifiedAt: string | null;
  missingScopes: string[];
  runtimeAvailability: 'ready' | 'blocked';
  detail: string;
}

export interface CloudOperationSummary {
  operation: string;
  serviceId: CloudServiceId;
  mutating: boolean;
  approvalRequired: boolean;
  credential: CloudCredentialStrategy;
  risk: 'low' | 'medium' | 'high' | 'critical';
  description: string;
}

export interface CloudStatus {
  account: {
    connected: boolean;
    email: string | null;
    expired: boolean;
    revoked: boolean;
  };
  serviceAccount: {
    configured: boolean;
    emailMasked: string | null;
    projectId: string | null;
    detail: string;
  };
  projectAllowlist: {
    enforced: boolean;
    count: number;
  };
  services: CloudServiceStatus[];
  readyOperations: CloudOperationSummary[];
  checkedAt: string;
  limitations: string[];
}

export interface CloudVerification {
  serviceId: CloudServiceId;
  verified: boolean;
  detail: string;
  checkedAt: string;
}

export interface CloudProject {
  projectId: string;
  projectNumber: string | null;
  displayName: string;
  state: string;
  labels: Record<string, string>;
  createTime: string | null;
  parent: string | null;
  allowedByPolicy: boolean;
  sourceApi: string;
  observedAt: string;
}

export interface CloudPage<T> {
  items: T[];
  nextPageToken: string | null;
  sourceApi: string;
  observedAt: string;
  truncated: boolean;
}

export interface CloudApiState {
  name: string;
  state: string;
  title: string | null;
  documentationUrl: string | null;
}

export interface CloudBillingAssociation {
  billingAccountName: string | null;
  billingEnabled: boolean;
  sourceApi: string;
}

export interface CloudProjectInspection {
  project: CloudProject;
  enabledApis: CloudApiState[] | null;
  billing: CloudBillingAssociation | null;
  sources: string[];
  unavailable: string[];
}

export interface CloudResourceRecord {
  projectId: string;
  resourceType: string;
  resourceId: string;
  region: string | null;
  providerState: string;
  lastObservedAt: string;
  verification: 'verified' | 'unverified';
  sourceApi: string;
  detail: string | null;
}

export interface CloudRunCondition {
  type: string;
  status: string;
  reason: string | null;
  message: string | null;
}

export interface CloudRunTraffic {
  revision: string | null;
  percent: number | null;
  tag: string | null;
  latestRevision: boolean;
}

export interface CloudRunService {
  projectId: string;
  region: string;
  name: string;
  url: string | null;
  latestReadyRevision: string | null;
  latestCreatedRevision: string | null;
  ingress: string | null;
  launchStage: string | null;
  createTime: string | null;
  updateTime: string | null;
  conditions: CloudRunCondition[];
  traffic: CloudRunTraffic[];
  sourceApi: string;
  observedAt: string;
}

export interface CloudRunRevision {
  name: string;
  service: string | null;
  createTime: string | null;
  conditions: CloudRunCondition[];
  image: string | null;
  sourceApi: string;
  observedAt: string;
}

export interface CloudStorageBucket {
  name: string;
  projectNumber: string | null;
  location: string | null;
  storageClass: string | null;
  versioning: boolean;
  lifecycleRuleCount: number;
  updated: string | null;
  sourceApi: string;
  observedAt: string;
}

export interface CloudStorageObject {
  bucket: string;
  name: string;
  size: number | null;
  contentType: string | null;
  updated: string | null;
  generation: string | null;
  md5Hash: string | null;
  sourceApi: string;
  observedAt: string;
}

export interface CloudDownload {
  bucket: string;
  name: string;
  contentType: string | null;
  bytes: Uint8Array;
  sha256: string;
  size: number;
}

export interface CloudBuildStep {
  name: string;
  status: string | null;
  exitCode: number | null;
  timing: Record<string, string> | null;
}

export interface CloudBuild {
  id: string;
  projectId: string;
  status: string;
  statusDetail: string | null;
  createTime: string | null;
  startTime: string | null;
  finishTime: string | null;
  logUrl: string | null;
  source: string | null;
  images: string[];
  steps: CloudBuildStep[];
  substitutions: { key: string; value: '[redacted]' }[];
  failureInfo: string | null;
  sourceApi: string;
  observedAt: string;
}

export interface CloudMetricPoint {
  timestamp: string;
  value: number | null;
  valueType: string;
}

export interface CloudMetricSeries {
  metricType: string;
  resourceType: string;
  labels: Record<string, string>;
  points: CloudMetricPoint[];
}

export interface CloudAlertPolicy {
  name: string;
  displayName: string;
  enabled: boolean;
  severity: string | null;
  conditions: number;
  sourceApi: string;
}

export interface CloudUptimeCheck {
  name: string;
  displayName: string;
  monitoredResourceType: string | null;
  period: string | null;
  timeout: string | null;
  sourceApi: string;
}

export interface CloudMetricDescriptor {
  type: string;
  displayName: string;
  metricKind: string;
  valueType: string;
  unit: string | null;
  description: string | null;
}

export interface CloudMonitoringResult {
  series: CloudMetricSeries[];
  descriptors: CloudMetricDescriptor[];
  alertPolicies: CloudAlertPolicy[];
  uptimeChecks: CloudUptimeCheck[];
  sources: string[];
  unavailable: string[];
  observedAt: string;
}

export interface CloudLogEntry {
  timestamp: string | null;
  severity: string;
  resourceType: string | null;
  resourceLabels: Record<string, string>;
  message: string;
  redacted: boolean;
  insertId: string | null;
  logName: string | null;
}

export interface CloudLogGroup {
  key: string;
  severity: string;
  count: number;
  firstSeen: string | null;
  lastSeen: string | null;
  sample: string;
}

export interface CloudLogSearchResult {
  entries: CloudLogEntry[];
  groups: CloudLogGroup[];
  nextPageToken: string | null;
  sourceApi: string;
  observedAt: string;
  redactionsApplied: number;
}

export interface CloudFirebaseApp {
  appId: string;
  displayName: string | null;
  platform: 'web' | 'android' | 'ios';
  namespace: string | null;
  packageName: string | null;
  bundleId: string | null;
}

export interface CloudFirebaseProject {
  projectId: string;
  displayName: string;
  state: string;
  projectNumber: string | null;
  resources: Record<string, string>;
  sourceApi: string;
  observedAt: string;
}

export interface CloudHostingSite {
  name: string;
  siteId: string;
  defaultUrl: string | null;
  appId: string | null;
  type: string | null;
  sourceApi: string;
}

export interface CloudHostingRelease {
  name: string;
  siteId: string;
  type: string;
  status: string;
  versionName: string | null;
  releaseTime: string | null;
  message: string | null;
  sourceApi: string;
}

export interface CloudFirestoreDatabase {
  name: string;
  databaseId: string;
  locationId: string | null;
  type: string | null;
  concurrencyMode: string | null;
  appEngineIntegrationMode: string | null;
  deleteProtectionState: string | null;
  sourceApi: string;
  observedAt: string;
}

export interface CloudFirestoreIndex {
  name: string;
  collectionGroup: string;
  state: string;
  queryScope: string;
  fields: string[];
  sourceApi: string;
}

export interface CloudFirestoreDocument {
  path: string;
  updateTime: string | null;
  createTime: string | null;
  fields: Record<string, unknown>;
  sourceApi: string;
  observedAt: string;
}

export interface CloudIamBinding {
  role: string;
  members: string[];
}

export interface CloudIamFinding {
  severity: 'info' | 'warning' | 'high';
  code: string;
  title: string;
  detail: string;
  evidence: string;
}

export interface CloudIamInspection {
  projectId: string;
  policyVersion: number | null;
  etag: string | null;
  bindings: CloudIamBinding[];
  serviceAccounts: {
    email: string;
    displayName: string | null;
    disabled: boolean;
    uniqueId: string | null;
  }[];
  findings: CloudIamFinding[];
  sources: string[];
  unavailable: string[];
  observedAt: string;
}

export interface CloudBillingAccount {
  name: string;
  displayName: string;
  open: boolean;
  currencyCode: string | null;
}

export interface CloudBillingSummary {
  projectId: string;
  billingAssociation: CloudBillingAssociation | null;
  accounts: CloudBillingAccount[];
  costSummary: {
    available: false;
    reason: string;
  };
  sources: string[];
  unavailable: string[];
  observedAt: string;
}

export interface CloudInvestigation {
  kind: 'deployment' | 'service' | 'firebase';
  projectId: string;
  facts: string[];
  inferences: string[];
  unknowns: string[];
  recommendations: string[];
  evidence: { source: string; detail: string }[];
  observedAt: string;
}

export interface CloudResourceInspection {
  projectId: string;
  resources: CloudResourceRecord[];
  sources: string[];
  unavailable: string[];
  observedAt: string;
}

export interface CloudFirebaseInspection {
  project: CloudFirebaseProject;
  apps: CloudFirebaseApp[];
  sites: CloudHostingSite[];
  sources: string[];
  unavailable: string[];
  observedAt: string;
}

export interface CloudHostingReachability {
  checked: boolean;
  url: string | null;
  status: number | null;
  reachable: boolean | null;
  detail: string;
}

export interface CloudHostingInspection {
  projectId: string;
  sites: CloudHostingSite[];
  releases: Record<string, CloudHostingRelease[]>;
  reachability: CloudHostingReachability[];
  sources: string[];
  unavailable: string[];
  observedAt: string;
}

export interface CloudFirestoreInspection {
  projectId: string;
  databaseId: string;
  databases: CloudFirestoreDatabase[];
  indexes: CloudFirestoreIndex[];
  sources: string[];
  unavailable: string[];
  observedAt: string;
}

export interface CloudOperationResult {
  status: 'completed';
  operation: string;
  serviceId: CloudServiceId;
  mutating: boolean;
  verified: boolean;
  resourceId: string | null;
  resourceUrl: string | null;
  detail: string;
  output: Record<string, unknown>;
}

export interface CloudProjectList {
  items: CloudProject[];
  nextPageToken: string | null;
  sourceApi: string;
  observedAt: string;
}

export interface CloudServiceAccountConfig {
  projectId: string | null;
  clientEmail: string;
  privateKey: string;
  tokenUri: string;
}
