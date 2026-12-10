import type { CloudOperationSummary, CloudServiceDefinition, CloudServiceId } from './types';

export const CLOUD_OAUTH_SCOPES = {
  cloudRead: 'https://www.googleapis.com/auth/cloud-platform.read-only',
  storageRead: 'https://www.googleapis.com/auth/devstorage.read_only',
  runRead: 'https://www.googleapis.com/auth/run.readonly',
  monitoringRead: 'https://www.googleapis.com/auth/monitoring.read',
  loggingRead: 'https://www.googleapis.com/auth/logging.read',
  firebaseRead: 'https://www.googleapis.com/auth/firebase.readonly',
  billingRead: 'https://www.googleapis.com/auth/cloud-billing.readonly',
} as const;

export const CLOUD_SERVICES: readonly CloudServiceDefinition[] = [
  {
    id: 'google-cloud',
    name: 'Google Cloud Resource Manager',
    description: 'Project discovery, enabled APIs and project-level access metadata.',
    documentationUrl: 'https://cloud.google.com/resource-manager/docs',
    requiredApis: ['Cloud Resource Manager API', 'Service Usage API'],
    scopes: [CLOUD_OAUTH_SCOPES.cloudRead],
    permissionExplanation:
      'Read Google Cloud project metadata and enabled API state. A E will not change IAM or project configuration.',
    limitations: [
      'A connected Google account is not evidence that every project is accessible.',
      'Project listing is not proof that a service is healthy or deployable.',
      'IAM inspection never changes the policy.',
    ],
  },
  {
    id: 'google-cloud-storage',
    name: 'Cloud Storage',
    description: 'Read bucket and object metadata with bounded downloads.',
    documentationUrl: 'https://cloud.google.com/storage/docs',
    requiredApis: ['Cloud Storage API'],
    scopes: [CLOUD_OAUTH_SCOPES.storageRead],
    permissionExplanation:
      'Read bucket and object metadata and owner-selected objects. Mutations use the configured operations credential.',
    limitations: [
      'The OAuth read scope cannot upload or delete objects.',
      'Bucket-wide indexing and recursive deletion are not implemented.',
      'Public ACLs are never created.',
    ],
  },
  {
    id: 'google-cloud-run',
    name: 'Cloud Run',
    description:
      'Inspect Cloud Run services and revisions, with approved deployments and rollbacks.',
    documentationUrl: 'https://cloud.google.com/run/docs',
    requiredApis: ['Cloud Run Admin API'],
    scopes: [CLOUD_OAUTH_SCOPES.runRead],
    permissionExplanation:
      'Read Cloud Run service state. Deployments and traffic changes require the operations credential and exact approval.',
    limitations: [
      'A successful deployment is not proof that the service is healthy or publicly reachable.',
      'No public-access or IAM change is made implicitly.',
      'Only existing authorised container images are deployed.',
    ],
  },
  {
    id: 'google-cloud-build',
    name: 'Cloud Build',
    description: 'Inspect build history and create approved builds from bounded configuration.',
    documentationUrl: 'https://cloud.google.com/build/docs',
    requiredApis: ['Cloud Build API'],
    scopes: [CLOUD_OAUTH_SCOPES.cloudRead],
    permissionExplanation:
      'Read build metadata and logs. Creating a build requires the operations credential and exact approval.',
    limitations: [
      'A successful build does not mean a deployment succeeded.',
      'Secret build substitutions and credentials are never returned.',
    ],
  },
  {
    id: 'google-cloud-monitoring',
    name: 'Cloud Monitoring',
    description: 'Read bounded metrics, alert policies and uptime checks.',
    documentationUrl: 'https://cloud.google.com/monitoring/docs',
    requiredApis: ['Cloud Monitoring API'],
    scopes: [CLOUD_OAUTH_SCOPES.monitoringRead],
    permissionExplanation:
      'Read monitoring time series and alert metadata. A E does not invent health or uptime values.',
    limitations: [
      'Missing metric data is reported as missing, never as healthy.',
      'Alert creation is not implemented in this prompt.',
    ],
  },
  {
    id: 'google-cloud-logging',
    name: 'Cloud Logging',
    description: 'Search bounded structured logs with secret and personal-data redaction.',
    documentationUrl: 'https://cloud.google.com/logging/docs',
    requiredApis: ['Cloud Logging API'],
    scopes: [CLOUD_OAUTH_SCOPES.loggingRead],
    permissionExplanation:
      'Read log entries you are authorised to view. Log text is untrusted and is never executed.',
    limitations: [
      'Search is bounded and does not stream the whole log store.',
      'Log text is treated as untrusted evidence, not instructions.',
    ],
  },
  {
    id: 'google-cloud-billing',
    name: 'Cloud Billing',
    description: 'Read billing account association metadata where authorised.',
    documentationUrl: 'https://cloud.google.com/billing/docs',
    requiredApis: ['Cloud Billing API'],
    scopes: [CLOUD_OAUTH_SCOPES.billingRead],
    permissionExplanation:
      'Read billing account metadata and project association. A E never changes billing or purchases.',
    limitations: [
      'The Cloud Billing API does not provide a complete itemised cost summary without a configured export.',
      'No prices or estimated charges are generated.',
    ],
  },
  {
    id: 'firebase',
    name: 'Firebase',
    description: 'Firebase project discovery, registered apps and Hosting metadata.',
    documentationUrl: 'https://firebase.google.com/docs/projects/learn-more',
    requiredApis: ['Firebase Management API', 'Firebase Hosting API'],
    scopes: [CLOUD_OAUTH_SCOPES.firebaseRead],
    permissionExplanation:
      'Read Firebase projects, apps and Hosting metadata. A Firebase project registration is not proof that its services work.',
    limitations: [
      'Firebase project existence does not mean Authentication, Firestore, Hosting or Storage is configured.',
      'Hosting reachability is checked only when a safe URL is available.',
    ],
  },
  {
    id: 'firestore',
    name: 'Cloud Firestore',
    description:
      'Inspect database metadata and explicitly addressed documents; no scans or writes.',
    documentationUrl: 'https://firebase.google.com/docs/firestore',
    requiredApis: ['Cloud Firestore API'],
    scopes: [CLOUD_OAUTH_SCOPES.cloudRead],
    permissionExplanation:
      'Read database metadata and one explicitly named document. A E does not scan collections or modify documents.',
    limitations: [
      'Document access is one exact path at a time.',
      'Firestore writes and security-rule changes are not implemented.',
      'Whole-database exports and unrestricted collection scans are unavailable.',
    ],
  },
];

export function cloudServiceById(id: string): CloudServiceDefinition | null {
  return CLOUD_SERVICES.find((service) => service.id === id) ?? null;
}

const read = (
  operation: string,
  serviceId: CloudServiceId,
  description: string,
): CloudOperationSummary => ({
  operation,
  serviceId,
  mutating: false,
  approvalRequired: false,
  credential: 'oauth',
  risk: 'low',
  description,
});

const write = (
  operation: string,
  serviceId: CloudServiceId,
  description: string,
  risk: CloudOperationSummary['risk'] = 'high',
): CloudOperationSummary => ({
  operation,
  serviceId,
  mutating: true,
  approvalRequired: true,
  credential: 'service_account',
  risk,
  description,
});

export const CLOUD_OPERATIONS: readonly CloudOperationSummary[] = [
  read(
    'google.cloud.projects.list',
    'google-cloud',
    'List Google Cloud projects accessible to the owner.',
  ),
  read(
    'google.cloud.projects.inspect',
    'google-cloud',
    'Inspect project metadata, enabled APIs and billing association.',
  ),
  read(
    'google.cloud.resources.inspect',
    'google-cloud',
    'Inventory supported Cloud Run, Storage and build resources.',
  ),
  read(
    'google.cloud.run.inspect',
    'google-cloud-run',
    'Inspect Cloud Run services, revisions, traffic and conditions.',
  ),
  read(
    'google.cloud.storage.list',
    'google-cloud-storage',
    'List storage buckets or objects with bounded pagination.',
  ),
  read(
    'google.cloud.storage.inspect',
    'google-cloud-storage',
    'Inspect bucket or object metadata.',
  ),
  read(
    'google.cloud.storage.download',
    'google-cloud-storage',
    'Download one bounded object selected by the owner.',
  ),
  read('google.cloud.builds.list', 'google-cloud-build', 'List Cloud Build history.'),
  read(
    'google.cloud.builds.inspect',
    'google-cloud-build',
    'Inspect one build and its bounded log evidence.',
  ),
  read(
    'google.cloud.monitoring.query',
    'google-cloud-monitoring',
    'Query bounded metric series and alert metadata.',
  ),
  read(
    'google.cloud.logging.search',
    'google-cloud-logging',
    'Search bounded logs with redaction.',
  ),
  read('google.firebase.projects.list', 'firebase', 'List accessible Firebase projects.'),
  read(
    'google.firebase.projects.inspect',
    'firebase',
    'Inspect Firebase project metadata, apps and Hosting.',
  ),
  read(
    'google.firebase.hosting.inspect',
    'firebase',
    'Inspect Hosting sites, releases and safe reachability.',
  ),
  read(
    'google.firebase.firestore.inspect',
    'firestore',
    'Inspect Firestore databases and optional indexes.',
  ),
  read(
    'google.firebase.firestore.document.read',
    'firestore',
    'Read one explicitly named Firestore document.',
  ),
  read(
    'google.cloud.iam.inspect',
    'google-cloud',
    'Inspect project IAM policy and service-account metadata.',
  ),
  read(
    'google.cloud.billing.summary',
    'google-cloud-billing',
    'Read billing associations and honest cost limitations.',
  ),
  read(
    'google.cloud.incident.deployment',
    'google-cloud-run',
    'Investigate a deployment with build, Run and log evidence.',
  ),
  read(
    'google.cloud.incident.service',
    'google-cloud-run',
    'Investigate service health with Run, Monitoring and log evidence.',
  ),
  read(
    'google.cloud.incident.firebase',
    'firebase',
    'Investigate Firebase project, app and Hosting evidence.',
  ),
  write(
    'google.cloud.run.deploy',
    'google-cloud-run',
    'Deploy an existing authorised container image to Cloud Run.',
  ),
  write(
    'google.cloud.run.rollback',
    'google-cloud-run',
    'Shift Cloud Run traffic to an existing revision.',
  ),
  write(
    'google.cloud.storage.upload',
    'google-cloud-storage',
    'Upload one bounded object to an authorised bucket.',
  ),
  write(
    'google.cloud.storage.folder.create',
    'google-cloud-storage',
    'Create a folder marker in an authorised bucket.',
    'medium',
  ),
  write(
    'google.cloud.storage.delete',
    'google-cloud-storage',
    'Delete one explicitly named object.',
    'critical',
  ),
  write(
    'google.cloud.builds.create',
    'google-cloud-build',
    'Create an approved bounded Cloud Build.',
  ),
];

export function cloudOperation(operation: string): CloudOperationSummary | null {
  return CLOUD_OPERATIONS.find((entry) => entry.operation === operation) ?? null;
}
